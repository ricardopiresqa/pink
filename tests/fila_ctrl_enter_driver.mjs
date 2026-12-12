// Fila com ctrl+enter (extensions/pink-ui.ts handleInput + extensions/pink-agente.ts __pinkAgentSendNow), sem PTY.
// Usa o matchesKey REAL do pi-tui (dist/keys.js), o install REAL do pink-ui.ts (com um editor base falso) e o default
// export REAL do pink-agente.ts (com pink, lista de agentes e run falsos). O run nunca termina sozinho: o agente fica
// ocupado até o teste resolver a rodada. Saída: uma linha JSON.
// Uso: node fila_ctrl_enter_driver.mjs <raiz do Pink> <pasta temporária>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

const [root, scratch] = process.argv.slice(2);
process.env.FILA_PINK_ROOT = root; // antes do primeiro register: o worker dos hooks copia o ambiente quando nasce
register(new URL("./equipe_hooks.mjs", import.meta.url));
register(new URL("./fila_hooks.mjs", import.meta.url));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
fs.mkdirSync(process.env.PINK_CODING_AGENT_DIR, { recursive: true });
delete process.env.PINK_MUX_CHILD;

// matchesKey real do pi-tui instalado (o mesmo que o pink-ui recebe do Pink)
const DEPS = process.env.PINK_DEPS_DIR || "C:\\Users\\rixar\\.thoth\\pink\\node_modules";
const { matchesKey } = await import(pathToFileURL(path.join(DEPS, "@earendil-works", "pi-tui", "dist", "keys.js")).href);
const agenteTs = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const uiTs = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const out = {};
const avisos = []; // ui.notify: o que o /agente e o pink-ui responderam (diagnóstico da rodada)

// pink falso: guarda os ouvintes; qualquer outro método é no-op
const ouvintes = {};
const comandos = {};
const pinkBase = {
	on(nome, fn) { (ouvintes[nome] ??= []).push(fn); },
	registerCommand(nome, def) { comandos[nome] = def; },
	// o pink-ui consulta a branch com exec().then: devolve resultado vazio, sem processo
	exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false }),
};
const pink = new Proxy(pinkBase, { get: (t, p) => (p in t ? t[p] : () => undefined) });

// ui falso: captura o editor e os widgets; métodos sem interesse são no-op
let fabricaEditor;
const widgets = [];
const uiBase = {
	setEditorComponent(f) { fabricaEditor = f; },
	// como o pi-tui: a fábrica é chamada ao montar o widget, com a tela (é aí que screenRef recebe a tela)
	setWidget(chave, f) { widgets.push({ chave, f }); try { f(tela, {}); } catch { /* fábrica sem tela: o widget não aparece */ } },
	notify(msg, tipo) { avisos.push(`${tipo ?? "info"}: ${msg}`); }, setStatus() {},
};
const ui = new Proxy(uiBase, { get: (t, p) => (p in t ? t[p] : () => undefined) });
const ctx = { ui, cwd: scratch, hasUI: true, isIdle: () => true, sessionManager: { getBranch: () => [] }, waitForIdle: async () => {}, abort() {} };

// tela falsa: conta os requestRender e é entregue às fábricas dos widgets (é aí que screenRef é atribuído)
let renders = 0;
const tela = { requestRender() { renders++; } };

// run falso: cada chamada fica pendente até o teste resolver
const execucoes = [];
const pendentes = [];
const run = (agent, texto) => {
	execucoes.push(String(texto));
	return new Promise((resolve) => pendentes.push(resolve));
};
// o pink-agente manda o texto com o contexto anterior antes ("contexto\ntexto"): conta como chegado se termina no texto
const chegou = (lista, texto) => lista.some((t) => t === texto || t.endsWith(`\n${texto}`));
const libera = async () => {
	while (pendentes.length) pendentes.shift()({ stopReason: "stop", text: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 } });
	for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

// editor base falso: Enter (matchesKey "enter") envia o texto; o resto digita. Mesmo comportamento que o pi-tui para o caminho legado
class EditorBase {
	constructor() { this.texto = ""; this.enviados = []; this.renderedAutocompleteHeight = 0; this.history = []; }
	getText() { return this.texto; }
	setText(t) { this.texto = t; }
	handleInput(data) {
		if (matchesKey(data, "enter")) {
			const t = this.texto;
			this.texto = "";
			if (t.trim()) { this.enviados.push(t); submeter(t); }
			return;
		}
		if (data.length === 1 && data >= " ") this.texto += data;
	}
}
// Enter enviado pelo editor base: vai ao ouvinte "input" do pink (o mesmo que o pink faria)
// os ouvintes "input" rodam em ordem até um responder "handled" (como o Pink faz); "continue" passa ao seguinte
// síncrono: o envio tem de estar feito quando o teste retoma. Ouvinte assíncrono (promessa) não para a cadeia aqui
const respostasInput = [];
const submeter = (texto) => {
	for (const fn of ouvintes.input ?? []) {
		const r = fn({ type: "input", text: texto, source: "user" }, ctx);
		respostasInput.push(r && typeof r.then === "function" ? "promessa" : String(r?.action));
		if (r?.action === "handled") return r;
	}
};

