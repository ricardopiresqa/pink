// Conversa com agente vira sessão ao lado (1.0.42, card 1dfwh7kh4bu): sinal OSC, lateral com grupo de agentes, lista salva
// e o pink-equipe que pede a sessão ao mux. Uso: node mux_agentes_driver.mjs <pink root>. Ambiente em pasta temporária.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "mux-agentes-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
delete process.env.PINK_OPEN_AGENT;
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const eq = await import(pathToFileURL(path.join(root, "extensions", "pink-equipe.ts")).href);
const out = {};
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

// 1. openAgentSignal
out.sig = {
	ok: mux.openAgentSignal("pink-open-agent=revisor"),
	team: mux.openAgentSignal("pink-open-agent=equipe:time-a"),
	dots: mux.openAgentSignal("pink-open-agent=../x") ?? null,
	upper: mux.openAgentSignal("pink-open-agent=Revisor") ?? null,
	empty: mux.openAgentSignal("pink-open-agent=") ?? null,
	other: mux.openAgentSignal("pink-open-agent=a b") ?? null,
	noPrefix: mux.openAgentSignal("revisor") ?? null,
};

// 2. lateral: grupo de agentes depois das sessões normais; hits com o índice original
const sess = (title, extra = {}) => ({ title, cwd: "C:/projetos/app", file: `${title.replace(/\W/g, "")}.jsonl`, started: 0, ...extra });
const sessions = [sess("pink - alfa"), sess("pink - agente", { agent: "revisor" }), sess("pink - beta")];
const side = mux.sidebar({ sessions, active: 0, width: mux.sidebarWidth(140), rows: 30 });
const text = side.lines.map(strip);
out.groupTitleIdx = text.findIndex((line) => line.includes("SESSÕES DE AGENTES"));
const at = (word) => text.findIndex((line) => line.includes(word));
out.normalFirst = at("alfa") > 0 && at("alfa") < at("beta") && at("beta") < at("SESSÕES DE AGENTES");
out.agentAfterNormal = at("SESSÕES DE AGENTES") > at("beta") && at("agente") > at("SESSÕES DE AGENTES");
out.hitsAgentSelect = side.hits.filter((h) => h.action === "select:1").length > 0;
out.hitsAgentClose = side.hits.some((h) => h.action === "close:1");
const plainSide = mux.sidebar({ sessions: [sess("pink - a"), sess("pink - b")], active: 0, width: mux.sidebarWidth(140), rows: 30 });
out.noAgentsTitle = plainSide.lines.map(strip).some((line) => line.includes("SESSÕES DE AGENTES"));
const compact = mux.sidebar({ sessions, active: 0, width: mux.sidebarWidth(50), rows: 30 });
out.compactAg = compact.lines.map(strip).some((line) => line.includes(" Ag"));

// 3. lista salva: restauração devolve .agent; agente inválido sai pelo mesmo regex na reabertura
const dirCwd = path.join(scratch, "pasta");
fs.mkdirSync(dirCwd, { recursive: true });
const jsonl = path.join(scratch, "s1.jsonl");
fs.writeFileSync(jsonl, "", "utf8");
const listFile = path.join(scratch, "abertas.json");
fs.writeFileSync(listFile, JSON.stringify({ sessions: [{ file: jsonl, cwd: dirCwd, agent: "revisor" }, { file: jsonl, cwd: dirCwd }] }), "utf8");
const restored = mux.readOpenList(listFile, () => true, () => false);
out.restoreAgent = restored.sessions.map((item) => item.agent ?? null);
out.restoreRevalidate = mux.openAgentSignal(`pink-open-agent=${restored.sessions[0].agent ?? ""}`);
fs.writeFileSync(listFile, JSON.stringify({ sessions: [{ file: jsonl, cwd: dirCwd, agent: "../x" }] }), "utf8");
const bad = mux.readOpenList(listFile, () => true, () => false);
out.badAgentDropped = mux.openAgentSignal(`pink-open-agent=${bad.sessions[0].agent ?? ""}`) ?? null;

