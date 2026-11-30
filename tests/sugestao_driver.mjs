// Sugestão de modelo quando o modelo e a reserva falham (Pink, card 1dfwh7kh4bu): pickSuggestion, suggestModel (sim, não,
// sem ask, sem lista) e __pinkAgentModelSwap gravando model no arquivo do agente, em pasta temporária isolada.
// Uso: node sugestao_driver.mjs <pink root>. Servidor ACP falso: tests/fake_acp.mjs (FAKE_ACP_BAD, FAKE_ACP_OPTIONS).
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "sugestao-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
process.env.XDG_DATA_HOME = path.join(scratch, "xdg");
delete process.env.PINK_SUBAGENT_AGENT;
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const eq = await import(pathToFileURL(path.join(root, "extensions", "pink-equipe.ts")).href);
const out = {};

// pink falso: só o necessário para o pink-equipe ligar seus ouvintes
const handlers = {};
const setCalls = [];
const pink = new Proxy({}, { get: (_t, key) => (key === "on" ? (name, fn) => { (handlers[name] ??= []).push(fn); } : key === "registerCommand" ? () => undefined : key === "setModel" ? async (target) => (setCalls.push(`${target.provider}/${target.id}`), true) : () => undefined) });
eq.default(pink);
const models = [{ provider: "p", id: "x" }, { provider: "p", id: "m1" }, { provider: "p", id: "m2" }];
const ctxPink = (confirm) => ({ model: { provider: "a", id: "x" }, modelRegistry: { getAvailable: () => models, find: (p, id) => models.find((m) => m.provider === p && m.id === id) }, ui: { notify: () => {}, confirm } });
const errCtx = { contextMessages: [{ role: "user" }, { role: "assistant", stopReason: "error", errorMessage: "rate limit exceeded" }], contextEntries: [{ sourceEntry: { id: "e2" }, messages: [{ role: "assistant", stopReason: "error" }] }] };
const settleWith = (confirm) => handlers.agent_before_settle[0]({ outcome: "error", context: errCtx }, ctxPink(confirm));
const newRequest = () => handlers.before_agent_start.forEach((fn) => fn({ messageType: "user" }, ctxPink(() => true)));

// agente de teste com modelo que falha e reserva que também falha
const saved = eq.saveOwnAgent({ name: "Teste Swap", purpose: "prova", model: "opencode/falha" }).agent;
eq.setField(saved.file, "fallback", "opencode/falha2");
const fileText = () => fs.readFileSync(saved.file, "utf8");
const modelInFile = () => fileText().match(/^model:\s*"?([^"\r\n]*)"?/m)?.[1];
const fallbackInFile = () => fileText().match(/^fallback:\s*"?([^"\r\n]*)"?/m)?.[1];
const reset = () => {
	eq.setField(saved.file, "model", "opencode/falha");
	eq.setField(saved.file, "fallback", "opencode/falha2");
};

const startFake = (command, args, opts) => spawn(process.execPath, [path.join(root, "tests", "fake_acp.mjs")], { ...opts, env: { ...process.env } });
const newResult = () => ({ messages: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 }, stopReason: undefined, errorMessage: undefined, model: undefined, stderr: "" });
const agentOf = (model, fallback) => ({ name: "Teste Swap", description: "d", systemPrompt: "", source: "builtin", filePath: saved.file, external: "acp", command: "opencode", args: ["acp"], model, fallback, extras: { mcp: {}, instructions: "" } });
const texts = (r) => r.messages.flatMap((m) => (m.content ?? []).filter((p) => p.type === "text").map((p) => p.text));
const setEnv = (bad, options) => {
	process.env.FAKE_ACP_BAD = bad;
	process.env.FAKE_ACP_OPTIONS = options;
};

// P: pickSuggestion
out.pick = {
	big: ext.pickSuggestion([{ id: "opencode/a" }, { id: "opencode/big-pickle" }, { id: "opencode/z-free" }], ["opencode/a"]),
	free: ext.pickSuggestion([{ id: "opencode/a" }, { id: "opencode/big-pickle" }, { id: "opencode/z-free" }], ["opencode/big-pickle"]),
	primeiro: ext.pickSuggestion([{ id: "opencode/q" }, { id: "opencode/w" }], []),
	vazio: ext.pickSuggestion([], []) ?? null,
	todosTentados: ext.pickSuggestion([{ id: "opencode/q" }], ["opencode/q"]) ?? null,
};