// 1) instala o pink-ui com o editor base e cria o editor
uiTs.install(pink, ctx, { CustomEditor: EditorBase, SessionManager: class {}, matchesKey, onPalette: () => {}, onAgent: () => {} });
const editor = fabricaEditor(tela, {}, {});

// 2) instala o pink-agente (default export), com um agente de fixture e o run falso
const agentes = [{ name: "agente-teste", slug: "agente-teste", file: path.join(scratch, "agente-teste.md"), command: "__sem_programa_teste__", external: "claude", args: [], model: "m", description: "", fallback: [], skills: [], body: "" }];
agenteTs.default(pink, () => agentes, run, async () => [], () => ({ mcp: {}, instructions: "" }));
// com modelo no argumento o /agente ativa direto (sem o menu de modelos, que não existe aqui)
await comandos.agente.handler("agente-teste m", ctx);
await libera(); // o aquecimento e o primeiro turno não podem deixar rodada pendente

const digita = (texto) => { editor.setText(texto); };
const ctrlEnter = (data) => editor.handleInput(data);

// (b) agente livre + ctrl+enter: cai no Enter e envia
{
	digita("livre");
	const antes = execucoes.length;
	ctrlEnter("\x1b[13;5u");
	out.diag = { ouvintesInput: (ouvintes.input ?? []).length, enviadosAntes: editor.enviados.length, primeiroEnviado: editor.enviados[0] ?? null,sendNowType: typeof globalThis.__pinkAgentSendNow, matchEnter: matchesKey("\r", "enter") };
out.livreCtrlEnter = { enviou: chegou(execucoes.slice(antes), "livre"), caixaLimpa: editor.getText() === "" };
	await libera();
}
// (c, livre) "\n" legado e "\r": mesmo resultado do Enter
{
	digita("nlivre");
	const a = execucoes.length;
	ctrlEnter("\n");
	out.livreLegadoLF = { enviou: chegou(execucoes.slice(a), "nlivre"), caixaLimpa: editor.getText() === "" };
	await libera();
	digita("rlivre");
	const b = execucoes.length;
	ctrlEnter("\r");
	out.livreCR = { enviou: chegou(execucoes.slice(b), "rlivre"), caixaLimpa: editor.getText() === "" };
	await libera();
}

// (a) agente ocupado + texto + ctrl+enter: vai à fila, caixa limpa, requestRender chamado
const primeira = execucoes.length;
ctrlEnter("\r");
digita("primeira");
ctrlEnter("\r"); // Enter: envia a primeira e deixa o agente ocupado
out.ocupadoPrimeira = { rodou: chegou(execucoes.slice(primeira), "primeira") };
digita("segunda");
const rendersAntes = renders;
const execAntes = execucoes.length;
ctrlEnter("\x1b[13;5u");
out.ocupadoCtrlEnter = {
	naoRodouAgora: execucoes.length === execAntes,
	caixaLimpa: editor.getText() === "",
	renderChamado: renders > rendersAntes,
};

// (c, ocupado) "\n" legado ocupado: mesmo resultado do Enter (entra na fila pelo ouvinte "input")
digita("nbusy");
const renderLF = renders;
ctrlEnter("\n");
out.ocupadoLegadoLF = { caixaLimpa: editor.getText() === "", naoRodouAgora: execucoes.length === execAntes, renderChamado: renders > renderLF };

// (d) caixa vazia ocupada: nada na fila
digita("");
const fila = { antes: execucoes.length };
const retorno = globalThis.__pinkAgentSendNow?.("");
ctrlEnter("\x1b[13;5u");
out.vaziaOcupada = { sendNowFalso: retorno === false, caixaLimpa: editor.getText() === "" };

// (e) \x1b[27;5;13~ igual ao (a)
digita("eq");
const renderE = renders;
ctrlEnter("\x1b[27;5;13~");
out.ocupadoModifyOther = { caixaLimpa: editor.getText() === "", naoRodouAgora: execucoes.length === execAntes, renderChamado: renders > renderE };

// libera: a fila sai numa mensagem só, com o que entrou na ordem (segunda, nbusy, eq); nada vazio
const antesLibera = execucoes.length;
await libera();
const depois = execucoes.slice(antesLibera);
out.flush = { mensagens: depois.length, texto: depois[0] ?? null, exato: chegou(depois, "segunda\n\nnbusy\n\neq") };
out.sem_vazio = !depois.some((t) => t.trim() === "");

out.avisos = avisos;
out.respostasInput = respostasInput;
process.stdout.write(`${JSON.stringify(out)}\n`);
