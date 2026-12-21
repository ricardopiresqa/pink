// Ajustes do release 1.0.42: topBar com o contexto no formato novo, lateral sem CONTEXTO (hits), tempo limite do
// pink_tarefa (mcp) e o reset de __pinkLink no model_select do pink-agente.
// Uso: node ajustes_driver.mjs <extensions dir> <short|default>
//   short: PINK_MCP_TIMEOUT_MS=1000 (minimo aceito) (o LIMIT é lido no import, então vem antes)
//   default: sem a variável; relógio falso avança 5 min
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { mock } from "node:test";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { register } from "node:module";

const [dir, mode = "short"] = process.argv.slice(2);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ajustes-"));
process.env.PINK_CODING_AGENT_DIR = scratch; // nunca ~/.pink
if (mode === "short") process.env.PINK_MCP_TIMEOUT_MS = "1000";
else delete process.env.PINK_MCP_TIMEOUT_MS;

// examples/extensions/subagent/external.ts não existe na árvore do Pink: o import do pink-agente recebe um stub (como no saida_driver)
const stubFile = path.join(scratch, "external.mjs");
fs.writeFileSync(stubFile, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
process.env.SAIDA_STUB = stubFile;
register(new URL("./saida_hooks.mjs", import.meta.url));
const ui = await import(pathToFileURL(path.join(dir, "pink-ui.ts")).href);
const mcp = await import(pathToFileURL(path.join(dir, "pink-mcp-server.mjs")).href);

const out = {};
const AGENTE = { name: "Padrao", model: "openrouter/x/y", fallback: [], body: "", skills: [] }; // runPink recebe o agente desde a 1.0.100
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

if (mode === "short") {
	const tagged = { fg: (name, text) => `<${name}>${text}</>`, bg: (_n, text) => text, bold: (text) => text };
	const plain = { fg: (_n, text) => text, bg: (_n, text) => text, bold: (text) => text };
	const top = ui.topBar({ theme: tagged, width: 160, rows: 1, data: { agent: "build", folder: "C:/p", context: { tokens: 32000, window: 128000, percent: 25 } } });
	out.topTagged = top[0];
	const plainTheme = { fg: (_n, text) => text, bg: (_n, text) => text, bold: (text) => text };
	out.topPlain = strip(ui.topBar({ theme: plainTheme, width: 160, rows: 1, data: { agent: "build", folder: "C:/p", context: { tokens: 32000, window: 128000, percent: 25 } } })[0]);
	out.topNoCtx = strip(ui.topBar({ theme: plainTheme, width: 160, rows: 1, data: { agent: "build", folder: "C:/p" } })[0]);

	const agents = [
		{ name: "Revisor", description: "revisa", model: "openrouter/anthropic/claude", color: "rosa", body: "" },
		{ name: "Tradutor", description: "traduz", model: "x/y", color: "ceu", body: "" },
	];
	const mcpServers = [{ name: "wigolo", state: "connected" }];
	const rc = { theme: plain, width: 40, height: 30, data: { own: agents, ownOpen: true, mcp: mcpServers, mcpOpen: false, hits: {} } };
	const lines = ui.rightColumn(rc).map(strip);
	out.rcFirst = lines.slice(0, 3);
	out.rcHits = { ...rc.data.hits };
	out.rcLabels = Object.fromEntries(Object.entries(rc.data.hits).map(([key, index]) => [key, lines[index]]));
	out.rcHasContexto = lines.some((line) => line.includes("CONTEXTO"));

	const cut = { theme: plain, width: 40, height: 3, data: { own: agents, ownOpen: true, mcp: mcpServers, mcpOpen: false, hits: {} } };
	ui.rightColumn(cut);
	out.cutHits = Object.keys(cut.data.hits);

	const start = () => {
		const child = new EventEmitter();
		child.stdout = new EventEmitter();
		child.stderr = new EventEmitter();
		child.kill = () => setImmediate(() => child.emit("close", null));
		return child;
	};
	const res = await mcp.runPink("tarefa", process.cwd(), start, AGENTE);
	out.timeoutShort = { text: res.text, error: res.error };
} else {
	// relógio falso: só setTimeout; o limite padrão é de 5 min
	mock.timers.enable({ apis: ["setTimeout"] });
	let closed = false;
	const start = () => {
		const child = new EventEmitter();
		child.stdout = new EventEmitter();
		child.stderr = new EventEmitter();
		child.kill = () => setImmediate(() => { closed = true; child.emit("close", null); });
		return child;
	};
	const pending = mcp.runPink("tarefa", process.cwd(), start, AGENTE);
	let settled = false;
	pending.then(() => { settled = true; });
	mock.timers.tick(299_000);
	await new Promise((r) => setImmediate(r));
	out.beforeFiveMin = { settled, closed };
	mock.timers.tick(1_000);
	const res = await pending;
	out.fiveMin = { text: res.text.slice(0, 120), error: res.error };
	mock.timers.reset();
}

if (mode === "short") {
	// reset de __pinkLink no model_select do pink-agente (handler capturado de um pink falso)
	const handlers = {};
	const fakePink = new Proxy({}, { get: (_t, key) => (key === "on" ? (name, fn) => { handlers[name] = fn; } : () => undefined) });
	const agentMod = await import(pathToFileURL(path.join(dir, "pink-agente.ts")).href);
	try {
		agentMod.default(fakePink);
	} catch (error) {
		out.agenteInitError = String(error?.message ?? error).slice(0, 200);
	}
	globalThis.__pinkLink = { sem: "cota" };
	await handlers.model_select?.({ source: "user" }, { ui: {} });
	out.linkAfterModelSelect = globalThis.__pinkLink === undefined ? "undefined" : "kept";
	out.modelSelectHandler = typeof handlers.model_select;
}

process.stdout.write(JSON.stringify(out) + "\n");
