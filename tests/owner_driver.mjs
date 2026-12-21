const __keep = setInterval(() => {}, 1000); // remoteDb usa filho unref: sem timer ativo a consulta some
// Dona das sessões de agente (1.0.42, card 1dfwh7kh4bu): lateral que mostra a agente só com a dona ativa (ou irmã),
// lista salva com a dona por arquivo, e o banco do opencode (opencodeTurn) com node:sqlite em pasta temporária.
// Uso: node owner_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "owner-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
// examples/extensions/subagent/external.ts não existe na árvore do Pink: o pink-agente recebe um stub (como no saida_driver)
const stubFile = path.join(scratch, "external.mjs");
fs.writeFileSync(stubFile, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
register(new URL("./saida_hooks.mjs", import.meta.url), { data: { stub: stubFile } });
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const agente = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const out = {};
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

// 1. lateral: sessão de agente só com a dona ativa ou irmã; sem dona na lista, sempre
const M = { title: "pink - principal", cwd: "C:/app", file: "m.jsonl", started: 0 };
const N = { title: "pink - outra", cwd: "C:/outra", file: "n.jsonl", started: 0 };
const A = { title: "pink - agente de M", cwd: "C:/app", file: "a.jsonl", started: 0, agent: "revisor" };
const B = { title: "pink - agente de N", cwd: "C:/outra", file: "b.jsonl", started: 0, agent: "tradutor" };
const O = { title: "pink - orfa", cwd: "C:/x", file: "o.jsonl", started: 0, agent: "qa" };
A.owner = M; B.owner = N;
const list = [M, A, N, B, O];
const names = (side) => side.lines.map(strip).join("\n");
const sideAt = (active) => names(mux.sidebar({ sessions: list, active, width: mux.sidebarWidth(140), rows: 40 }));
out.activeMain = { agenteM: sideAt(0).includes("agente de M"), agenteN: sideAt(0).includes("agente de N"), orfa: sideAt(0).includes("orfa") };
out.activeAgentOfM = { agenteM: sideAt(1).includes("agente de M"), agenteN: sideAt(1).includes("agente de N") };
out.activeIrma = sideAt(2).includes("agente de N") && !sideAt(2).includes("agente de M"); // N é a dona de B
const hits = mux.sidebar({ sessions: list, active: 0, width: mux.sidebarWidth(140), rows: 40 }).hits.map((h) => h.action);
out.hitsOriginalIndex = hits.includes("select:1") && !hits.includes("select:3");

// 2. lista salva: a dona vai pelo arquivo; restauração liga a dona depois de reabrir todas
const sDir = path.join(scratch, "pasta");
fs.mkdirSync(sDir, { recursive: true });
const f1 = path.join(scratch, "m.jsonl");
const f2 = path.join(scratch, "a.jsonl");
fs.writeFileSync(f1, "", "utf8");
fs.writeFileSync(f2, "", "utf8");
const listFile = path.join(scratch, "abertas.json");
fs.writeFileSync(listFile, JSON.stringify({ sessions: [{ file: f1, cwd: sDir }, { file: f2, cwd: sDir, agent: "revisor", owner: f1 }] }), "utf8");
const restored = mux.readOpenList(listFile, () => true, () => false);
out.restoreOwnerField = restored.sessions[1].owner === f1;
out.restoreAgent = restored.sessions[1].agent;

// 3. opencodeTurn com um banco sqlite falso
const dbFile = path.join(scratch, "opencode.db");
const { DatabaseSync } = await import("node:sqlite");
const db = new DatabaseSync(dbFile);
db.exec(`
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, time_compacting INTEGER, time_busy INTEGER, time_idle INTEGER);
CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE session_part (id TEXT PRIMARY KEY, message_id TEXT, data TEXT);
`);
const NOW = 1_000_000;
db.prepare("INSERT INTO session_v2 VALUES (?,?,?,?,?)").run("s1", null, null, 500, null); // ocupada desde 500
db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?)").run("m1", "s1", 1, "compaction", 600, 600);
db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?)").run("m2", "s1", 2, "assistant", 700, 700);
db.prepare("INSERT INTO session_part VALUES (?,?,?)").run("p1", "m2", JSON.stringify({ state: { status: "completed" } }));
const turn = async (id = "s1", since = 0, now = NOW) => agente.opencodeTurn(dbFile, id, since, now);
const base = await turn();
out.turnBase = { compacting: base.compacting, compactions: base.compactions, inFlight: base.inFlight, quiet: base.quietMs };
out.turnSinceCount = (await turn("s1", 650)).compactions; // só a compactação depois de 650
db.prepare("UPDATE session_v2 SET time_compacting = 900 WHERE id = 's1'").run();
out.turnCompacting = (await turn()).compacting;
db.prepare("UPDATE session_v2 SET time_compacting = NULL WHERE id = 's1'").run();
db.prepare("INSERT INTO session_part VALUES (?,?,?)").run("p2", "m2", JSON.stringify({ state: { status: "running" } }));
out.turnRunning = (await turn()).inFlight;
db.prepare("DELETE FROM session_part WHERE id = 'p2'").run();
db.prepare("INSERT INTO session_v2 VALUES (?,?,?,?,?)").run("filha", "s1", null, 650, null); // subagente ocupado
out.turnChildBusy = (await turn()).inFlight;
db.prepare("DELETE FROM session_v2 WHERE id = 'filha'").run();
out.turnUnknown = await turn("nao-existe") ?? null;
out.turnNoFile = await agente.opencodeTurn(path.join(scratch, "nao.db"), "s1", 0, NOW) ?? null;
db.close();

out.stallMs = agente.STALL_MS;
out.resumeMentionsText = agente.resumeText("faça X").includes("Pedido: faça X");

process.stdout.write(JSON.stringify(out) + "\n");
clearInterval(__keep);
