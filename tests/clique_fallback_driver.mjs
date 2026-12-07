// Plano B do clique em MEUS AGENTES (pink-ui.ts ~l.1503-1520 + __pinkAgentClick do pink-equipe.ts).
// Cenários com `__pinkAgentClick` falso: watch/watchIn/open rejeitam, devolvem false ou dão certo, e o driver conta o que foi
// chamado e o que a caixa recebeu (`typed`). Mesmo fake de editor de clique_meu_driver.mjs. Não roda agente de verdade.
// Uso: node clique_fallback_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "clique-fb-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const plain = { fg: (_n, t) => t, bg: (_n, t) => t };
const out = {};

class FakeEditor {
	constructor(tui, theme, kb, opts) { this.opts = opts; }
	render() { return ["typed"]; }
}
function boot() {
	const typed = [];
	const pi = { on() {}, getThinkingLevel: () => "off", exec: async () => ({ stdout: "main\n" }) };
	const captured = {};
	const tui = { mode: "tui", terminal: { rows: 40 }, requestRender() {} };
	const ctx = {
		mode: "tui", cwd: "C:\\proj\\demo", model: { id: "thoth", provider: "thoth", contextWindow: 128000 }, getContextUsage: () => ({ percent: 1, contextWindow: 128000 }),
		sessionManager: { getEntries: () => [{ type: "message" }] },
		ui: { theme: plain, setHeader: (f) => (captured.header = f(tui, plain)), setFooter: (f) => (captured.footer = f(tui, plain)), setEditorComponent: (f) => (captured.editor = f(tui, plain, {})) },
	};
	ui.install(pi, ctx, { CustomEditor: FakeEditor, version: "9.9" });
	captured.editor.setText = (t) => typed.push(t);
	captured.editor.handleInput = () => {};
	return { typed, pink: ui.PINK, ctx };
}
const live = (id, index) => ({ id, index });
const meu = (name, slug = name.toLowerCase()) => ({ name, slug });
const flush = () => new Promise((resolve) => setTimeout(resolve, 30));
const rejects = (msg) => () => Promise.reject(new Error(msg));
const resolves = (value) => () => Promise.resolve(value);

// clique num agente meu rodando (own:0 no y 5, live ag1/2); `spy` guarda o que watch/watchIn/open receberam
async function clickLive(makeDirect) {
	const b = boot();
	b.pink.own = [meu("revisor")];
	b.pink.rightAgents = [{ agent: "revisor", live: live("ag1", 2) }];
	b.pink.rightHits = { mcp: 1, own: 2, ownAdd: 3, "own:0": 5 };
	globalThis.__pinkAgentClick = typeof makeDirect === "function" ? makeDirect(b.ctx) : makeDirect;
	globalThis.__pinkFrame.mouse("right", { type: "click", button: "left", y: 5 });
	await flush();
	return { typed: b.typed, ctx: b.ctx };
}

// clique num agente meu parado (sem live): cai em open/meus-agentes
async function clickOwn(direct) {
	const b = boot();
	b.pink.own = [meu("revisor")];
	b.pink.rightAgents = [];
	b.pink.rightHits = { mcp: 1, own: 2, ownAdd: 3, "own:0": 5 };
	globalThis.__pinkAgentClick = direct;
	globalThis.__pinkFrame.mouse("right", { type: "click", button: "left", y: 5 });
	await flush();
	return { typed: b.typed };
}

// 1. ctx velho no watch direto: cai no watchIn com o ctx desta tela; sem comando
{
	const calls = { watchIn: [] };
	const r = await clickLive((ctx) => ({
		watch: rejects("ctx is stale"),
		watchIn: (other, id, index) => { calls.watchIn.push({ sameCtx: other === ctx, id, index }); return Promise.resolve(true); },
	}));
	out.ctxVelhoCaiNoWatchIn = { typed: r.typed, watchInCalls: calls.watchIn.length, args: calls.watchIn[0] ?? null };
}
// 2. watchIn também falha: cai no comando /acompanhar
out.watchInFalhaCaiNoComando = (await clickLive({
	watch: rejects("ctx is stale"),
	watchIn: rejects("ctx is stale"),
})).typed;
// 3. watch devolve false: plano B (watchIn) com o ctx da tela, que dá certo
{
	const calls = { watchIn: 0 };
	const r = await clickLive({ watch: resolves(false), watchIn: () => { calls.watchIn++; return Promise.resolve(true); } });
	out.watchFalseCaiNoPlanoB = { typed: r.typed, watchInCalls: calls.watchIn };
}
// 4. watch false e sem watchIn: comando
out.watchFalseSemWatchIn = (await clickLive({ watch: resolves(false) })).typed;
// 5. watch false e watchIn false: comando
out.watchFalseWatchInFalseComando = (await clickLive({ watch: resolves(false), watchIn: resolves(false) })).typed;
// 6. open rejeitado no clique de agente parado: /meus-agentes abrir
out.openRejeitadoRodaMeusAgentes = (await clickOwn({ open: rejects("ctx is stale") })).typed;
// 7. open sem a função (fora do mux): direto no comando
out.semOpenRodaMeusAgentes = (await clickOwn({})).typed;
// 8. caminho feliz no live: watch resolve sem false (janela fechada pela pessoa): nada de fallback
{
	const calls = { watchIn: 0 };
	const r = await clickLive({ watch: resolves(undefined), watchIn: () => { calls.watchIn++; return Promise.resolve(true); } });
	out.caminhoFelizNaoChamaFallback = { typed: r.typed, watchInCalls: calls.watchIn };
}
// 9. caminho feliz no open: nenhum comando
out.openFelizNaoRodaComando = (await clickOwn({ open: resolves(undefined) })).typed;
// 10. sem __pinkAgentClick: comando direto (caminho antigo)
out.semDiretoRodaComando = (await clickLive(undefined)).typed;

process.stdout.write(JSON.stringify(out) + "\n");