// S1: sim → troca gravada no arquivo, roda de novo no sugerido
reset();
setEnv("opencode/falha,opencode/falha2", "opencode/falha,opencode/falha2,opencode/big-pickle,opencode/z-free");
{
	const asked = [];
	const a = agentOf("opencode/falha", ["opencode/falha2"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => async (title, body) => (asked.push({ title, body }), true));
	out.sim = {
		asked: asked.length,
		title: asked[0]?.title ?? null,
		body: asked[0]?.body ?? null,
		stopReason: r.stopReason ?? null,
		answer: texts(r).some((t) => t.includes("OK de opencode/big-pickle")),
		notice: texts(r).some((t) => t === "Trocado para opencode/big-pickle (aprovado)."),
		agentModel: a.model,
		fileModel: modelInFile(),
		fileFallback: fallbackInFile(),
	};
}

// S2: não → fica o erro, nada gravado
reset();
setEnv("opencode/falha,opencode/falha2", "opencode/falha,opencode/falha2,opencode/big-pickle");
{
	const asked = [];
	const a = agentOf("opencode/falha", ["opencode/falha2"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => async (title, body) => (asked.push({ title, body }), false));
	out.nao = { asked: asked.length, stopReason: r.stopReason ?? null, hasError: Boolean(r.errorMessage), agentModel: a.model, fileModel: modelInFile() };
}

// S3: sem ask (sem tela) → fica o erro, nada perguntado nem gravado
reset();
setEnv("opencode/falha,opencode/falha2", "opencode/falha,opencode/falha2,opencode/big-pickle");
{
	const a = agentOf("opencode/falha", ["opencode/falha2"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => undefined);
	out.semAsk = { stopReason: r.stopReason ?? null, agentModel: a.model, fileModel: modelInFile() };
}

// S4: sem lista de modelos → nada sugerido, a pergunta nem aparece
reset();
setEnv("opencode/falha,opencode/falha2", "");
{
	const asked = [];
	const a = agentOf("opencode/falha", ["opencode/falha2"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => async (title, body) => (asked.push({ title, body }), true));
	out.semLista = { asked: asked.length, stopReason: r.stopReason ?? null, agentModel: a.model, fileModel: modelInFile() };
}

// S5: __pinkAgentModelSwap grava no arquivo (nome sem diferenciar maiúsculas); referência inválida não grava
reset();
globalThis.__pinkAgentModelSwap("teste swap", "opencode/big-pickle");
const afterOk = modelInFile();
globalThis.__pinkAgentModelSwap("Teste Swap", "x;y");
const afterInvalid = modelInFile();
globalThis.__pinkAgentModelSwap("Teste Swap", "opus");
const afterOpus = modelInFile();
out.swapArquivo = { afterOk, afterInvalid, afterOpus, fallbackKept: fallbackInFile() };

// M: agente do Pink (membro, PINK_SUBAGENT_AGENT): modelo e reserva esgotados → confirm; sim grava o modelo e segue
const conf = eq.saveOwnAgent({ name: "Conf", purpose: "prova", model: "p/m1" }).agent;
eq.setField(conf.file, "fallback", "p/m2");
const confModel = () => fs.readFileSync(conf.file, "utf8").match(/^model:\s*"?([^"\r\n]*)"?/m)?.[1];
const runMember = async (answer) => {
	const asked = [];
	const confirm = async (title, body) => (asked.push({ title, body }), answer);
	setCalls.length = 0;
	newRequest();
	const r1 = await settleWith(confirm); // p/m1
	const r2 = await settleWith(confirm); // p/m2
	const r3 = await settleWith(confirm); // esgotado: sugestão
	// nova falha no mesmo pedido: só o erro, sem nova pergunta
	const r4 = await settleWith(confirm);
	return { asked, sets: setCalls.slice(), r1: r1?.continue ?? null, r2: r2?.continue ?? null, r3: r3?.continue ?? null, r4: r4?.continue ?? null };
};
process.env.PINK_SUBAGENT_AGENT = "Conf";
eq.setField(conf.file, "model", "p/m1");
eq.setField(conf.file, "fallback", "p/m2");
await new Promise((resolve) => setTimeout(resolve, 2100)); // cache de 2 s da lista de agentes
out.membroSim = await runMember(true);
out.membroSimArquivo = confModel();
// pedido novo: a pergunta volta (uma por pedido)
out.membroNovoPedido = await runMember(false);
eq.setField(conf.file, "model", "p/m1");
await new Promise((resolve) => setTimeout(resolve, 2100));
out.membroNao = await runMember(false);
out.membroNaoArquivo = confModel();
// Pink principal (sem agente): nenhuma pergunta de sugestão
delete process.env.PINK_SUBAGENT_AGENT;
await new Promise((resolve) => setTimeout(resolve, 2100));
out.principal = await runMember(true);

// C: claude falso que sempre falha → reserva → sugestão (listModels do claude não gasta processo: opus, sonnet, haiku)
const failJs = path.join(scratch, "falha.mjs");
fs.writeFileSync(failJs, "process.stderr.write('falha simulada');\nprocess.exit(1);\n", "utf8");
const failStart = (command, args, opts) => spawn(process.execPath, [failJs], { ...opts, env: { ...process.env } });
const claudeAgent = { name: "Teste Swap", description: "d", systemPrompt: "", source: "builtin", filePath: saved.file, external: "claude", command: "claude", args: [], model: "claude-x", fallback: ["claude-y"], extras: { mcp: {}, instructions: "" } };
{
	reset();
	const asked = [];
	const r = newResult();
	await ext.runExternal(claudeAgent, "oi", scratch, undefined, r, () => {}, failStart, () => async (title, body) => (asked.push({ title, body }), true));
	out.claudeFalso = { asked: asked.length, title: asked[0]?.title ?? null, body1: String(asked[0]?.body ?? "").split("\n")[0] ?? null, stopReason: r.stopReason ?? null, agentModel: claudeAgent.model, fileModel: modelInFile() };
}

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