// 4. pink-equipe: dentro do mux escreve o OSC e não abre; fora do mux abre (newSession)
const revisor = eq.saveOwnAgent({ name: "Revisor", purpose: "revisa", model: "p/x" }).agent;
fs.mkdirSync(path.dirname(eq.teamsFile()), { recursive: true });
fs.writeFileSync(eq.teamsFile(), JSON.stringify({ "time-a": { name: "Time A", lead: revisor.slug, members: [] } }), "utf8");
const models = [{ provider: "p", id: "x" }];
const sessionCalls = { newSession: 0, appendEntry: [], setName: [], setModel: [] };
const notes = [];
const handlers = {};
const commands = {};
const pinkObj = {
	on: (name, fn) => { (handlers[name] ??= []).push(fn); },
	registerCommand: (name, spec) => { commands[name] = spec; },
	appendEntry: (type, data) => sessionCalls.appendEntry.push({ type, data }),
	setSessionName: (name) => sessionCalls.setName.push(name),
	setModel: async (target) => { sessionCalls.setModel.push(`${target.provider}/${target.id}`); return true; },
};
const pink = new Proxy(pinkObj, { get: (t, key) => (key in t ? t[key] : () => undefined) });
eq.default(pink);
const ctx = (extra = {}) => ({ modelRegistry: { getAvailable: () => models, find: (p, id) => models.find((m) => m.provider === p && m.id === id) }, model: { provider: "a", id: "y" }, ui: { notify: (m, l) => notes.push(l ?? "info") }, newSession: async () => { sessionCalls.newSession++; }, ...extra });
const realWrite = process.stdout.write.bind(process.stdout);
let written = "";
const captureOn = () => { process.stdout.write = (chunk) => { written += String(chunk); return true; }; };
const captureOff = () => { process.stdout.write = realWrite; };
const isTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
const setTTY = (value) => Object.defineProperty(process.stdout, "isTTY", { value, configurable: true });

setTTY(false);
delete process.env.PINK_MUX_CHILD;
await commands["meus-agentes"].handler("abrir revisor", ctx());
out.outsideNewSession = sessionCalls.newSession;
setTTY(true);
process.env.PINK_MUX_CHILD = "1";
captureOn();
await commands["meus-agentes"].handler("abrir revisor", ctx());
captureOff();
out.insideOsc = written.includes("\x1b]9;pink-open-agent=revisor\x07");
out.insideNoNewSession = sessionCalls.newSession;
delete process.env.PINK_MUX_CHILD;
setTTY(false);
if (isTTY) Object.defineProperty(process.stdout, "isTTY", isTTY);

// session_start do filho aberto pelo mux
const start = async (ctxObj) => { for (const fn of handlers.session_start ?? []) await fn({ reason: "startup" }, ctxObj); };
process.env.PINK_OPEN_AGENT = "revisor";
await start(ctx());
out.startEntry = sessionCalls.appendEntry.slice(-1)[0] ?? null;
out.startName = sessionCalls.setName.slice(-1)[0] ?? null;
out.startModel = sessionCalls.setModel.slice(-1)[0] ?? null;
out.startVarGone = process.env.PINK_OPEN_AGENT === undefined;
const before = sessionCalls.appendEntry.length;
await start(ctx());
out.startSecondNoop = sessionCalls.appendEntry.length === before;
process.env.PINK_OPEN_AGENT = "equipe:time-a";
await start(ctx());
out.startTeamEntry = sessionCalls.appendEntry.slice(-1)[0] ?? null;
out.startTeamName = sessionCalls.setName.slice(-1)[0] ?? null;
process.env.PINK_OPEN_AGENT = "nao-existe";
const notesBefore = notes.length;
const appendBefore = sessionCalls.appendEntry.length;
await start(ctx());
out.startUnknownWarns = notes.slice(notesBefore).includes("warning");
out.startUnknownNoEntry = sessionCalls.appendEntry.length === appendBefore;

process.stdout.write(JSON.stringify(out) + "\n");
