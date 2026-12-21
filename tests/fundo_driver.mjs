const __keep = setInterval(() => {}, 1000); // remoteDb usa filho unref: sem timer ativo a consulta some
// Subagentes em segundo plano do opencode (Pink, card 1dfwh7kh4bu): opencodeBackground, backgroundChanges, backgroundText e o
// relay (watchChildren -> relayBackground -> send) com node:sqlite falso em pasta temporária e relógio controlado.
// Uso: node fundo_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "fundo-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const xdg = path.join(scratch, "xdg");
fs.mkdirSync(path.join(xdg, "opencode"), { recursive: true });
process.env.XDG_DATA_HOME = xdg; // opencodeDb() lê isto na hora da chamada: o banco é este
const stubFile = path.join(scratch, "external.mjs");
fs.writeFileSync(stubFile, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
register(new URL("./saida_hooks.mjs", import.meta.url), { data: { stub: stubFile } });

// relógio controlado: o módulo usa Date.now() em todo lugar; os ticks reais (2 s) leem este valor
let clock = Date.now();
Date.now = () => clock;
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const { DatabaseSync } = await import("node:sqlite");
const out = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60000;

// ---------- banco falso (session_v2 e session_message, como o opencode 2.x)
const dbFile = path.join(xdg, "opencode", "opencode.db");
const db = new DatabaseSync(dbFile);
db.exec(`
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, title TEXT, agent TEXT, time_created INTEGER, time_updated INTEGER, time_busy INTEGER, time_idle INTEGER, idle_outcome TEXT, time_suspended INTEGER);
CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, time_updated INTEGER);
`);
let seq = 0;
// filho: ocupado desde `busy` (ou nunca, se null), ocioso em `idle` com `outcome`, última mensagem em `last`
function child(id, { agent, title, busy = null, idle = null, outcome = null, last = clock, parent = "root-1" }) {
	db.prepare("INSERT OR REPLACE INTO session_v2 VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, parent, title, agent, clock - 4 * MIN, clock, busy, idle, outcome, null);
	db.prepare("DELETE FROM session_message WHERE session_id = ?").run(id);
	db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?)").run(`${id}-m`, id, ++seq, "assistant", last, last);
}
db.prepare("INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?,?,?,?)").run("root-1", null, "raiz", "opencode", clock - 9 * MIN, clock, null, null, null, null);
// um filho pronto antigo (antes de o Pink abrir): não pode ser entregue
child("c1", { agent: "revisor", title: "revisar", busy: clock - 10 * MIN, idle: clock - 9 * MIN, last: clock - 9 * MIN });

// ---------- opencodeBackground: filhos diretos, últimas 3 h, com a última mensagem
{
	child("c-fora", { agent: "outro", title: "de outro pai", busy: clock - MIN, last: clock, parent: "outra-raiz" });
	const rows = await mod.opencodeBackground(dbFile, "root-1", clock);
	const ids = rows.map((r) => r.id).sort();
	out.bgQuery = { ids, lastOfC1: rows.find((r) => r.id === "c1")?.last === clock - 9 * MIN, missingRoot: (await mod.opencodeBackground(dbFile, "", clock)).length, noFile: (await mod.opencodeBackground(path.join(scratch, "nao.db"), "root-1", clock)).length };
	db.prepare("DELETE FROM session_v2 WHERE id = 'c-fora'").run();
}

// ---------- backgroundChanges: estado a estado (sem banco)
{
	const seen = new Map();
	const now = clock;
	const first = mod.backgroundChanges([{ id: "a", agent: "x", title: "y", busy: now - MIN, idle: now - 1, outcome: null, last: now - 1 }], seen, now);
	out.firstGlance = { finished: first.finished.length, dead: first.dead.length, state: seen.get("a") };
	const run = new Map([["b", "running"]]);
	const done = mod.backgroundChanges([{ id: "b", agent: "x", title: "y", busy: now - MIN, idle: now, outcome: null, last: now }], run, now);
	out.runToDone = { finished: done.finished.map((r) => r.state), dead: done.dead.length };
	const dead = new Map([["d", "running"]]);
	const row = { id: "d", agent: "x", title: "z", busy: now - 11 * MIN, idle: null, outcome: null, last: now - 11 * MIN };
	const once = mod.backgroundChanges([row], dead, now);
	const again = mod.backgroundChanges([row], dead, now + MIN);
	out.deadOnce = { first: once.dead.length, repeated: again.dead.length, finishedRepeated: again.finished.length };
	const failed = new Map([["f", "running"]]);
	const fail = mod.backgroundChanges([{ id: "f", agent: "x", title: "w", busy: now - MIN, idle: now, outcome: "failed", last: now }], failed, now);
	out.failed = { states: fail.finished.map((r) => r.state), text: mod.backgroundText(fail.finished, []) };
	out.deadText = mod.backgroundText([], [{ agent: "revisor", title: "revisar tudo" }]);
	out.ptNames = mod.backgroundText([{ agent: "tradutor", title: "traduzir", state: "done" }], []);
}

// ---------- relay: boot real, /agente opencode, uma mensagem, ticks de 2 s com o relógio avançando 11 s por passo
const agents = [{ name: "opencode" }];
const runs = [];
const notes = [];
const handlers = {}, commands = {};
const pi = { registerCommand: (n, s) => (commands[n] = s), on: (e, f) => (handlers[e] = f), sendMessage() {}, sendUserMessage() {}, registerMessageRenderer() {} };
const ui = { notify: (text, level) => notes.push({ text, level }), setStatus() {}, setWidget() {}, select: async () => undefined, confirm: async () => true };
const run = async (agent, text, cwd, signal, result, emit, start, ask, resume) => {
	runs.push(text);
	resume.id = resume.id ?? "root-1";
	result.messages.push({ content: [{ type: "text", text: "ok" }] });
	result.stopReason = "stop";
	emit();
};
mod.default(pi, () => agents, run, async () => [], () => ({}), () => Promise.reject(new Error("sem tui")), () => ({ pipe: "x", key: "k", close() {} }), undefined);
const ctx = { hasUI: true, mode: "tui", cwd: "C:\\proj", ui, sessionManager: { getBranch: () => [], getEntries: () => [] } };
await commands.agente.handler("opencode", ctx);
await handlers.input({ text: "oi", source: "interactive" }, ctx);
await sleep(50);
const step = async (advance = 10500) => { // > 10 s do relay, e pouco: os filhos "rodando" não passam de 10 min sem mensagem
	clock += advance;
	await sleep(2300); // pelo menos um tique de 2 s com o relógio novo
};
const relayed = () => runs.slice(1); // a primeira entrada é o "oi"

out.relay = {};
await step(); // c1 pronto antigo: nada
out.relay.firstGlance = relayed().length;

child("c2", { agent: "tradutor", title: "traduzir", busy: clock - MIN, idle: null, last: clock - MIN });
await step(); // c2 rodando
out.relay.running = relayed().length;

child("c2", { agent: "tradutor", title: "traduzir", busy: clock - 2 * MIN, idle: clock - MIN, last: clock - MIN });
child("c3", { agent: "revisor", title: "sumarizar", busy: clock - MIN, idle: null, last: clock - MIN });
await step(); // c2 pronto, c3 segue rodando: espera
out.relay.waitsForRunning = relayed().length;

child("c3", { agent: "revisor", title: "sumarizar", busy: clock - 2 * MIN, idle: clock - MIN, last: clock - MIN });
await step(); // agora os dois prontos: um pedido só
out.relay.bothDone = relayed();

child("c4", { agent: "revisor", title: "revisar tudo", busy: clock - 11 * MIN, idle: null, last: clock - 11 * MIN });
await step(); // parado há 11 min: morto, uma vez
out.relay.deadRuns = relayed().length;
await step(); // o mesmo morto não volta
out.relay.deadRepeated = relayed().length;

child("c5", { agent: "tradutor", title: "traduzir o readme", busy: clock - MIN, idle: null, last: clock - MIN });
await step();
child("c5", { agent: "tradutor", title: "traduzir o readme", busy: clock - 2 * MIN, idle: clock - MIN, outcome: "failed", last: clock - MIN });
await step();
out.relay.failedRuns = relayed();

clock += 11 * MIN; // fim: o relógio passa e nada mais muda
await sleep(100);
out.notesCount = notes.filter((n) => n.text.includes("mudaram de estado")).length;
out.envDir = process.env.PINK_CODING_AGENT_DIR;

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
