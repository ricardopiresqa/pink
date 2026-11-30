// Clique em MEUS AGENTES (Pink, card 1dfwh7kh4bu): own:i com um agente rodando (live, sem mark ou "●") cujo nome bate
// (minúsculo) vai para /acompanhar <id> <index>; parado, concluído, outro nome ou sem live segue em /meus-agentes abrir.
// Fontes de extensions/pink-ui.ts com fake de editor (como f50_ui_driver.mjs); a caixa recebe o comando digitado.
// Uso: node clique_meu_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "clique-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const plain = { fg: (_n, t) => t, bg: (_n, t) => t };
const out = {};

class FakeEditor {
	constructor(tui, theme, kb, opts) { this.opts = opts; }
	render() { return ["typed"]; }
}
// uma sessão de Pink com a caixa espiada: o que o clique digitar aparece em `typed`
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
	return { typed, pink: ui.PINK };
}
// estado de uma abertura: MEUS AGENTES com `own` (nomes), a coluna direita com `rightAgents` (rodando/parados/concluídos)
function click(own, rightAgents, y = 5, sub = undefined) {
	const b = boot();
	b.pink.own = own;
	b.pink.rightAgents = rightAgents;
	b.pink.rightHits = { mcp: 1, own: 2, ownAdd: 3, ...Object.fromEntries(own.map((_, i) => [`own:${i}`, y + i])), ...(sub === undefined ? {} : { [`sub:0`]: sub }) };
	const res = globalThis.__pinkFrame.mouse("right", { type: "click", button: "left", y: y + (sub === undefined ? 0 : 0) });
	return { handled: res?.handled === true, typed: b.typed };
}
const live = (id, index) => ({ id, index });
const working = (agent, id = "ag1", index = 2) => ({ agent, live: live(id, index) });
const meu = (name, slug = name.toLowerCase()) => ({ name, slug });

// positivo: o agente rodando, nome igual (minúsculo)
out.positivo = click([meu("revisor")], [working("revisor")]);
// maiúsculas/minúsculas: o nome em MAIÚSCULAS no Meus agentes e o agente com maiúscula no live
out.caixaMeuMaiusc = click([meu("REVISOR", "revisor")], [working("revisor")]);
out.caixaAgenteMaiusc = click([meu("revisor")], [working("Revisor")]);
// rodando com mark "●" também conta
out.marcaBolinha = click([meu("revisor")], [{ agent: "revisor", mark: "●", live: live("ag2", 4) }]);
// parado: live, mas a marca diz que não está rodando (pausa)
out.parado = click([meu("revisor")], [{ agent: "revisor", mark: "⏸", live: live("ag1", 2) }]);
// concluído: ✓ e ✗ abrem a conversa
out.concluidoOk = click([meu("revisor")], [{ agent: "revisor", mark: "✓", live: live("ag1", 2) }]);
out.concluidoErro = click([meu("revisor")], [{ agent: "revisor", mark: "✗", live: live("ag1", 2) }]);
// outro nome: o rodando é de outro agente
out.outroNome = click([meu("tradutor")], [working("revisor")]);
// sem live: o agente aparece nos rodando sem passos ao vivo
out.semLive = click([meu("revisor")], [{ agent: "revisor" }]);
// subagente (sub:i) continua como antes, mesmo com o nome de Meus agentes diferente
out.sub = (() => {
	const b = boot();
	b.pink.own = [];
	b.pink.rightAgents = [working("qualquer", "sub1", 7)];
	b.pink.rightHits = { mcp: 1, own: 2, ownAdd: 3, "sub:0": 9 };
	globalThis.__pinkFrame.mouse("right", { type: "click", button: "left", y: 9 });
	return { typed: b.typed };
})();

process.stdout.write(JSON.stringify(out) + "\n");
