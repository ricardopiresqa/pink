// Fim da rodada do /agente (owner 2026-12-11): o pink:agent_settled sai mesmo com erro no meio, e o pendente expira sem a lateral.
// Uso: node fim_rodada_driver.mjs <pink-agente.ts> <url do pi-tui> <url do pi-coding-agent>. Saída: uma linha JSON.
const [url, tuiUrl, codingUrl] = process.argv.slice(2);
const mod = await import(url);
const rejections = [];
process.on("unhandledRejection", (error) => rejections.push(String(error?.message ?? error)));
const sent = [], commands = {}, handlers = {}, events = [];
const pi = {
	registerCommand: (name, spec) => (commands[name] = spec),
	on: (event, fn) => (handlers[event] = fn),
	sendMessage: (message) => {
		if (globalThis.__boom && message.customType === "pink-agente") {
			globalThis.__boom = false;
			throw new Error("boom de teste"); // a resposta não chega ao Pink: o fim da rodada tem que sair mesmo assim
		}
		sent.push(message);
	},
	registerMessageRenderer: () => {},
	events: { emit: (name, payload) => events.push({ name, error: payload?.error ?? null, text: payload?.text ?? null }), on: () => {} },
};
const agents = [{ name: "claude", external: "claude" }];
let lastResult;
const run = async (agent, text, cwd, signal, result, emit, start, ask, resume) => {
	lastResult = result;
	resume.id = resume.id ?? "sess-1";
	if (text === "bg") result.subagents = { b1: { agent: "tifa", task: "Gherkin", started: Date.now(), state: "running", background: true } };
	result.messages.push({ content: [{ type: "text", text: `resposta a ${text}` }] });
	result.stopReason = "stop";
	emit();
};
mod.default(pi, () => agents, run, async () => [], () => ({ mcp: {}, instructions: "" }), () => Promise.all([import(tuiUrl), import(codingUrl)]));
const ui = {
	notify: () => {},
	setStatus: () => {
		if (globalThis.__statusBoom) {
			globalThis.__statusBoom = false;
			throw new Error("status boom de teste"); // erro no começo da rodada, antes do trabalho
		}
	},
	setWidget: () => {},
	select: async () => undefined,
	confirm: async () => true,
};
const ctx = { hasUI: false, cwd: "C:\\proj", ui };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const input = (text) => Promise.resolve().then(() => handlers.input({ text, source: "interactive" }, ctx)).catch(() => undefined);
const settled = () => events.filter((event) => event.name === "pink:agent_settled");
const out = {};

await commands.agente.handler("claude", ctx);
// 1) a resposta não chega ao Pink (sendMessage lança): o pink:agent_settled sai uma vez, com o texto
globalThis.__boom = true;
await input("ok1");
await delay(30);
out.boomSettled = settled().length;
out.boomText = settled()[0]?.text ?? null;
// 2) setStatus lança logo no começo da rodada: o fim ainda sai
events.length = 0;
globalThis.__statusBoom = true;
await input("ok2");
await delay(30);
out.statusSettled = settled().length;
out.statusText = settled()[0]?.text ?? null;
// 3) sem a lateral (sem tique do widget), o subagente em segundo plano pendente expira pelo prazo de inatividade
events.length = 0;
process.env.PINK_SUBAGENT_IDLE_MIN = "0.001";
await input("bg");
out.pendingAtFirst = lastResult.subagents.b1.state;
await delay(400);
out.pendingAfterIdle = lastResult.subagents.b1.state;
delete process.env.PINK_SUBAGENT_IDLE_MIN;
out.rejections = rejections.length;
console.log(JSON.stringify(out));
