// Saída das ferramentas (⎿), moldura, cor e agentes externos: dirige extensions/*.ts sem o runtime do Pi.
// Uso: node saida_driver.mjs <extensions dir>. Cada módulo é carregado por uma cópia .mjs ao lado, como no f50.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { register } from "node:module";

const dir = process.argv[2];
// examples/extensions/subagent/external.ts não existe na árvore do Pink (vem do pacote construído): só para o import,
// o driver o troca por um stub; steps, compact e liveLines não chamam o transporte.
const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "saida-stub-"));
const stub = path.join(stubDir, "external.mjs");
fs.writeFileSync(stub, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
process.env.SAIDA_STUB = stub;
register(new URL("./saida_hooks.mjs", import.meta.url));
async function load(name) {
	const file = path.join(dir, name);
	const copy = file.replace(/\.ts$/, ".saida.driver.mts");
	fs.copyFileSync(file, copy);
	try {
		return await import(pathToFileURL(copy).href);
	} finally {
		fs.unlinkSync(copy);
	}
}

const ui = await load("pink-ui.ts");
const ext = await load("pink-external-agents.ts");
const agente = await load("pink-agente.ts");

const plain = { fg: (_n, text) => text, bg: (_n, text) => text };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const out = {};

// 1. saída em três linhas
const raw = "linha 1\n\x1b[31mlinha 2 vermelha\x1b[0m\nlinha 3\nlinha 4\nlinha 5";
out.tail = ui.outputTail(raw, 3);
out.tailRows = ui.tailRows(plain, out.tail, { width: 40, pad: 0, hint: " (ctrl+o)" }).map(strip);
out.tailCodes = ui.outputTail("a\n\x1b[31mvermelho\x1b[0m", 3).lines;
out.tailLong =ui.tailRows(plain, ui.outputTail("x".repeat(200) + "\n" + "y".repeat(200), 3), { width: 30 }).map(strip);

// 2. renderer de ferramenta
const renderer = ui.compactToolRenderer("bash");
const ctxBase = { outputPad: 0, durationMs: 0, args: { command: "npm test" }, toolCallId: "t-1" };
const bashRows = renderer.renderResult({ content: [{ type: "text", text: "ok 1\nok 2\nok 3\nok 4" }] }, { expanded: false, isPartial: false }, plain, { ...ctxBase, isError: false });
out.bashResult = bashRows.render(60).map(strip);
const readRenderer = ui.compactToolRenderer("read");
const readOk = readRenderer.renderResult({ content: [{ type: "text", text: "conteudo do arquivo" }] }, { expanded: false, isPartial: false }, plain, { ...ctxBase, args: { path: "a.ts" }, isError: false });
out.readOk = readOk.render(60).map(strip);
const readErr = readRenderer.renderResult({ content: [{ type: "text", text: "arquivo não existe" }] }, { expanded: false, isPartial: false }, plain, { ...ctxBase, args: { path: "a.ts" }, isError: true });
out.readErr = readErr.render(60).map(strip);

// 3. moldura
out.frame = ui.framedAsk("Confirmar bash", "rodar npm test em todo o projeto ".repeat(4), 40).split("\n").map(strip);

// 4. cor
out.depth = {
	forced: ui.colorDepth({ PINK_COLORS: "256" }, "linux"),
	truecolor: ui.colorDepth({ COLORTERM: "truecolor" }, "linux"),
	wt: ui.colorDepth({ WT_SESSION: "abc" }, "linux"),
	term256: ui.colorDepth({ TERM: "xterm-256color" }, "linux"),
	linux16: ui.colorDepth({}, "linux"),
};
out.sgr = {
	tc: ui.sgr([255, 110, 180], "truecolor"),
	c256: ui.sgr([255, 110, 180], "256"),
	c16: ui.sgr([255, 110, 180], "16"),
};
const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
out.contrastLight = 1.05 / (lum(ui.readable([255, 110, 180], true)) + 0.05);
out.readableDark = ui.readable([255, 110, 180], false);

// 5. agentes externos: tool_result do Claude e tool_call_update do ACP
const result = { messages: [{ content: [{ type: "toolCall", id: "c1", name: "Bash", arguments: { command: "npm test" } }, { type: "toolCall", id: "c2", name: "Read", arguments: { file_path: "a.ts" } }] }], usage: { input: 0, output: 0 }, subagents: {} };
ext.applyClaudeEvent({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "c1", content: "falha 1\nfalha 2\nfalha 3\nfalha 4", is_error: true }] } }, result, () => {});
ext.applyClaudeEvent({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "c2", content: "conteudo", is_error: false }] } }, result, () => {});
out.claudeParts = result.messages[0].content.map((p) => ({ name: p.name, output: p.output, failed: p.failed ?? false }));

// ACP
const acpResult = { messages: [{ content: [{ type: "toolCall", id: "a1", name: "bash", arguments: {} }] }], usage: { input: 0, output: 0 }, subagents: {} };
ext.applyAcpUpdate({ sessionUpdate: "tool_call_update", toolCallId: "a1", status: "failed", content: [{ type: "content", content: { type: "text", text: "erro 1\nerro 2\nerro 3\nerro 4" } }] }, acpResult, { text: "" }, () => {});
out.acpPart = acpResult.messages[0].content[0];

// steps / compact / liveLines
const shaped = { messages: [{ content: [
	{ type: "toolCall", id: "s1", name: "bash", arguments: { command: "npm test" }, output: "a\nb\nc\nd\ne", failed: false },
	{ type: "toolCall", id: "s2", name: "read", arguments: { file_path: "x.ts" }, output: "conteudo", failed: false },
	{ type: "toolCall", id: "s3", name: "edit", arguments: { file_path: "y.ts" }, output: "erro", failed: true },
] }], usage: { input: 0, output: 0 }, subagents: {} };
const steps = agente.steps(shaped, "");
out.stepTails = steps.map((s) => ({ hasTail: Boolean(s.tail), failed: Boolean(s.failed) }));
out.compactTails = agente.compact(steps).map((s) => ({ hasTail: Boolean(s.tail), lines: s.tail?.lines?.length ?? 0 }));
out.live = agente.liveLines(shaped, 60, "").map(strip);

process.stdout.write(JSON.stringify(out) + "\n");
