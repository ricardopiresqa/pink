// Pink UI (F50b): the OpenCode look on top of the Pink engine.
//
//   home (empty session)   a big PINK in the middle, the input box right under it, a line of hints
//   session                the logo goes away; full-screen frame: top bar, SESSÕES | conversation + input box | CONTEXTO/PLANO/
//                          ALTERAÇÕES/SESSÃO, bottom bar; the side columns come and go with the terminal width
//
// Loaded by default by the Pink build (pink/rebrand.json patches the extension list). It uses the public extension API
// (setHeader, setEditorComponent, setFooter, setWidget, registerMarkdownTransformer); the root layout and the label over each
// answer, the pink bar of the user message and the root layout come from three small dist patches (frame-layout,
// assistant-footer, user-bar) that only call globalThis.__pinkFrame, __pinkAssistantFooter and __pinkUserBar.
// The layout functions are pure and exported for tests.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { builtinWithArgs, choose, completeFrom, noArgs, saveLang, t, unknown } from "./pink-i18n.ts";
import { micBar } from "./pink-microfone.ts";

// ↑/↓ na caixa trazem as mensagens já enviadas (owner 2026-11-28): o editor do motor já navega, mas o histórico morria com
// a sessão; agora fica em disco, as 100 últimas, mais nova primeiro
export const HISTORY_MAX = 100;
// /efeitos (guia de design, seção 8 e 10): movimento e cor ligados ou não, salvo entre sessões. Usa as mesmas chaves que
// os efeitos já leem (PINK_REDUCED_MOTION e NO_COLOR); a variável que a pessoa definiu fora do Pink sempre vale.
export const effectsFile = (env = process.env) => path.join(env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent"), "efeitos.json");
export const EFFECTS = {
	completo: { motion: true, color: true, label: t("Completo: animações e cores", "Completo: animaciones y colores", "Full: animations and colors") },
	reduzido: { motion: false, color: true, label: t("Reduzido: cores, sem animação", "Reducido: colores, sin animación", "Reduced: colors, no animation") },
	simples: { motion: false, color: false, label: t("Simples: sem animação e sem cor", "Simple: sin animación ni color", "Plain: no animation, no color") },
};
const effectsOwn = { motion: process.env.PINK_REDUCED_MOTION !== undefined, color: process.env.NO_COLOR !== undefined };
export function applyEffects(name, env = process.env) {
	const item = EFFECTS[name];
	if (!item) return false;
	const own = env === process.env ? effectsOwn : { motion: false, color: false };
	if (!own.motion) item.motion ? delete env.PINK_REDUCED_MOTION : (env.PINK_REDUCED_MOTION = "1");
	if (!own.color) item.color ? delete env.NO_COLOR : (env.NO_COLOR = "1");
	return true;
}
export function saveEffects(name, env = process.env) {
	if (!applyEffects(name, env)) return false;
	try {
		fs.mkdirSync(path.dirname(effectsFile(env)), { recursive: true });
		fs.writeFileSync(effectsFile(env), JSON.stringify({ effects: name }));
		return true;
	} catch {
		return false;
	}
}
try {
	applyEffects(JSON.parse(fs.readFileSync(effectsFile(), "utf8"))?.effects);
} catch {
	/* sem escolha salva: completo */
}
export const historyFile = (env = process.env) => path.join(env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent"), "historico.json");
export function loadHistory(file = historyFile()) {
	try {
		const items = JSON.parse(fs.readFileSync(file, "utf8"));
		return Array.isArray(items) ? items.filter((item) => typeof item === "string" && item.trim()).slice(0, HISTORY_MAX) : [];
	} catch {
		return [];
	}
}
export function saveHistory(items, file = historyFile()) {
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify(items.slice(0, HISTORY_MAX)));
	} catch {} // sem disco o histórico fica só nesta sessão, como antes
}
export const LOGO = [
	"██████╗ ██╗███╗   ██╗██╗  ██╗",
	"██╔══██╗██║████╗  ██║██║ ██╔╝",
	"██████╔╝██║██╔██╗ ██║█████╔╝ ",
	"██╔═══╝ ██║██║╚██╗██║██╔═██╗ ",
	"██║     ██║██║ ╚████║██║  ██╗",
	"╚═╝     ╚═╝╚═╝  ╚═══╝╚═╝  ╚═╝",
];
export const HOME_WIDTH = 78; // the input box on the home screen, like OpenCode's centered prompt
export const BAR = "▌"; // a barra rosa cheia da caixa de envio e da mensagem do usuário (#ff6eb4, a cor accent do tema)
// códigos que não ocupam coluna: CSI (cor, cursor), OSC (links) e APC/DCS/PM/SOS (o Pink marca o cursor com
// \x1b_pi:c\x07). Contar o marcador como texto deixava a faixa da caixa de digitar 7 colunas mais curta.
const ANSI = /\u001b\[[0-9;?]*[ -\/]*[@-~]|\u001b[\]_P^X][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const ANSI_SPLIT = /(\u001b\[[0-9;?]*[ -\/]*[@-~]|\u001b[\]_P^X][^\u0007\u001b]*(?:\u0007|\u001b\\))/;

export function visible(text) {
	return [...String(text).replace(ANSI, "")].length;
}

export function fit(text, width) {
	// keep the styled text, cut by visible width (the input box and the footer never exceed their width)
	if (visible(text) <= width) return text;
	let out = "";
	let seen = 0;
	for (const part of String(text).split(ANSI_SPLIT)) {
		if (/^\u001b/.test(part)) {
			out += part;
			continue;
		}
		for (const ch of part) {
			if (seen >= width) return out;
			out += ch;
			seen += 1;
		}
	}
	return out;
}

// como fit, mas deixa claro que foi cortado: a última coluna vira "…"
export function ellipsis(text, width) {
	return width > 1 && visible(text) > width ? `${fit(text, width - 1)}…` : fit(text, width);
}

export function pad(text, width) {
	return text + " ".repeat(Math.max(0, width - visible(text)));
}

export function center(text, width) {
	return " ".repeat(Math.max(0, Math.floor((width - visible(text)) / 2))) + text;
}

// degradê do logo (Renoir): rosa da marca → orquídea, da esquerda para a direita; `sweep` = progresso 0..1 da faixa de luz
// que passa uma vez ao abrir (null = sem varredura). NO_COLOR: sem degradê, a cor do tema
export const ORCHID_RGB = [208, 140, 255];
export const SWEEP_MS = 800;
export function logoLines(theme, width, sweep = null) {
	if (width < LOGO[0].length + 2) return [theme.fg("accent", "PINK")].map((line) => center(line, width));
	const cols = LOGO[0].length;
	setAppearance(theme);
	const front = sweep == null ? -99 : sweep * (cols + 12) - 6;
	return LOGO.map((row) => {
		let out = "";
		[...row].forEach((ch, x) => {
			if (ch === " ") return void (out += ch);
			if (ch !== "█" || process.env.NO_COLOR) return void (out += ch === "█" ? theme.fg("accent", ch) : theme.fg("dim", ch));
			const base = mix(PINK_RGB, ORCHID_RGB, x / Math.max(1, cols - 1));
			const glow = Math.max(0, 1 - Math.abs(x - front) / 5);
			out += paint(...mix(base, [255, 255, 255], glow * 0.7), ch);
		});
		return center(out, width);
	});
}

export const HEADER_BODY = LOGO.length + 3; // logo, blank, subtitle, trailing blank
export const EDITOR_BODY = 7; // the box (5 rows) + a blank row + the hints

export function homeTop(rows, bodyHeight = HEADER_BODY, editorHeight = EDITOR_BODY) {
	// the logo and the input are one group: centered together, with the footer's row left out
	return Math.max(1, Math.floor((rows - 1 - bodyHeight - editorHeight) / 2));
}

export function homeHeader({ theme, width, rows, subtitle, sweep = null }) {
	const body = [...logoLines(theme, width, sweep), "", center(theme.fg("muted", subtitle), width), ""];
	return [...Array(homeTop(rows, body.length)).fill(""), ...body];
}

export function homeBottomPad(rows, headerHeight, editorHeight) {
	// blank rows under the hints so that, with the editor fixed at the bottom (fullscreen), the box sits right under the logo
	return Math.max(0, rows - 1 - headerHeight - editorHeight);
}

export function inputBox({ theme, content, width, label, inline = false, hints = BOX_HINTS, mic = "", barRgb = undefined }) {
	// `content` are the lines of the built-in editor without its top and bottom borders; the box is exactly `width` wide.
	// Barra rosa cheia à esquerda + fundo, como a barra do OpenCode (owner 2026-10-29, pink.3; antes era a borda inteira);
	// `inline`: o rótulo "Build · modelo" fica à direita da primeira linha (o editor foi desenhado mais estreito para caber);
	// senão ele vai para a linha das dicas, à esquerda
	const text = Math.max(1, width - 3); // a barra e um espaço de cada lado
	const panel = (value) => (theme.bg ? theme.bg("userMessageBg", value) : value);
	// o editor do Pink devolve a linha com "resetar cor" no meio (cursor, texto): sem reaplicar o fundo depois de cada reset,
	// a faixa do texto ficava preta e só o rodapé da caixa ficava rosado
	const open = theme.bg ? theme.bg("userMessageBg", "\u0000").split("\u0000")[0] : "";
	const keep = (value) => (open ? value.replace(/\x1b\[(?:0|49)?m/g, (reset) => reset + open) : value);
	setAppearance(theme);
	const bar = barRgb && !process.env.NO_COLOR ? paint(...barRgb, BAR) : theme.fg("accent", BAR);
	const row = (value) => `${bar}${panel(keep(` ${pad(fit(value, text), text)} `))}`;
	const hint = hints ? theme.fg("dim", hints) : "";
	const lines = inline && label ? [footerLine({ theme, width: text, left: content[0] ?? "", right: label }), ...content.slice(1)] : content;
	const own = !inline && label && visible(label) + 1 + visible(hint) > text;
	const left = inline || !label || own ? "" : theme.fg("muted", label);
	// os botões do microfone (opcional) vão antes das dicas; sem lugar para os dois, as dicas saem
	const tip = mic ? (hint && visible(left) + 1 + visible(mic) + 3 + visible(hint) <= text ? `${mic}   ${hint}` : mic) : hint;
	// a coluna onde os botões começam dentro da caixa (a barra e um espaço vêm antes), para o clique
	const at = (rowIndex) => Object.assign(out, mic ? { micAt: { y: rowIndex, x: own ? 2 : 2 + Math.max(visible(left) + 1, text - visible(tip)) } } : {});
	let out;
	if (own) {
		// rótulo e dicas não cabem juntos: o rótulo ganha a linha dele, em vez de cortar as dicas; as dicas embaixo,
		// alinhadas à esquerda com o rótulo (à direita ficavam com um recuo solto na tela dividida, owner 2026-11-26)
		// janela estreita: o que não cabe é cortado com "…" em vez de ser cortado seco (owner 2026-11-30); o modelo, no fim do rótulo, encurta primeiro
		out = [row(""), ...lines.map(row), row(""), row(ellipsis(theme.fg("muted", label), text)), row(ellipsis(tip, text)), row("")];
		return at(out.length - 2);
	}
	// linha vazia também embaixo do rótulo, como a caixa do OpenCode (owner 2026-11-24)
	out = [row(""), ...lines.map(row), row(""), row(ellipsis(footerLine({ theme, width: text, left, right: tip }), text)), row("")];
	return at(out.length - 2);
}

export function footerLine({ theme, width, left, right }) {
	const gap = Math.max(1, width - visible(left) - visible(right));
	return ellipsis(`${left}${" ".repeat(gap)}${right}`, width);
}

// "thoth  thoth  off" dizia modelo, provedor e nível sem explicar nada: agora o nome do modelo, o provedor só quando é
// outro, e o nível só quando está ligado ("Sonnet 5.5 · medium", o nível sempre na palavra em inglês)
// como no OpenCode, o agente (Build/Plano) vem antes do modelo, na cor da marca
export function modelLabel({ theme, model, thinking, agent, permission = "edits", external = Reflect.get(globalThis, "__pinkExternalAgent"), link = undefined }) {
	const dot = linkLabel(theme, link);
	return dot + modelName({ theme, model, thinking, agent, permission, external });
}
function modelName({ theme, model, thinking, agent, permission, external }) {
	const mode =agent !== "build" ? "" : permission === "ask" ? t(" (pergunta tudo)", " (pregunta todo)", " (ask everything)") : permission === "all" ? t(" (permite tudo)", " (permite todo)", " (allows everything)") : "";
	const who = AGENTS[agent] ? `${theme.fg("accent", `${AGENTS[agent].label}${mode}`)}${theme.fg("muted", " · ")}` : "";
	// /agente ligado (card 1dfwh7kgfjr): o Build fica; no lugar do modelo do Pink, o agente instalado e o modelo dele
	if (external?.name) return `${who}${external.name}${theme.fg("muted", ` · ${externalModelName(external.model) ?? t("modelo padrão", "modelo predeterminado", "default model")}${external.effort ? ` · ${external.effort}` : ""}`)}`;
	if (!model) return `${who}${theme.fg("muted", t("sem modelo", "sin modelo", "no model"))}`;
	const name = model.name || model.id;
	const provider = model.provider && model.provider !== model.id && model.provider !== name ? theme.fg("muted", ` · ${model.provider}`) : "";
	const level = thinking && thinking !== "off" ? theme.fg("muted", ` · ${thinking}`) : "";
	return `${who}${name}${provider}${level}`;
}

export function hintsLine({ theme, width }) {
	return center(theme.fg("dim", t("ctrl+p comandos   tab agente   alt+m modo   @ arquivo   ! bash   ↑ anteriores   shift+tab pensar   ctrl+t pensamento   ctrl+c sair", "ctrl+p comandos   tab agente   alt+m modo   @ archivo   ! bash   ↑ anteriores   shift+tab pensar   ctrl+t razonamiento   ctrl+c salir", "ctrl+p commands   tab agent   alt+m mode   @ file   ! bash   ↑ previous   shift+tab think   ctrl+t thinking   ctrl+c quit")), width);
}

// -- funções do OpenCode (owner 2026-10-28: "gosto muito do opencode, poderia replicar as funções dele")
// agentes: Build (padrão, tudo liberado) e Plano (só leitura: analisa e planeja, não edita), trocados com tab na caixa vazia
export const AGENTS = { build: { label: "Build" }, plan: { label: t("Plano", "Plan", "Plan") } };
const READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls", "todowrite", "tool_search"]);
export const PLAN_PROMPT = "\n\n# Modo Plano (Pink)\nVocê está no agente Plano: só leia, pesquise e planeje. Não edite nem crie arquivos e não rode comandos que mudem o projeto. Termine com um plano em passos; o usuário troca para o agente Build (tab) para executar.";

export function planDecision(toolName, annotations) {
	if (READ_ONLY_TOOLS.has(toolName) || annotations?.readOnlyHint === true) return "allow";
	return toolName === "bash" ? "ask" : "block";  // como o agente plan do OpenCode: edição negada, shell só com confirmação
}

// paleta de comandos (ctrl+p, como no OpenCode): os comandos do Pink com a descrição em português e os das extensões
export const BUILTIN_COMMANDS = [
	["new", t("Nova sessão", "Nueva sesión", "New session")], ["resume", t("Trocar de sessão (lista as salvas)", "Cambiar de sesión (lista las guardadas)", "Switch session (lists saved ones)")], ["sessions", t("Sessões desta pasta", "Sesiones de esta carpeta", "Sessions in this folder")], ["delete-session", t("Apagar sessão (vai para a lixeira .trash)", "Borrar sesión (va a la papelera .trash)", "Delete session (moves it to the .trash bin)")], ["name", t("Renomear a sessão", "Renombrar la sesión", "Rename the session")],
	["model", t("Escolher o modelo", "Elegir el modelo", "Choose the model")], ["thinking", t("Nível de pensamento", "Nivel de razonamiento", "Thinking level")], ["themes", t("Escolher o tema", "Elegir el tema", "Choose the theme")], ["settings", t("Configurações", "Configuración", "Settings")],
	["undo", t("Desfazer a última mensagem e as mudanças nos arquivos", "Deshacer el último mensaje y los cambios en los archivos", "Undo the last message and the file changes")], ["redo", t("Refazer o que o /undo desfez", "Rehacer lo que deshizo /undo", "Redo what /undo undid")],
	["plan", t("Agente Plano (só leitura)", "Agente Plan (solo lectura)", "Plan agent (read-only)")], ["build", t("Agente Build (edita e roda comandos)", "Agente Build (edita y ejecuta comandos)", "Build agent (edits and runs commands)")], ["todos", t("Lista de tarefas do agente", "Lista de tareas del agente", "The agent's task list")],
	["compact", t("Compactar o contexto", "Compactar el contexto", "Compact the context")], ["tree", t("Árvore da sessão", "Árbol de la sesión", "Session tree")], ["fork", t("Nova sessão a partir de uma mensagem", "Nueva sesión desde un mensaje", "New session from a message")], ["clone", t("Duplicar a sessão", "Duplicar la sesión", "Duplicate the session")],
	["copy", t("Copiar a última resposta", "Copiar la última respuesta", "Copy the last response")], ["export", t("Exportar a sessão (HTML ou JSONL)", "Exportar la sesión (HTML o JSONL)", "Export the session (HTML or JSONL)")], ["share", t("Compartilhar a sessão", "Compartir la sesión", "Share the session")], ["session", t("Dados da sessão", "Datos de la sesión", "Session data")],
	["init", t("Criar ou atualizar o AGENTS.md", "Crear o actualizar el AGENTS.md", "Create or update AGENTS.md")], ["details", t("Mostrar ou esconder a saída das ferramentas", "Mostrar u ocultar la salida de las herramientas", "Show or hide tool output")], ["lateral", t("Mostrar ou esconder a lateral", "Mostrar u ocultar la barra lateral", "Show or hide the sidebar")],
	["hotkeys", t("Atalhos de teclado", "Atajos de teclado", "Keyboard shortcuts")], ["login", t("Entrar num provedor", "Iniciar sesión en un proveedor", "Log in to a provider")], ["logout", t("Sair de um provedor", "Cerrar sesión en un proveedor", "Log out of a provider")], ["mcp", t("Servidores MCP", "Servidores MCP", "MCP servers")],
	["reload", t("Recarregar extensões, temas e atalhos", "Recargar extensiones, temas y atajos", "Reload extensions, themes and shortcuts")], ["quit", t("Sair do Pink", "Salir de Pink", "Quit Pink")],
];

export function paletteItems(extensionCommands = []) {
	const seen = new Set(BUILTIN_COMMANDS.map(([name]) => name));
	const extra = extensionCommands.filter((command) => command?.name && !seen.has(command.name)).map((command) => [command.name, command.description || ""]);
	return [...BUILTIN_COMMANDS, ...extra].map(([name, description]) => `/${name}${description ? `  ${description}` : ""}`);
}

// lista de tarefas (a ferramenta todowrite do OpenCode): o agente escreve a lista inteira a cada mudança
const TODO_STATUS = new Set(["pending", "in_progress", "completed", "cancelled"]);
export function normalizeTodos(todos) {
	return (Array.isArray(todos) ? todos : []).map((item) => ({ content: String(item?.content ?? "").trim(), status: TODO_STATUS.has(item?.status) ? item.status : "pending" })).filter((item) => item.content);
}

// `max`: linhas no total (com o título); passando dele, ficam as em andamento e pendentes e um "+N"
export function todoLines({ theme, todos, width, max = Infinity }) {
	const mark = { pending: theme.fg("dim", "○"), in_progress: theme.fg("accent", "◐"), completed: theme.fg("success", "✓"), cancelled: theme.fg("dim", "✗") };
	const done = todos.filter((item) => item.status === "completed").length;
	const line = (item) => fit(`  ${mark[item.status]} ${item.status === "completed" || item.status === "cancelled" ? theme.fg("dim", item.content) : theme.fg("text", item.content)}`, width);
	const title = fit(`${theme.fg("text", t("Tarefas", "Tareas", "Tasks"))} ${theme.fg("muted", `${done}/${todos.length}`)}`, width);
	if (todos.length + 1 <= max) return [title, ...todos.map(line)];
	const open = todos.filter((item) => item.status === "in_progress").concat(todos.filter((item) => item.status === "pending"));
	const shown = open.slice(0, Math.max(1, max - 2));
	return [title, ...shown.map(line), fit(theme.fg("dim", `  … +${todos.length - shown.length} ${t("tarefas", "tareas", "tasks")}`), width)];
}

export function todosFromBranch(entries) {
	let todos = [];
	for (const entry of entries ?? []) {
		const message = entry?.type === "message" ? entry.message : undefined;
		if (message?.role === "toolResult" && message.toolName === "todowrite" && message.details?.todos) todos = normalizeTodos(message.details.todos);
	}
	return todos;
}

// /undo e /redo como no OpenCode: voltam a conversa E os arquivos. Os arquivos vão para um índice do Git só do Pink
// (GIT_INDEX_FILE à parte): o índice, o HEAD e o stash do usuário não mudam; arquivos ignorados pelo .gitignore ficam de fora.
// um pedido da pessoa: a mensagem dela ao modelo do Pink ou ao /agente (que fica na sessão como custom_message)
export const isAsk = (entry) => (entry?.type === "message" && entry.message?.role === "user") || (entry?.type === "custom_message" && entry.customType === "pink-agente-pedido");

export function lastUserEntry(branch) {
	return [...(branch ?? [])].reverse().find(isAsk);
}

export function parseNameStatus(text) {
	const parts = String(text ?? "").split("\0").filter((part) => part !== "");
	const out = [];
	for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], path: parts[i + 1] });
	return out;
}

function node(name) {
	return process.getBuiltinModule?.(name);
}

export function runGit(args, { cwd, env } = {}) {
	return new Promise((resolve) => {
		node("node:child_process").execFile("git", args, { cwd, env: env ? { ...process.env, ...env } : process.env, maxBuffer: 64 << 20, windowsHide: true }, (error, stdout) => resolve({ code: error ? (error.code ?? 1) : 0, stdout: String(stdout ?? "") }));
	});
}

// o arquivo volta byte a byte: sem converter fim de linha (core.autocrlf=true no Windows trocava LF por CRLF)
const RAW = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false"];

// índice próprio, guardado entre execuções (a segunda foto só relê o que mudou); nunca o índice do usuário
// e objetos próprios (o repositório entra só como leitura, por alternates): a foto não suja o .git do projeto
export async function undoStore(cwd, run = runGit) {
	const top = (await run(["rev-parse", "--show-toplevel"], { cwd })).stdout.trim();
	if (!top) return undefined;
	const path = node("node:path");
	const base = path.join(node("node:os").tmpdir(), `pink-undo-${node("node:crypto").createHash("sha1").update(top.toLowerCase()).digest("hex").slice(0, 12)}`);
	const objects = path.resolve(top, (await run(["rev-parse", "--git-path", "objects"], { cwd: top })).stdout.trim() || ".git/objects");
	return { top, base, store: { GIT_OBJECT_DIRECTORY: `${base}.objects`, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects } };
}

export async function gitSnapshot(cwd, run = runGit) {
	const where = await undoStore(cwd, run);
	if (!where) return undefined;  // fora de um repositório Git não há como desfazer arquivos (no OpenCode também é assim)
	const { top, store, base } = where;
	node("node:fs").mkdirSync(store.GIT_OBJECT_DIRECTORY, { recursive: true });
	const env = { ...store, GIT_INDEX_FILE: `${base}.idx` };
	if ((await run([...RAW, "add", "-A", "--", "."], { cwd: top, env })).code !== 0) return undefined;
	const tree = (await run(["write-tree"], { cwd: top, env })).stdout.trim();
	return tree ? { top, tree, store } : undefined;
}

export async function gitRestore(snapshot, run = runGit) {
	const now = await gitSnapshot(snapshot.top, run);
	if (!now) return undefined;
	const changes = parseNameStatus((await run(["diff-tree", "-r", "--no-renames", "--name-status", "-z", snapshot.tree, now.tree], { cwd: snapshot.top, env: now.store })).stdout);
	const path = node("node:path");
	const fs = node("node:fs");
	const inside = (file) => {
		const full = path.resolve(snapshot.top, file);
		return full.toLowerCase().startsWith(path.resolve(snapshot.top).toLowerCase() + path.sep) ? full : undefined;
	};
	const back = changes.filter((change) => change.status !== "A").map((change) => change.path);
	const created = changes.filter((change) => change.status === "A").map((change) => change.path);
	if (back.length) {
		const env = { ...now.store, GIT_INDEX_FILE: path.join(node("node:os").tmpdir(), `pink-undo-restore-${process.pid}.idx`) };
		await run(["read-tree", snapshot.tree], { cwd: snapshot.top, env });
		for (let i = 0; i < back.length; i += 100) await run([...RAW, "checkout-index", "-f", "--", ...back.slice(i, i + 100)], { cwd: snapshot.top, env });
	}
	for (const file of created) {
		const full = inside(file);
		if (full) fs.rmSync(full, { force: true });  // só o que nasceu depois do ponto restaurado, e só dentro do repositório
	}
	return { now, changed: back.length + created.length };
}

// ponto salvo na sessão por uma execução anterior; só vale se a árvore ainda existe nos objetos do Pink (a pasta temporária
// pode ter sido limpa: aí o /undo volta só a conversa, como antes)
export const UNDO_ENTRY = "pink-undo-point";
// A sessão é dado de fora (pode ser de outra máquina ou forjada): dela só vale o tree (hash), e só se o repositório salvo
// é o da pasta atual; repositório, objetos e env vêm daqui (Argus S1)
export async function savedSnapshot(entries, entryId, cwd, run = runGit) {
	const saved = [...(entries ?? [])].reverse().find((e) => e?.type === "custom" && e.customType === UNDO_ENTRY && e.data?.entryId === entryId)?.data;
	if (typeof saved?.tree !== "string" || !/^[0-9a-f]{40,64}$/.test(saved.tree) || typeof saved.top !== "string") return undefined;
	const here = await undoStore(cwd, run);
	if (!here || here.top.toLowerCase() !== saved.top.toLowerCase()) return undefined;
	const ok = (await run(["cat-file", "-e", `${saved.tree}^{tree}`], { cwd: here.top, env: here.store })).code === 0;
	return ok ? { top: here.top, tree: saved.tree, store: here.store } : undefined;
}

// -- moldura de tela cheia (owner 2026-10-29, card 86e3x0ckk): topo, SESSÕES à esquerda, conversa no centro, CONTEXTO/PLANO/
// ALTERAÇÕES/SESSÃO à direita e rodapé. Adaptativa como os painéis do OBS: a largura decide quantas colunas cabem. Só mostra
// dado real; o que o Pink não sabe (custo zero, contexto ainda não medido) some. O patch frame-layout do build monta o layout
// raiz com quatro espaços (top, left, right, bottom) que chamam globalThis.__pinkFrame; sem a extensão, eles ficam invisíveis.
export const LEFT_WIDTH = 32; // com a borda (pink.3: +2 para o horário de cada sessão)
export const RIGHT_WIDTH = 36; // com a borda
const ABOVE_BOX = "pink-acima-da-caixa";

// etapas do trabalho acima da caixa (owner 2026-11-28): a atual anima com ícone e cor próprios, as que passaram ficam com ✓;
// vêm dos eventos reais (ferramenta chamada, texto da resposta), nunca de um texto inventado
// cores do Renoir (2026-11-28): leitura numa rampa fria derivada do rosa, só o build no rosa da marca, pêssego nas validações;
// amarelo fica para "esperando você"; todas ≥ 7:1 no fundo escuro do Pink
// recuo de cores (owner 2026-11-28): terminal sem truecolor recebe a cor mais próxima das 256 ou das 16
export function colorDepth(env = process.env, platform = process.platform) {
	if (["truecolor", "256", "16"].includes(env.PINK_COLORS)) return env.PINK_COLORS;
	if (/truecolor|24bit/i.test(env.COLORTERM ?? "") || env.WT_SESSION) return "truecolor";
	if (/256/.test(env.TERM ?? "")) return "256";
	return platform === "win32" ? "truecolor" : "16"; // o console do Windows 10+ desenha 24 bits
}
const CUBE = [0, 95, 135, 175, 215, 255];
const ANSI16 = [[30, 0, 0, 0], [31, 205, 49, 49], [32, 13, 188, 121], [33, 229, 229, 16], [34, 36, 114, 200], [35, 188, 63, 188], [36, 17, 168, 205], [37, 229, 229, 229], [90, 102, 102, 102], [91, 241, 76, 76], [92, 35, 209, 139], [93, 245, 245, 67], [94, 59, 142, 234], [95, 214, 112, 214], [96, 41, 184, 219], [97, 255, 255, 255]];
const distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const nearest = (list, rgbValue, pick) => list.reduce((best, item) => (distance(pick(item), rgbValue) < distance(pick(best), rgbValue) ? item : best));
export function sgr(rgbValue, depth = colorDepth()) {
	if (depth === "truecolor") return `38;2;${rgbValue.join(";")}`;
	if (depth === "256") {
		const [r, g, b] = rgbValue.map((v) => CUBE.indexOf(nearest(CUBE, [v, 0, 0], (c) => [c, 0, 0])));
		return `38;5;${16 + 36 * r + 6 * g + b}`;
	}
	return String(nearest(ANSI16, rgbValue, (item) => item.slice(1))[0]);
}
// tema claro: escurece a cor até 4,5:1 sobre branco (as cores da marca foram escolhidas para fundo escuro)
let lightTheme = false;
export const setAppearance = (theme) => { if (theme?.appearance) lightTheme = theme.appearance === "light"; };
const luminance = (rgbValue) => rgbValue.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export function readable(rgbValue, light = lightTheme) {
	let out = rgbValue;
	while (light && 1.05 / (luminance(out) + 0.05) < 4.5) out = out.map((v) => Math.floor(v * 0.9));
	return out;
}
const paint = (r, g, b, text) => (process.env.NO_COLOR ? text : `\x1b[${sgr(readable([r, g, b]))}m${text}\x1b[39m`);
const rgb = (r, g, b) => Object.assign((text) => paint(r, g, b, text), { rgb: [r, g, b] });
export const PINK_RGB = [255, 110, 180];
// cor de cada agente próprio (pink-equipe); readable() escurece no tema claro
// paleta do Renoir (2026-11-29): sem verde, vermelho e âmbar puros, que na lateral já são estado; [escuro, claro]
export const AGENT_COLORS = { rosa: [[255, 110, 180], [194, 58, 126]], lavanda: [[180, 160, 255], [109, 79, 216]], ceu: [[124, 196, 255], [31, 111, 181]], agua: [[95, 212, 192], [15, 127, 112]], pessego: [[255, 170, 140], [181, 83, 47]], areia: [[227, 192, 122], [138, 106, 28]] };
export const agentDot = (color, mark = "●") => {
	const pair = AGENT_COLORS[color] ?? AGENT_COLORS.rosa;
	return process.env.NO_COLOR ? mark : `\x1b[${sgr(pair[lightTheme ? 1 : 0])}m${mark}\x1b[39m`;
};
const GREEN = rgb(74, 222, 128);
export const STAGES = {
	interpret: { frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], color: rgb(216, 180, 255), label: t("Interpretando solicitação", "Interpretando la solicitud", "Reading the request") },
	map: { frames: ["◇", "◈", "◆", "◈"], color: rgb(190, 150, 255), label: t("Mapeando o projeto", "Mapeando el proyecto", "Mapping the project") },
	investigate: { frames: ["○", "◎", "◉", "◎"], color: rgb(160, 160, 255), label: t("Investigando", "Investigando", "Investigating") },
	build: { frames: ["⠿", "⠾", "⠽", "⠻", "⠟", "⠯", "⠷"], color: rgb(...PINK_RGB), label: t("Elaborando a implementação", "Elaborando la implementación", "Writing the change") },
	validate: { frames: ["◐", "◓", "◑", "◒"], color: rgb(255, 170, 140), label: t("Executando validações", "Ejecutando validaciones", "Running checks") },
	command: { frames: ["◐", "◓", "◑", "◒"], color: rgb(255, 170, 140), label: t("Executando comando", "Ejecutando comando", "Running a command") },
	answer: { frames: ["✓"], color: GREEN, label: t("Escrevendo a resposta", "Escribiendo la respuesta", "Writing the answer") },
};
// todo efeito anda a no máximo 12 quadros/s: o tempo vira passos de 83 ms (o redesenho vem do spinner do motor)
const FRAME_MS = 83;
const still = () => !!process.env.PINK_REDUCED_MOTION;  // NO_COLOR tira só a cor (o padrão no-color.org), não o movimento
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

// barra que respira (Renoir): enquanto o agente trabalha, a ▌ vai do rosa da marca ao rosa escuro em ciclos de 1,6 s
export function breathe(now = Date.now(), period = 1600, base = PINK_RGB) {
	const step = Math.floor(now / FRAME_MS) * FRAME_MS;
	const dark = base === PINK_RGB ? [194, 69, 127] : base.map((v) => Math.round(v * 0.76));
	return mix(base, dark, (1 - Math.cos((2 * Math.PI * (step % period)) / period)) / 2);
}

// accent do tema só quando é truecolor: índice ANSI ou tema sem a cor devolve undefined (quem chama fica estático no accent)
const accentRgb = (theme) => {
	try {
		return String(theme?.getFgAnsi?.("accent") ?? "").match(/38;2;(\d{1,3});(\d{1,3});(\d{1,3})/)?.slice(1).map(Number);
	} catch {
		return undefined;
	}
};

// a cor da barra da caixa diz o modo de permissão (owner 2026-11-29); "aceita edições" é o padrão e segue o accent do tema
// Renoir: plano em lavanda (a família das etapas de leitura) e "permite tudo" em magenta, porque vermelho é erro
export const MODE_RGB = { ask: [255, 179, 0], plan: [180, 160, 255], all: [236, 72, 153] };

// conexão com o provedor (Connection Pulse): o status da última resposta ou o erro da última mensagem
export function classifyLink({ status, error } = {}) {
	if (error !== undefined) {
		const text = String(error);
		if (/429|quota|cota|rate.?limit|usage.?limit|limit.?exceeded|limit reached|hit your|out of (extra )?usage|resets? (at|in|on)|insufficient|exhaust|too many/i.test(text)) return "limit";
		if (/401|403|unauthori[sz]ed|forbidden|api.?key|not.?logged|sign.?in|login/i.test(text)) return "auth";
		if (/econn|enotfound|etimedout|fetch failed|network|socket|timed? ?out|offline/i.test(text)) return "net";
		return "fail";
	}
	if (status >= 200 && status < 300) return "ok";
	return status === 429 ? "limit" : status === 401 || status === 403 ? "auth" : "fail";
}
export const LINKS = {
	ok: { tone: "success", text: "" },
	limit: { tone: "warning", text: t("sem cota", "sin cuota", "out of quota"), long: t("Cota ou limite esgotado", "Cuota o límite agotado", "Quota or limit reached"), tip: t("Troque de modelo com /model ou espere a cota voltar.", "Cambia de modelo con /model o espera a que vuelva la cuota.", "Switch model with /model or wait for the quota to return.") },
	auth: { tone: "error", text: t("sem acesso", "sin acceso", "no access"), long: t("Sem acesso ao provedor", "Sin acceso al proveedor", "No access to the provider"), tip: t("Refaça o /login desse provedor.", "Rehaz el /login de ese proveedor.", "Redo /login for that provider.") },
	net: { tone: "warning", text: t("sem rede", "sin red", "offline"), long: t("Sem conexão com o provedor", "Sin conexión con el proveedor", "Cannot reach the provider"), tip: t("Confira a internet e envie de novo.", "Revisa internet y envía de nuevo.", "Check the network and send again.") },
	fail: { tone: "error", text: t("recusado", "rechazado", "rejected"), long: t("O provedor recusou o pedido", "El proveedor rechazó el pedido", "The provider rejected the request"), tip: t("Envie de novo ou troque de modelo com /model.", "Envía de nuevo o cambia de modelo con /model.", "Send again or switch model with /model.") },
};
// o ponto antes do modelo só aparece com problema, com a causa curta (Renoir: ponto verde fixo é ruído)
export function linkLabel(theme, kind) {
	const link = LINKS[kind];
	return link?.text ? `${theme.fg(link.tone, `● ${link.text}`)}${theme.fg("muted", " · ")}` : "";
}

// aviso curto dentro do Pink (toast): uma linha acima da caixa que some sozinha
let toastTimer;
export function toast(ui, text, tone = "warning", ms = 7000) {
	if (!ui?.setWidget) return;
	clearTimeout(toastTimer);
	// o tema não tem "info" (nem outras cores fora da lista): cor desconhecida derrubava a sessão ao compactar, a cada reabertura
	const color = { info: "accent" }[tone] ?? tone;
	const paint = (theme, name, value) => {
		try {
			return theme.fg(name, value);
		} catch {
			return theme.fg("accent", value);
		}
	};
	ui.setWidget("pink-toast", (_screen, theme) => ({ render: (width) => [fit(` ${paint(theme, color, "●")} ${theme.fg("text", text)}`, width)], invalidate() {} }), { placement: "aboveEditor" });
	toastTimer = setTimeout(() => {
		try {
			ui.setWidget("pink-toast", undefined);
		} catch {
			/* tela já fechada */
		}
	}, ms);
	toastTimer.unref?.();
}
// o Pink e o /agente contam o resultado de cada resposta por aqui: o ponto e o aviso são os mesmos nos dois
export function reportLink(ui, input) {
	const kind = classifyLink(input);
	globalThis.__pinkLink = kind;
	if (kind !== "ok" && input.error !== undefined) toast(ui, `${LINKS[kind].long}. ${LINKS[kind].tip}`, LINKS[kind].tone);
	return kind;
}
globalThis.__pinkReportLink = reportLink;
globalThis.__pinkToast = toast;

// brilho (shimmer): uma faixa de 3 letras, a cor da etapa com 35% de branco, percorre o rótulo da etapa atual
export function shimmer(text, color, now = Date.now()) {
	const chars = [...text];
	const at = (Math.floor(now / FRAME_MS) % (chars.length + 6)) - 3;
	const light = mix(color, [255, 255, 255], 0.35);
	return chars.map((char, i) => (Math.abs(i - at) <= 1 ? paint(...light, char) : paint(...color, char))).join("");
}
const TEST_COMMAND = /\b(test|tests|pytest|jest|vitest|mocha|playwright|maestro|go test|cargo test|npm (run )?test|ruff|eslint|tsc|lint|check|verify)\b/i;
const base = (value) => String(value ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

export function stageOf(toolName, input = {}) {
	const tool = String(toolName ?? "").toLowerCase();
	const file = base(input.path ?? input.file_path ?? input.filePath);
	if (["grep", "find", "ls", "glob", "tool_search"].includes(tool)) return { key: "map", detail: String(input.pattern ?? input.path ?? "").slice(0, 40) };
	if (["read", "web_fetch", "web_search"].includes(tool)) return { key: "investigate", detail: tool === "read" ? file : String(input.query ?? input.url ?? input.pattern ?? "").slice(0, 40) };
	if (["edit", "write", "multiedit", "apply_patch", "delete", "move"].includes(tool)) return { key: "build", detail: file };
	if (["bash", "powershell", "shell"].includes(tool)) {
		const command = String(input.command ?? "").replace(/\s+/g, " ").trim();
		return { key: TEST_COMMAND.test(command) ? "validate" : "command", detail: command.slice(0, 40) };
	}
	return { key: "investigate", detail: tool };
}

// comando que terminou com código diferente de 0 é falha, mesmo quando a ferramenta não marca erro (o OpenCode e o ACP
// devolvem "Exit code: 1" no texto; owner 2026-11-29)
export const exitFailed = (text) => /(?:^|\n)\s*(?:exit code|exit status|código de saída)\s*[:=]?\s*-?[1-9]\d*\s*$/im.test(String(text ?? "").slice(-2000));

// a mesma etapa seguida não repete a linha: troca o detalhe; só as 6 últimas ficam na tela
export function pushStage(trail, stage) {
	const last = trail.at(-1);
	if (last?.key === stage.key) return [...trail.slice(0, -1), { ...last, detail: stage.detail || last.detail, count: (last.count ?? 1) + 1 }];
	return [...trail, { ...stage, count: 1 }].slice(-6);
}

// /agente (owner 2026-11-28: os mesmos efeitos do modelo logado): o rastro sai das ferramentas que o agente externo chamou
export function trailOf(result) {
	let trail = [{ key: "interpret", count: 1 }];
	for (const message of result?.messages ?? []) {
		for (const part of message.content ?? []) {
			if (part.type !== "toolCall") continue;
			trail = pushStage(trail, stageOf(part.name, part.arguments ?? {}));
			if (part.failed || exitFailed(part.output)) trail[trail.length - 1] = { ...trail.at(-1), failed: true };
		}
	}
	if (result?.partial?.kind === "text") trail = pushStage(trail, { key: "answer" });
	return trail;
}

// fechamento comum aos dois: o rastro fica, os ✓ acendem em sequência e "Pronto" fica verde 2 s, depois cinza até o próximo
// pedido; sem spinner ninguém redesenha, então só estes poucos temporizadores pedem a tela (nenhum em loop)
let doneTimers = [];
export function clearDone(ui) {
	for (const timer of doneTimers) clearTimeout(timer);
	doneTimers = [];
	ui?.setWidget?.(ABOVE_BOX, undefined);
}
export function showDone(ui, trail, summary = "") {
	clearDone(ui);
	if (!trail?.length) return;
	const done = { at: Date.now(), summary };
	const calls = trail.reduce((sum, stage) => sum + (["interpret", "answer"].includes(stage.key) ? 0 : stage.count ?? 1), 0);
	if (calls) done.summary = `${calls} ${t("operações", "operaciones", "operations")}${summary ? ` · ${summary}` : ""}`;
	ui?.setWidget?.(ABOVE_BOX, (_tui, theme) => ({ render: (width) => [...stageLines(theme, trail, { width, done }), ""], invalidate() {} }), { placement: "aboveEditor" });
	const redraw = () => { try { globalThis.__pinkMicTarget?.redraw?.(); } catch {} };  // o editor publica o redesenho da tela
	doneTimers = [...Array.from({ length: 8 }, (_, i) => setTimeout(redraw, 40 * (i + 1))), setTimeout(redraw, DONE_GREEN_MS + 20)];
	for (const timer of doneTimers) timer.unref?.();
}

// done: { at, summary } — fechamento (Renoir): os ✓ acendem em sequência (40 ms cada, até 300 ms) e "✓ Pronto · tempo ·
// tokens" fica verde 2 s; depois só a linha de resumo, em cinza, até o próximo pedido
export const DONE_GREEN_MS = 2000;
// status: "15s · ↓ 739 tokens" vai na etapa atual, que é a única linha animada (owner 2026-11-29: o "Trabalhando" embaixo
// repetia o spinner); a etapa mostra só o nome, porque a linha da ferramenta logo abaixo já diz o comando ou o arquivo
export function stageLines(theme, trail, { now = Date.now(), still: stopped = still(), width = 80, done = undefined, status = "" } = {}) {
	setAppearance(theme);
	const ready = done ? `${t("Pronto", "Listo", "Done")}${done.summary ? ` · ${done.summary}` : ""}` : "";
	// 1 espaço de recuo, como as linhas de ferramenta (→, + Pensou) logo abaixo (owner 2026-11-29)
	if (done && now - done.at >= DONE_GREEN_MS) return [fit(` ${theme.fg("muted", `✓ ${ready}`)}`, width)];
	const lit = done ? (stopped ? trail.length : Math.floor((now - done.at) / Math.min(40, 300 / Math.max(1, trail.length)))) : trail.length - 1;
	const mark = (stage) => (stage.failed ? rgb(248, 113, 113)("✗") : GREEN("✓"));
	const lines = trail.map((stage, index) => {
		const spec = STAGES[stage.key] ?? STAGES.investigate;
		if (done) return fit(` ${index < lit ? mark(stage) : theme.fg("dim", "·")} ${theme.fg("muted", spec.label)}`, width);
		if (index < lit) return fit(` ${mark(stage)} ${theme.fg("muted", spec.label)}`, width);
		const icon = spec.frames[stopped ? 0 : Math.floor(now / FRAME_MS) % spec.frames.length];
		// "build" segue o accent do tema; sem RGB, fica estático no accent
		const accent = spec === STAGES.build ? accentRgb(theme) : undefined;
		const color = spec !== STAGES.build ? spec.color : accent ? rgb(...accent) : (text) => theme.fg("accent", text);
		const label = stopped || !color.rgb ? color(`${spec.label}...`) : `${shimmer(spec.label, color.rgb, now)}${color("...")}`;
		return fit(` ${color(icon)} ${label}${status ? theme.fg("dim", ` (${status})`) : ""}`, width);
	});
	return done ? [...lines, fit(` ${GREEN(`✓ ${ready}`)}`, width)] : lines;
}
const BELOW_BOX = "pink-subagentes-embaixo";
export const THREE_COLUMNS = 150; // >= 150: coluna de sessões à esquerda (só sem a faixa de abas do mux), conversa e contexto
export const TWO_COLUMNS = 115; // 115-149: conversa e contexto; < 115: só a conversa
export const PLACEHOLDER = t("Peça a próxima etapa...", "Pide el siguiente paso...", "Ask for the next step...");
// enquanto o agente trabalha, como o "esc interrupt" do OpenCode (owner 2026-11-25)
// mensagem na fila (owner 2026-11-29, como o Claude Code): logo abaixo dela, como mandar já. No modelo logado o Enter já
// entra no próximo passo do agente; o texto do motor vem por patch (rebrand.json, queued-*-module) e lê isto
globalThis.__pinkQueue = {
	followUp: t(" (no fim)", " (al final)", " (at the end)"),
	hint: (key) => t(`  └ Na fila · entra no próximo passo · ${key} edita`, `  └ En cola · entra en el próximo paso · ${key} edita`, `  └ Queued · goes in at the next step · ${key} edits`),
};
export const QUEUE_HINT = t("  └ Na fila · sai quando o agente terminar", "  └ En cola · sale cuando el agente termine", "  └ Queued · sent when the agent finishes");
export const WORK_HINTS = t("esc interromper · enter entra na fila · ctrl+enter envia já", "esc interrumpir · enter entra en cola · ctrl+enter envía ya", "esc interrupt · enter queues · ctrl+enter sends now");
export const BOX_HINTS = t("Enter enviar · shift+tab pensar · ctrl+t ver pensamento", "Enter enviar · shift+tab pensar · ctrl+t ver razonamiento", "Enter send · shift+tab think · ctrl+t show thinking");

export function frameColumns(width, { home = false, on = true, sessions = true } = {}) {
	if (home || !on) return { left: false, right: false };
	return { left: sessions && width >= THREE_COLUMNS, right: width >= TWO_COLUMNS };
}

export function barRows(rows) {
	return rows < 20 ? 1 : 2; // terminal baixo: topo e rodapé sem a linha separadora
}

const bold = (theme, text) => (theme.bold ? theme.bold(text) : text);

export function kTokens(value) {
	const n = Number(value) || 0;
	return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
}

export function meter({ theme, percent, cells }) {
	const full = Math.max(0, Math.min(cells, Math.round(((Number(percent) || 0) / 100) * cells)));
	return `${theme.fg("accent", "━".repeat(full))}${theme.fg("borderMuted", "━".repeat(cells - full))}`;
}

export function topBar({ theme, width, rows, data }) {
	const sep = theme.fg("dim", " │ ");
	let left = `${theme.fg("accent", "✱")} ${bold(theme, theme.fg("text", "pink"))}${width >= 100 && data.version ? theme.fg("dim", ` ${data.version}`) : ""}`;
	left += `${sep}${theme.fg("text", data.folder || "")}`;
	if (data.branch && width >= 80) left += `${sep}${theme.bg ? theme.bg("selectedBg", theme.fg("accent", ` ⎇ ${data.branch} `)) : ` ⎇ ${data.branch} `}`;
	// o modo do agente (Build edita, Plano só lê); o Thoth é outro produto e não entra no topo
	let right = theme.fg("accent", (AGENTS[data.agent]?.label ?? "Build").toUpperCase());
	const ctx = data.context;
	if (ctx?.tokens != null && ctx.window) {
		// o que havia de bom nos dois (owner 2026-11-29): o medidor do topo e, da antiga seção CONTEXTO, "tokens" em destaque e "de"
		// aparece sempre que cabe na linha (owner 2026-12-08: com o Pink na metade da tela sumia havendo espaço); sem espaço, o medidor encolhe
		const info = `${theme.fg("accent", `${kTokens(ctx.tokens)} tokens`)}${theme.fg("muted", ` · ${Math.round(ctx.percent ?? 0)}% ${t("de", "de", "of")} ${kTokens(ctx.window)}`)}`;
		for (const cells of [14, 6, 0]) {
			const piece = `${sep}${cells ? `${meter({ theme, percent: ctx.percent, cells })} ` : ""}${info}`;
			if (visible(` ${left}`) + visible(`${right}${piece} `) + 2 <= width) {
				right += piece;
				break;
			}
		}
	}
	const line = footerLine({ theme, width, left: ` ${left}`, right: `${right} ` });
	return barRows(rows) > 1 ? [line, theme.fg("borderMuted", "─".repeat(width))] : [line];
}

export const SHORTCUTS = [["ctrl+p", t("comandos", "comandos", "commands")], ["ctrl+c", t("limpar", "limpiar", "clear")], ["/hotkeys", t("ajuda", "ayuda", "help")]]; // os atalhos reais do Pink

// com o /agente ligado, a barra mostra o agente e o modelo dele, não o modelo do Pink
const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
// texto colado que é só o caminho (com ou sem aspas) de uma imagem que existe; senão undefined
export function pastedImagePath(text: string) {
	const file = String(text).trim().replace(/^(["'])(.*)\1$/, "$2");
	if (!/^[A-Za-z]:[\\/][^\n"<>|?*]*\.(?:png|jpe?g|gif|webp)$/i.test(file)) return undefined;
	try {
		const stat = fs.statSync(file);
		return stat.isFile() && stat.size <= 20 * 1024 * 1024 ? file : undefined;
	} catch {
		return undefined;
	}
}
// caminhos de imagem existentes no texto (com ou sem aspas) viram [Image #n] + anexo; undefined quando não há nenhum
export function imagesFromPaths(text: string, already = 0) {
	const images: { type: "image"; data: string; mimeType: string }[] = [];
	const out = text.replace(/(["'])([A-Za-z]:[\\/][^"'\n]*?\.(?:png|jpe?g|gif|webp))\1|(?<![\w"'])([A-Za-z]:[\\/][^\n"'<>|?*]*?\.(?:png|jpe?g|gif|webp))(?![\w.])/gi, (whole, _quote, quoted, bare) => {
		const file = String(quoted ?? bare);
		try {
			const stat = fs.statSync(file);
			if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return whole;
			images.push({ type: "image", data: fs.readFileSync(file).toString("base64"), mimeType: IMAGE_MIME[path.extname(file).slice(1).toLowerCase()] });
			return `[Image #${already + images.length}]`;
		} catch {
			return whole;
		}
	});
	return images.length ? { text: out, images } : undefined;
}

export function externalModel(external = Reflect.get(globalThis, "__pinkExternalAgent")) {
	return external?.name ? [external.name, externalModelName(external.model)].filter(Boolean).join(" · ") : undefined;
}

export function bottomBar({ theme, width, rows, data }) {
	const sep = theme.fg("dim", " │ ");
	// modo e modelo à esquerda, como o BUILD MODE · ● modelo do mockup do guia (owner 2026-11-28)
	const mode = width >= 90 ? `${theme.fg("accent", `${(AGENTS[data.agent]?.label ?? "Build").toUpperCase()}`)}${data.model ? ` ${theme.fg("dim", "·")} ${theme.fg("success", "●")} ${theme.fg("muted", shortModel(data.model))}` : ""}${sep}` : "";
	const left = ` ${mode}${theme.fg("muted", data.folder || "")}${data.branch && width >= 80 ? `${sep}${theme.fg("accent", `⎇ ${data.branch}`)}` : ""}`;
	let keys = SHORTCUTS;
	const render = (list) => `${list.map(([key, what]) => `${theme.fg("muted", key)} ${theme.fg("dim", what)}`).join(sep)} `;
	while (keys.length > 1 && visible(left) + visible(render(keys)) + 2 > width) keys = keys.slice(0, -1);
	const line = footerLine({ theme, width, left, right: render(keys) });
	return barRows(rows) > 1 ? [theme.fg("borderMuted", "─".repeat(width)), line] : [line];
}

const rule = (theme, width) => theme.fg("borderMuted", "─".repeat(Math.max(0, width)));
const heading = (theme, text, extra = "") => `${bold(theme, theme.fg("text", text))}${extra}`;

export function leftColumn({ theme, width, height, data }) {
	// SESSÕES no alto (a atual destacada), "+ Nova sessão" e, embaixo, FERRAMENTAS com quantas estão ativas
	const inner = Math.max(4, width - 1);
	const cell = (text = "") => pad(fit(text, inner), inner);
	const foot = height >= 8 ? [rule(theme, inner - 1), cell(` ${heading(theme, t("FERRAMENTAS", "HERRAMIENTAS", "TOOLS"))}  ${theme.fg("success", "●")} ${theme.fg("muted", `${data.tools ?? 0} ${t("ativas", "activas", "active")}`)}`)] : [];
	const top = [cell(` ${heading(theme, t("SESSÕES", "SESIONES", "SESSIONS"))}`), cell()];
	const room = Math.max(0, height - top.length - foot.length - 1);
	const sessions = (data.sessions ?? []).slice(0, room);
	// o horário à direita separa as sessões de mesmo nome ("oi" às 14:32 e "oi" ontem); a atual leva o ● no fim
	const name = (title, room) => fit(String(title || t("(sem título)", "(sin título)", "(untitled)")).replace(/\s+/g, " ").trim(), room);
	const highlight = (value) => (theme.bg ? theme.bg("selectedBg", value) : value);
	const entry = (item) => {
		const when = item.when ? `${theme.fg("dim", item.when)}${item.current ? theme.fg("accent", " ●") : "  "} ` : item.current ? `${theme.fg("accent", "●")} ` : "";
		const room = inner - 3 - visible(when) - 1;
		const title = item.current ? bold(theme, theme.fg("accent", name(item.title, room))) : theme.fg("text", name(item.title, room));
		return footerLine({ theme, width: inner, left: ` ${item.current ? theme.fg("accent", "▌") : " "} ${title}`, right: when });
	};
	const list = sessions.map((item) => (item.current ? highlight(entry(item)) : entry(item)));
	const body = [...top, ...list, cell(`   ${theme.fg("muted", t("+ Nova sessão", "+ Nueva sesión", "+ New session"))} ${theme.fg("dim", "/new")}`)].slice(0, Math.max(0, height - foot.length));
	const lines = [...body, ...Array(Math.max(0, height - body.length - foot.length)).fill(cell()), ...foot];
	return lines.map((line) => `${pad(line, inner)}${theme.fg("borderMuted", "│")}`);
}

export function rightColumn({ theme, width, height, data }) {
	// CONTEXTO, PLANO (o todowrite), ALTERAÇÕES (edit/write desta sessão) e SESSÃO (tokens; custo só quando há)
	const inner = Math.max(6, width - 3);
	// sem CONTEXTO aqui (owner 2026-11-29): a barra de cima já mostra o mesmo medidor; cada seção abaixo abre com "" e a régua
	const out = [];
	if (data.thoth) out.push("", rule(theme, inner), heading(theme, "THOTH"), ...thothLines({ theme, thoth: data.thoth, width: inner }));
	if (data.plan) out.push("", rule(theme, inner), heading(theme, t("COTA", "CUOTA", "QUOTA")), ...planLines({ theme, plan: data.plan, width: inner }));
	if (data.own) {
		// MEUS AGENTES (pink-equipe), acima do MCP (Renoir): recolhidos por padrão; o clique abre a lista, um agente ou a janela de criar
		out.push("", rule(theme, inner));
		if (data.hits) data.hits.own = out.length;
		const first = out.length + 1;
		// quem está trabalhando agora (subagente rodando, sem marca de fim) gira na lista, como em SUBAGENTES
		const busy = new Set((data.agents ?? []).filter((item) => !item.mark || item.mark === "●").map((item) => String(item.agent ?? "").toLowerCase()));
		const lines = ownAgentLines({ theme, agents: data.own, open: data.ownOpen, width: inner, busy, now: data.now });
		if (data.hits && data.ownOpen) {
			data.own.forEach((item, index) => { data.hits[`own:${index}`] = first + index; });
			data.hits.ownAdd = out.length + lines.length - 1;
		}
		out.push(...lines);
	}
	if (data.mcp) {
		out.push("", rule(theme, inner));
		if (data.hits) data.hits.mcp = out.length; // a linha do título: o clique abre e fecha a lista
		out.push(...mcpLines({ theme, mcp: data.mcp, open: data.mcpOpen, width: inner }));
	}
	const todos = data.todos ?? [];
	out.push("", rule(theme, inner), heading(theme, t("PLANO", "PLAN", "PLAN"), todos.length ? theme.fg("muted", `  ${todos.filter((item) => item.status === "completed").length}/${todos.length}`) : ""));
	if (todos.length) out.push(...todoLines({ theme, todos, width: inner }).slice(1).map((line) => line.replace(/^ {2}/, "")));
	else out.push(theme.fg("dim", t("sem plano nesta sessão", "sin plan en esta sesión", "no plan in this session")));
	const all = data.changes ?? [];
	out.push("", rule(theme, inner), heading(theme, t("ALTERAÇÕES", "CAMBIOS", "CHANGES"), all.length ? theme.fg("muted", `  ${all.length}`) : ""));
	// só os mais recentes: 31 arquivos empurravam a SESSÃO para fora da tela
	const changes = all.slice(-MAX_CHANGES);
	if (changes.length) {
		if (all.length > changes.length) out.push(theme.fg("dim", `+${all.length - changes.length} ${t("anteriores", "anteriores", "earlier")}`));
		for (const item of changes) {
			const status = item.status === "novo" ? `${theme.fg("accent", "●")} ${theme.fg("muted", t("novo", "nuevo", "new"))}` : `${theme.fg("success", "●")} ${theme.fg("muted", t("editado", "editado", "edited"))}`;
			const room = inner - visible(status) - 1;
			const path = item.path.length > room ? `…${item.path.slice(-(room - 1))}` : item.path;
			out.push(footerLine({ theme, width: inner, left: theme.fg("text", path), right: status }));
		}
	} else {
		out.push(theme.fg("dim", t("nenhum arquivo alterado", "ningún archivo cambiado", "no files changed")));
	}
	out.push("", rule(theme, inner), heading(theme, t("SESSÃO", "SESIÓN", "SESSION"), data.agent ? theme.fg("muted", `  ${data.agent}`) : ""));
	out.push(`${theme.fg("text", formatTokens(data.input))} ${theme.fg("muted", t("entrada", "entrada", "in"))}${theme.fg("dim", " │ ")}${theme.fg("text", formatTokens(data.output))} ${theme.fg("muted", t("saída", "salida", "out"))}`);
	if (data.models?.length) out.push(theme.fg("muted", `${t("modelo", "modelo", "model")} ${data.models.map(shortModel).join(", ")}`));
	if (data.cost > 0) out.push(theme.fg("muted", `$${data.cost.toFixed(2)} ${t("gasto", "gastado", "spent")}`));
	if (data.unreported) out.push(theme.fg("dim", t("o agente não informa o uso", "el agente no informa el uso", "the agent reports no usage")));
	if (data.project) out.push(theme.fg("muted", `${t("projeto", "proyecto", "project")} ${data.project}`));
	// SUBAGENTES por último, abaixo da SESSÃO (owner 2026-11-25): a lista cresce no espaço livre do fim da coluna
	const agents = data.agents ?? [];
	const tail = agents.length ? ["", rule(theme, inner), heading(theme, t("SUBAGENTES", "SUBAGENTES", "SUBAGENTS"), theme.fg("muted", `  ${agents.length}`)), ...agents.map((item) => agentLine(theme, item, inner, data.now))] : [];
	// coluna cheia corta o que vem antes, nunca os subagentes: com a lateral ligada eles não aparecem em outro lugar
	// a primeira seção não precisa de "" e régua no topo da coluna; os cliques sobem junto
	if (out[0] === "") {
		out.splice(0, 2);
		for (const key of Object.keys(data.hits ?? {})) data.hits[key] -= 2;
	}
	const room = Math.max(0, height - tail.length);
	for (const key of Object.keys(data.hits ?? {})) if (data.hits[key] >= room) delete data.hits[key]; // linha cortada não recebe clique
	// clique num subagente do Pink abre /acompanhar (os do /agente e do DAG não têm passos ao vivo aqui)
	const tailStart = Math.min(out.length, room);
	if (data.hits) agents.forEach((item, index) => { if (item.live && tailStart + 3 + index < height) data.hits[`sub:${index}`] = tailStart + 3 + index; });
	const lines = [...out.slice(0, room), ...tail].slice(0, height).map((line) => pad(fit(line, inner), inner));
	return [...lines, ...Array(Math.max(0, height - lines.length)).fill(" ".repeat(inner))].map((line) => `${theme.fg("borderMuted", "│")} ${line} `);
}

// uma linha de SUBAGENTES: "● persona tarefa ........ 12s" (coluna da direita e a lista acima da caixa)
// arco girando: só o subagente trabalhando o usa (owner 2026-11-29); não é braille para não repetir o giro da etapa (Renoir)
export const AGENT_FRAMES = ["◜", "◝", "◞", "◟"];
export const agentMark = (mark, now = Date.now()) => mark ?? (still() ? "●" : AGENT_FRAMES[Math.floor(now / 125) % AGENT_FRAMES.length]);
export function agentLine(theme, item, width, now = Date.now()) {
	const clock = theme.fg("dim", item.clock ?? elapsedLabel(now - item.started));
	const mark = agentMark(item.mark, now);
	const text = `${theme.fg(item.mark === "✗" ? "error" : item.mark === "✓" ? "success" : "accent", mark)} ${theme.fg("text", String(item.agent ?? "?"))} ${theme.fg("muted", String(item.task ?? "").replace(/\s+/g, " ").trim())}`;
	return footerLine({ theme, width, left: fit(text, Math.max(1, width - visible(clock) - 1)), right: clock });
}

// Subagentes enquanto o Pink trabalha (owner 2026-11-25): na tela cheia ficam na coluna da direita; sem ela (modo regular
// ou terminal estreito), embaixo da caixa de digitar, como no Claude Code. Os de segundo plano não entram: o
// pink-subagent-bg já os lista embaixo da caixa sem a coluna.
export function belowBox(theme, width, { agents = [], side = false, now = Date.now() } = {}) {
	if (side || !agents.length) return [];
	return [` ${theme.fg("muted", `${t("SUBAGENTES", "SUBAGENTES", "SUBAGENTS")}  ${agents.length}`)}`, ...agents.map((item) => ` ${agentLine(theme, item, Math.max(10, width - 2), now)}`)];
}

export const MAX_CHANGES = 5;

// subagentes rodando agora: os de segundo plano (pink-subagent-bg) e os que a conversa está esperando (ferramenta subagent)
export function trackSubagent(map, event) {
	if (event?.toolName !== "subagent" || !event.toolCallId) return;
	if (event.type === "tool_result" || event.content !== undefined) return void map.delete(event.toolCallId);
	const input = event.input ?? {};
	if (input.background) return; // esses o pink-subagent-bg acompanha até o resultado chegar
	const items = Array.isArray(input.tasks) ? input.tasks : Array.isArray(input.chain) ? input.chain : [{ agent: input.agent, task: input.task }];
	map.set(event.toolCallId, items.map((item, index) => ({ agent: item?.agent, task: item?.task, started: Date.now(), live: { id: event.toolCallId, index } })));
}
// passos ao vivo de cada subagente (tool_execution_update): a janela /acompanhar lê daqui (owner 2026-11-29)
export function trackLive(map, event) {
	if (event?.toolName !== "subagent" || !event.toolCallId) return;
	if (event.type === "tool_execution_update") map.set(event.toolCallId, event.partialResult?.details?.results ?? []);
	else if (event.type === "tool_result" || event.type === "tool_execution_end") map.delete(event.toolCallId);
}
// DAG do Thoth (thoth-client dag run) grava .thoth/dag/live.json enquanto roda: cada persona aparece em SUBAGENTES, como os
// subagentes do Pink (owner 2026-11-25). Some 15 s depois do fim, ou quando o processo do DAG morre sem terminar.
const DAG_STATE = { waiting: ["·", "esperando"], running: ["●", "rodando"], ok: ["✓", "pronto"], failed: ["✗", "falhou"], skipped: ["−", "pulou"] };
export function dagAgents(cwd, now = Date.now(), read = (file) => process.getBuiltinModule?.("node:fs")?.readFileSync(file, "utf8"), alive = (pid) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error?.code === "EPERM";
	}
}) {
	let live;
	try {
		live = JSON.parse(read(`${cwd}/.thoth/dag/live.json`));
	} catch {
		return [];
	}
	if (!live || !Array.isArray(live.nodes)) return [];
	if (live.finished ? now - live.finished * 1000 > 15000 : !alive(Number(live.pid))) return [];
	return live.nodes.map((node) => {
		const [mark, label] = DAG_STATE[node.state] ?? DAG_STATE.waiting;
		const running = node.state === "running" && node.started;
		return { agent: node.persona || node.id, task: t(label, label, node.state), mark, started: running ? node.started * 1000 : now, clock: running ? undefined : node.seconds ? `${node.seconds}s` : "" };
	});
}
let dagCache = { at: 0, cwd: "", items: [] };
function dagAgentsCached(cwd, now = Date.now()) {
	if (cwd && (now - dagCache.at > 1000 || dagCache.cwd !== cwd)) dagCache = { at: now, cwd, items: dagAgents(cwd, now) }; // um arquivo lido por segundo, não por quadro
	return cwd ? dagCache.items : [];
}
export function runningSubagents(waiting, background) {
	return [...[...(background?.values?.() ?? [])].map((job) => ({ agent: job.agent, task: job.task, started: job.started })), ...[...(waiting?.values?.() ?? [])].flat()];
}

export function changesFromBranch(entries, created = new Set()) {
	// arquivos que as ferramentas edit/write tocaram no ramo atual (o /undo volta o ramo, e a lista volta junto)
	const seen = new Map();
	for (const entry of entries ?? []) {
		const add = (path, isNew) => { if (typeof path === "string" && path && !seen.has(path)) seen.set(path, isNew || created.has(path) ? "novo" : "editado"); };
		// /agente: as ferramentas dele não são mensagens do Pink; a resposta guarda o que ele alterou
		if (entry?.type === "custom_message" && entry.customType === "pink-agente") for (const item of entry.details?.changes ?? []) add(item?.path, item?.status === "novo");
		const message = entry?.type === "message" ? entry.message : undefined;
		if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
		for (const part of message.content) if (part?.type === "toolCall" && (part.name === "edit" || part.name === "write")) add(part.arguments?.path);
	}
	return [...seen.entries()].map(([path, status]) => ({ path: path.replace(/\\/g, "/"), status }));
}

export function formatTokens(value) {
	const n = Number(value) || 0;
	if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
	if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
	return String(n);
}

export function sessionStats(entries) {
	const models = new Map();
	let cost = 0;
	let title = "";
	for (const entry of entries ?? []) {
		const message = entry?.type === "message" ? entry.message : undefined;
		if (!message) continue;
		if (!title && message.role === "user") {
			const content = Array.isArray(message.content) ? message.content.find((part) => part?.type === "text")?.text : message.content;
			title = String(content ?? "").replace(/\s+/g, " ").trim();
		}
		if (message.role !== "assistant" || !message.usage) continue;
		const key = message.model || "?";
		const item = models.get(key) ?? { input: 0, output: 0, cache: 0 };
		item.input += message.usage.input || 0;
		item.output += message.usage.output || 0;
		item.cache += (message.usage.cacheRead || 0) + (message.usage.cacheWrite || 0);
		models.set(key, item);
		cost += Number(message.usage.cost?.total) || 0;
	}
	return { title, cost, models: [...models.entries()].map(([model, usage]) => ({ model, ...usage })) };
}

export function thothProject(cwd, vault, readFile) {
	if (!vault || !cwd) return "";
	try {
		const mapping = JSON.parse(readFile(`${vault}/1_projetos/_project-mapping.json`));
		const here = String(cwd).replace(/\\/g, "/").toLowerCase();
		let best = "";
		let bestLength = 0;
		for (const project of mapping.projects ?? []) {
			for (const root of project.repository_roots ?? []) {
				const base = String(root).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
				if (base && (here === base || here.startsWith(`${base}/`)) && base.length > bestLength) {
					best = project.canonical_name || project.project_id || "";
					bestLength = base.length;
				}
			}
		}
		return best;
	} catch {
		return "";
	}
}

// -- THOTH na lateral (card 86e3px66t): o que vem do Thoth desta máquina, lido em segundo plano. Sem o Thoth o Pink segue:
// cada fonte que falha vira "—", todas falhando viram "Thoth indisponível". Nada de token na tela: o texto de fora passa por
// safeText (sem códigos de controle, sequências de 20+ letras/dígitos sem separador, que parecem segredo ou hash, ficam cortadas).
export const THOTH_POLL_MS = 30000;
export const THOTH_TIMEOUT_MS = 3000; // dashboard e gateway em 127.0.0.1; o CLI de aprovações tem 15 s (o Python demora ~3 s para subir)

export function safeText(value, max = 60) {
	const text = String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/[A-Za-z0-9_+=]{20,}/g, () => "•••").replace(/\s+/g, " ").trim();
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function thothSnapshot({ approvals, cards, calls }, now = Date.now()) {
	// cada fonte chega crua (ou undefined quando não respondeu); aqui vira só o que a lateral mostra
	const list = (value) => (Array.isArray(value) ? value : undefined);
	const waiting = list(approvals)?.filter((item) => item?.state === "WAITING" && !(Date.parse(item?.request?.expires_at) <= now));
	const running = list(cards?.cards)?.find((card) => card?.state === "RUNNING");
	const last = list(calls?.data)?.filter((call) => call?.provider).at(-1);
	const snapshot = {
		approvals: waiting && { count: waiting.length, top: waiting.length ? safeText(`${waiting.at(-1).request?.action ?? ""} ${waiting.at(-1).request?.resource ?? ""} · ${waiting.at(-1).request?.project_id ?? ""}`) : "" },
		card: cards?.cards === undefined ? undefined : running ? { id: safeText(running.task_id, 30), goal: safeText(running.mission?.goal) } : null,
		free: calls?.data === undefined ? undefined : last ? safeText(`${last.provider} · ${last.model ?? ""}`) : null,
	};
	return { ...snapshot, ok: Object.values(snapshot).some((value) => value !== undefined) };
}

export function thothLines({ theme, thoth, width }) {
	// sem o Thoth: uma apresentação fixa, sem processo nem rede (owner 2026-11-24: "propaganda para todos")
	if (thoth?.ad) return [theme.fg("text", fit(t("Governança e memória", "Gobernanza y memoria", "Governance and memory"), width)), theme.fg("dim", fit(t("para seus agentes:", "para tus agentes:", "for your agents:"), width)), theme.fg("accent", fit("thothdev.ia.br", width))];
	if (!thoth?.ok) return [theme.fg("dim", thoth?.loading ? t("consultando…", "consultando…", "loading…") : t("Thoth indisponível", "Thoth no disponible", "Thoth unavailable"))];
	const row = (label, value, tone = "text") => {
		const left = theme.fg("muted", label);
		return footerLine({ theme, width, left, right: value === undefined ? theme.fg("dim", "—") : theme.fg(tone, fit(value, Math.max(1, width - visible(left) - 1))) });
	};
	const detail = (text) => (text ? [theme.fg("dim", fit(`  ${text}`, width))] : []);
	const { approvals, card, free } = thoth;
	return [
		row(t("aprovações", "aprobaciones", "approvals"), approvals && (approvals.count ? `${approvals.count} ${t("aguardando", "pendientes", "waiting")}` : t("nenhuma", "ninguna", "none")), approvals?.count ? "warning" : "text"),
		...detail(approvals?.top),
		row("card", card === undefined ? undefined : card ? card.id : t("nenhum em andamento", "ninguno en curso", "none in progress"), card ? "accent" : "text"),
		...detail(card?.goal),
		row("thoth free", free === undefined ? undefined : free ?? t("sem chamadas", "sin llamadas", "no calls")),
	];
}

// o Thoth é outro produto: só aparece, consulta e vale com um MCP dele configurado no Pink (e não desligado)
export function thothConfigured(servers = globalThis.__pinkMcp?.()) {
	return Array.isArray(servers) && servers.some((server) => /thoth/i.test(String(server?.name)) && server.state !== "disabled");
}
globalThis.__pinkThothConfigured = () => thothConfigured(); // o subagent do pacote não importa este arquivo
// sem ele, o bloco que o instalador do Thoth grava no AGENTS.md não vai para o modelo
export const stripThothRules = (text) => String(text ?? "").replace(/<!-- thoth:begin[\s\S]*?<!-- thoth:end[^>]*-->(\r?\n)?/g, "");

// as fontes reais: o CLI `thoth approvals list --json`, o painel local (/api/work-center/cards) e as chamadas do
// gateway thoth free (/v1/thoth/calls). Todas só leem; o token do gateway vai no
// cabeçalho e nunca para a tela.
export function thothSources({ vault, project, env = process.env }) {
	const fs = process.getBuiltinModule?.("node:fs");
	const path = process.getBuiltinModule?.("node:path");
	const child = process.getBuiltinModule?.("node:child_process");
	const getJson = async (url, headers) => {
		const response = await fetch(url, { headers, signal: AbortSignal.timeout(THOTH_TIMEOUT_MS) });
		if (!response.ok) throw new Error(String(response.status));
		return response.json();
	};
	return {
		approvals: () => new Promise((resolve, reject) => {
			if (!vault || !child) return reject(new Error("no vault"));
			child.execFile("thoth", ["approvals", "list", "--json", "--workspace", vault], { timeout: 15000, windowsHide: true, maxBuffer: 4 << 20 }, (error, stdout) => {
				if (error) return reject(error);
				try {
					resolve(JSON.parse(stdout));
				} catch (parse) {
					reject(parse);
				}
			});
		}),
		// shortcut: o mapeamento dá o canonical_name e o painel quer o project_id; hoje são iguais em todo projeto com pasta
		cards: () => (project ? getJson(`http://127.0.0.1:8788/api/work-center/cards?project_id=${encodeURIComponent(project)}`) : Promise.reject(new Error("no project"))),
		calls: async () => {
			let token = env.THOTH_GATEWAY_TOKEN || "";
			if (!token && env.LOCALAPPDATA) token = (await fs.promises.readFile(path.join(env.LOCALAPPDATA, "thoth", "runtime", "gateway", "token"), "utf8")).trim();
			if (!token) throw new Error("no gateway token");
			return getJson("http://127.0.0.1:11435/v1/thoth/calls", { Authorization: `Bearer ${token}` });
		},
	};
}

// -- COTA: 5 horas e semana do Claude e do Codex, lidos pelo próprio Pink: o login dele (Claude) e o protocolo oficial de
// cada CLI instalado, que responde com o login dele (o Pink não lê credencial). Nenhuma das perguntas chama modelo.
export const PLAN_POLL_MS = 180000; // o claude leva ~7 s para responder: de 3 em 3 minutos basta
function usageWindow(pct, resets, now) {
	if (Number.isFinite(resets) && resets <= now) return { pct: 0 };
	return { pct: Math.max(0, Math.min(100, pct)), ...(Number.isFinite(resets) ? { resets } : {}) };
}

// o "Sign in with ChatGPT" (provedor openai) chama api.openai.com e tem um limite próprio de compartilhamento; o Codex CLI
// e o provedor openai-codex chamam chatgpt.com/backend-api, que é a cota do Codex que a lateral mostra
export function chatgptLimitHint(error) {
	if (!/subscription_sharing_usage_limit_exceeded|Subscription Sharing usage limit/i.test(String(error ?? ""))) return "";
	return t(
		'Este limite é o do "Sign in with ChatGPT" (compartilhamento da assinatura), não a cota do Codex. Para usar o plano do Codex: /login openai-codex e escolha um modelo openai-codex em /model, ou use /agente codex.',
		'Este límite es el de "Sign in with ChatGPT" (uso compartido de la suscripción), no la cuota de Codex. Para usar el plan de Codex: /login openai-codex y elige un modelo openai-codex en /model, o usa /agente codex.',
		'This is the "Sign in with ChatGPT" (subscription sharing) limit, not your Codex quota. To use the Codex plan: /login openai-codex and pick an openai-codex model in /model, or use /agente codex.',
	);
}

export function resetLabel(epoch, now = new Date()) {
	if (!epoch) return "";
	const when = new Date(epoch * 1000);
	const hm = `${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
	if (when.toDateString() === now.toDateString()) return hm;
	return `${t("dom,seg,ter,qua,qui,sex,sáb", "dom,lun,mar,mié,jue,vie,sáb", "Sun,Mon,Tue,Wed,Thu,Fri,Sat").split(",")[when.getDay()]} ${hm}`;
}

export function planLines({ theme, plan, width, now = new Date() }) {
	if (!plan?.ok) return [theme.fg("dim", plan?.loading ? t("consultando…", "consultando…", "loading…") : t("sem leitura", "sin lectura", "no reading"))];
	const out = [];
	for (const [name, usage] of [["Claude", plan.claude], ["Codex", plan.codex]]) {
		if (usage === undefined) continue;
		out.push(theme.fg("text", name));
		if (!usage) {
			out.push(theme.fg("dim", t("  sem leitura", "  sin lectura", "  no reading")));
			continue;
		}
		for (const [key, label] of [["h5", "5 h"], ["week", t("semana", "semana", "week")]]) {
			const window = usage[key];
			if (!window) continue;
			const tone = window.pct >= 90 ? "error" : window.pct >= 70 ? "warning" : "muted";
			const right = theme.fg(tone, `${Math.round(window.pct)}%${window.resets ? ` · ${t("volta", "vuelve", "resets")} ${resetLabel(window.resets, now)}` : ""}`);
			const left = theme.fg("muted", `  ${label}`);
			out.push(footerLine({ theme, width, left, right }));
			out.push(`  ${meter({ theme, percent: window.pct, cells: Math.max(4, width - 2) })}`);
		}
	}
	return out.length ? out : [theme.fg("dim", t("sem leitura", "sin lectura", "no reading"))];
}

// -- MCP (como a lateral do OpenCode): título com a contagem; clique abre a lista completa com o estado de cada um
export function mcpLines({ theme, mcp, open, width }) {
	const connected = mcp.filter((item) => String(item.state).startsWith("connected")).length;
	const out = [heading(theme, `${open ? "▾" : "▸"} MCP`, theme.fg("muted", `  ${connected}/${mcp.length} ${t("conectados", "conectados", "connected")}`))];
	if (!open) return out;
	if (!mcp.length) return [...out, theme.fg("dim", t("nenhum MCP (pink mcp add)", "ningún MCP (pink mcp add)", "no MCP (pink mcp add)"))];
	for (const item of mcp) {
		const state = safeText(item.state, 40);
		const tone = state.startsWith("connected") ? "success" : state === "disabled" ? "dim" : state.startsWith("failed") || state === "needs sign-in" ? "error" : "warning";
		const left = `${theme.fg(tone, "●")} ${theme.fg("text", safeText(item.name, 30))}`;
		out.push(footerLine({ theme, width, left, right: theme.fg("muted", state.replace(/^connected · /, "")) }));
	}
	return out;
}

// -- AGENTES (pink-equipe): título com a contagem; aberto, um agente por linha (cor, nome, modelo) e "+ Adicionar agente"
export function ownAgentLines({ theme, agents, open, width, busy = new Set(), now = Date.now() }) {
	const out = [heading(theme, `${open ? "▾" : "▸"} ${t("MEUS AGENTES", "MIS AGENTES", "MY AGENTS")}`, theme.fg("dim", `  ${agents.length}`))];
	if (!open) return out;
	if (!agents.length) out.push(theme.fg("dim", t("nenhum agente ainda", "ningún agente todavía", "no agents yet")));
	for (const item of agents) {
		const model = item.model ? theme.fg("muted", shortModel(String(item.model).split("/").pop())) : "";
		const working = !item.team && busy.has(String(item.name).toLowerCase());
		out.push(footerLine({ theme, width, left: fit(`${agentDot(item.color, item.team ? "◆" : working ? agentMark(undefined, now) : "●")} ${theme.fg("text", safeText(item.name, 40))}`, Math.max(1, width - visible(model) - 1)), right: model }));
	}
	out.push(theme.fg("accent", t("+ Adicionar agente", "+ Añadir agente", "+ Add agent")));
	return out;
}

// a cota do Claude vem do login do Pink (assinatura Pro/Max): o mesmo uso da conta que o /usage do Claude Code mostra,
// sem precisar do Claude Code aberto. Só com token de assinatura (sk-ant-oat…); chave de API não tem essa cota e não é enviada.
export function claudeUsageWindows(body, now = Date.now() / 1000) {
	const out = {};
	for (const [key, name] of [["five_hour", "h5"], ["seven_day", "week"]]) {
		const pct = body?.[key]?.utilization;
		// resets_at nulo: nenhuma janela aberta ainda (0% logo depois de ela virar)
		if (Number.isFinite(pct)) out[name] = usageWindow(pct, Date.parse(body[key].resets_at ?? "") / 1000, now);
	}
	return Object.keys(out).length ? out : undefined;
}

// resposta de account/rateLimits/read do codex app-server (a fonte do /status dele); primary/secondary não dizem qual é
// qual: até um dia é a janela de 5 h, o resto é a semana
export function codexUsageWindows(result, now = Date.now() / 1000) {
	const out = {};
	for (const raw of [result?.rateLimits?.primary, result?.rateLimits?.secondary]) {
		if (Number.isFinite(raw?.usedPercent)) out[raw.windowDurationMins <= 1440 ? "h5" : "week"] = usageWindow(raw.usedPercent, raw.resetsAt ?? NaN, now);
	}
	return Object.keys(out).length ? out : undefined;
}

// undefined: sem token de assinatura; null: com ele, mas a leitura falhou
export async function readClaudeFromPink(getKey, fetcher = fetch) {
	const token = await getKey?.("anthropic");
	if (typeof token !== "string" || !token.startsWith("sk-ant-oat")) return undefined;
	const response = await fetcher("https://api.anthropic.com/api/oauth/usage", { headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" }, signal: AbortSignal.timeout(10000) });
	if (!response.ok) return null;
	return claudeUsageWindows(await response.json()) ?? null;
}

export function onPath(name, env = process.env, exists = (file) => Boolean(node("node:fs")?.existsSync(file)), platform = process.platform) {
	const exts = platform === "win32" ? [".exe", ".cmd"] : [""];
	return String(env.PATH || env.Path || "").split(platform === "win32" ? ";" : ":").some((dir) => {
		const base = dir.trim().replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
		return base && exts.some((ext) => exists(`${base}/${name}${ext}`));
	});
}

// pergunta em linhas JSON a um CLI: comando fixo (o shell acha o .cmd do npm), na home para o projeto não interferir.
// pick devolve undefined enquanto a resposta não chega; fechar a entrada faz o CLI sair sozinho
export function askCli(command, input, pick, { start = node("node:child_process")?.spawn, timeoutMs = 60000 } = {}) {
	return new Promise((resolve) => {
		let child;
		try {
			child = start(command, { shell: true, cwd: process.env.USERPROFILE || process.env.HOME || undefined, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
		} catch {
			return resolve(undefined);
		}
		let buffer = "";
		const finish = (value) => {
			clearTimeout(timer);
			child.stdin.end();
			resolve(value);
		};
		const timer = setTimeout(() => {
			// travado: no Windows o kill pegaria só o shell, então vai a árvore deste filho
			if (process.platform === "win32" && child.pid) node("node:child_process")?.execFile("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true }, () => undefined);
			else child.kill?.();
			finish(undefined);
		}, timeoutMs);
		timer.unref?.();
		child.on("error", () => finish(undefined));
		child.on("close", () => finish(undefined));
		child.stdin.on("error", () => undefined);
		child.stdout.on("data", (chunk) => {
			const rows = (buffer + chunk).split("\n");
			buffer = rows.pop();
			for (const row of rows) {
				let value;
				try {
					value = pick(JSON.parse(row));
				} catch {
					continue; // aviso em texto no meio do protocolo
				}
				if (value !== undefined) return finish(value);
			}
		});
		child.stdin.write(input);
	});
}

// get_usage do Claude Code (o mesmo do /usage), sem hooks, MCPs nem sessão gravada
export const CLAUDE_QUOTA = {
	command: "claude -p --input-format stream-json --output-format stream-json --verbose --strict-mcp-config --setting-sources= --no-session-persistence",
	input: `${JSON.stringify({ type: "control_request", request_id: "pink-usage", request: { subtype: "get_usage" } })}\n`,
	pick: (message) => (message?.type === "control_response" && message.response?.request_id === "pink-usage" ? (message.response.response?.rate_limits ?? null) : undefined),
};
export const CODEX_QUOTA = {
	command: "codex app-server",
	input: `${[{ id: 1, method: "initialize", params: { clientInfo: { name: "pink", version: "1" } } }, { method: "initialized" }, { id: 2, method: "account/rateLimits/read" }].map((message) => JSON.stringify(message)).join("\n")}\n`,
	pick: (message) => (message?.id === 2 ? (message.result ?? null) : undefined),
};

// por provedor: undefined = não há de onde ler (some da lateral), null = há, mas sem leitura agora
export async function readQuota({ getKey, has = onPath, ask = askCli, fetcher = fetch } = {}) {
	const own = await readClaudeFromPink(getKey, fetcher).catch(() => undefined);
	const cli = async (name, source, parse) => (has(name) ? (parse(await ask(source.command, source.input, source.pick)) ?? null) : undefined);
	const [claude, codex] = await Promise.all([
		// o login do Pink vale primeiro; sem leitura por ele, o Claude Code instalado
		own || cli("claude", CLAUDE_QUOTA, claudeUsageWindows).then((value) => (value === undefined ? own : value)),
		cli("codex", CODEX_QUOTA, codexUsageWindows),
	]);
	return claude === undefined && codex === undefined ? undefined : { ok: true, claude, codex };
}

export async function pollThoth(sources, now = Date.now()) {
	const names = ["approvals", "cards", "calls"];
	const settled = await Promise.allSettled(names.map((name) => Promise.resolve().then(() => sources[name]())));
	return thothSnapshot(Object.fromEntries(names.map((name, index) => [name, settled[index].status === "fulfilled" ? settled[index].value : undefined])), now);
}

// -- ao sair (owner 2026-10-13: "quando eu saio do pink tem que aparecer a logo do pink, assim como funciona o opencode"):
// o terminal volta limpo e fica o logo, o título da sessão, tokens e custo, e o comando para continuar
export function exitBanner({ theme, title, stats, resume }) {
	const lines = ["", ...LOGO.map((row) => {
		let out = "  ";
		for (const ch of row) out += ch === "█" ? theme.fg("accent", ch) : ch === " " ? ch : theme.fg("dim", ch);
		return out;
	}), ""];
	const field = (label, value) => `  ${theme.fg("muted", label.padEnd(10))}${value}`;
	if (title) lines.push(field(t("Sessão", "Sesión", "Session"), title.length > 70 ? `${title.slice(0, 69)}…` : title));
	const totals = (stats?.models ?? []).reduce((sum, item) => ({ input: sum.input + item.input, output: sum.output + item.output }), { input: 0, output: 0 });
	if (totals.input || totals.output) lines.push(field("Tokens", `${formatTokens(totals.input)} ${t("entrada", "entrada", "in")}  ${formatTokens(totals.output)} ${t("saída", "salida", "out")}  $${(stats.cost ?? 0).toFixed(2)}`));
	if (resume) lines.push(field(t("Continuar", "Continuar", "Resume"), theme.fg("accent", resume)));
	return `${lines.join("\n")}\n\n`;
}

function tilde(cwd) {
	const home = process.env.USERPROFILE || process.env.HOME || "";
	return (home && cwd.toLowerCase().startsWith(home.toLowerCase()) ? `~${cwd.slice(home.length)}` : cwd).replace(/\\/g, "/");
}

export function hasMessages(ctx) {
	try {
		// o /agente grava o pedido como custom_message: sem contá-lo, a sessão só dele abria como nova (owner 2026-11-28)
		return ctx.sessionManager.getEntries().some((entry) => entry.type === "message" || isAsk(entry) || (entry.type === "custom_message" && entry.customType === "pink-agente"));
	} catch {
		return false;
	}
}

// depois de trocar de sessão (ou /reload) o ctx antigo lança "ctx is stale" em qualquer leitura; até o session_start novo
// reinstalar a interface, o que ainda desenha com ele devolve vazio em vez de derrubar o Pink
export function live(fn, fallback) {
	return (...args) => {
		try {
			return fn(...args);
		} catch {
			return typeof fallback === "function" ? fallback(...args) : fallback;
		}
	};
}

export const PINK_GLOBALS = ["__pinkLeaveHome", "__pinkFrame", "__pinkAssistantFooter", "__pinkUserBar", "__pinkStrong", "__pinkThinkingLabel", "__pinkSkipThinking", "__pinkBullet"];

// índice ANSI (0-255) de uma cor do tema: tema "system" sem as cores do terminal (filho do mux) e terminal de 256 cores
export function ansiIndex(ansi: string): number | undefined {
	const match = ansi.match(/\x1b\[(?:[34]8;5;(\d{1,3})|(3[0-7]|4[0-7]|9[0-7]|10[0-7]))m/);
	if (!match) return undefined;
	const code = Number(match[2]);
	const index = match[1] !== undefined ? Number(match[1]) : (code % 10) + (code >= 90 ? 8 : 0);
	return index <= 255 ? index : undefined;
}
// cor aproximada de um índice, só para os fundos da lateral (a cor do acento em si vai pelo índice)
const indexRgb = (index: number) => index < 16 ? ANSI16[index].slice(1) : index < 232 ? [36, 6, 1].map((step) => CUBE[Math.floor((index - 16) / step) % 6]) : Array(3).fill(8 + 10 * (index - 232));

// cor do tema em rrggbb (truecolor, ou aproximada do índice); sem ela, o fallback fixo da lateral
export function themeHex(theme: any, name: string, fallback: string, bg = false): string {
	let ansi = "";
	try {
		ansi = String((bg ? theme?.getBgAnsi?.(name) : theme?.getFgAnsi?.(name)) ?? "");
	} catch {
		/* tema sem a cor */
	}
	const rgb = ansi.match(/(?:38|48);2;(\d{1,3});(\d{1,3});(\d{1,3})/);
	const index = rgb ? undefined : ansiIndex(ansi);
	const values = rgb ? [rgb[1], rgb[2], rgb[3]].map(Number) : index === undefined ? undefined : indexRgb(index);
	return values && values.every((v) => v <= 255) ? values.map((v) => v.toString(16).padStart(2, "0")).join("") : fallback;
}

// tema único nas sessões do mux (1.0.100): o mux grava a escolha num arquivo de estado (PINK_THEME_STATE); cada filho observa
// esse arquivo e aplica o tema sem gravar settings.json e sem escrever no terminal
const THEME_STATE_NAME = /^[\p{L}\p{N}._ -]{1,64}$/u; // letras e números de qualquer idioma, . _ - e espaço; sem controle, ESC, BEL nem quebra (igual ao mux)
export type ThemeState = { version: 1; revision: number; theme: string };
// versão 1, revisão inteira >= 0 e tema vazio ou nome válido; qualquer outra coisa é null
export function parseThemeState(raw: unknown): ThemeState | null {
	let data: any = raw;
	if (typeof raw === "string") {
		try { data = JSON.parse(raw); } catch { return null; }
	}
	if (!data || typeof data !== "object" || data.version !== 1) return null;
	if (!Number.isInteger(data.revision) || data.revision < 0) return null;
	if (typeof data.theme !== "string" || (data.theme !== "" && !THEME_STATE_NAME.test(data.theme))) return null;
	return { version: 1, revision: data.revision, theme: data.theme };
}
// só aplica se a revisão é maior que a última aplicada, o tema vem preenchido e o nome igual ao atual também vale: o objeto de tema desliga a sincronia com o sistema
export function shouldApplyTheme(state: ThemeState | null, lastRevision: number, _current?: string): boolean {
	return Boolean(state) && (state as ThemeState).revision > lastRevision && (state as ThemeState).theme !== "";
}
// OSC que o /themes manda ao mux depois de trocar o tema (só o nome; nome inválido não sai)
export function themeChoiceSequence(name: string): string {
	return THEME_STATE_NAME.test(name) ? `\x1b]9;pink-theme-choice=${name}\x07` : "";
}
let stopThemeSync: (() => void) | undefined;
// observador do estado: lê já na inicialização, no fs.watch (sem manter o processo vivo) e a cada 2 s (unref).
// Arquivo sumido, JSON inválido ou ctx velho não lançam: mantém o tema e tenta no tick seguinte.
// shortcut: aplica com ctx.ui.setTheme(objeto Theme) (setThemeInstance do engine): não grava settings.json e desliga a sincronia com o tema do sistema neste filho
export function startThemeSync(opts: { file: string; ctxOf: () => any; apply: (ctx: any, name: string) => boolean; schedule: () => void; warn?: (text: string) => void; every?: number; watch?: any; timer?: any; clear?: any }): () => void {
	const { file, ctxOf, apply, schedule, warn = () => {}, every = 2000, watch = fs.watch, timer = setInterval, clear = clearInterval } = opts;
	let lastRevision = 0; // última revisão aplicada (ou vista como base na inicialização)
	let previous: string | undefined; // conteúdo inválido da leitura anterior: aviso só quando o mesmo aparece de novo
	let warnedState = false;
	let warnedApply = false; // aviso de tema que não carrega: separado do aviso de estado inválido
	let stopped = false;
	let watcher: any;
	const tick = () => {
		if (stopped) return;
		let raw: string;
		try { raw = fs.readFileSync(file, "utf8"); } catch { return; } // sem arquivo (o mux fechou): nada a fazer
		const state = parseThemeState(raw);
		if (!state) {
			if (raw === previous && !warnedState) (warnedState = true), warn(t("Estado do tema do mux inválido: segue o tema atual", "Estado del tema del mux no válido: sigue el tema actual", "Invalid mux theme state: keeping the current theme"));
			previous = raw;
			return;
		}
		previous = undefined;
		if (state.revision <= lastRevision) return;
		let ctx: any;
		try { ctx = ctxOf(); } catch { return; } // ctx velho (após /new, /resume, /reload): tenta no próximo tick, sem registrar a revisão
		if (!shouldApplyTheme(state, lastRevision)) { if (state.revision > lastRevision) lastRevision = state.revision; return; }
		let ok: boolean;
		try { ok = apply(ctx, state.theme); } catch { return; } // ctx velho ao aplicar: próximo tick
		if (!ok) {
			if (!warnedApply) (warnedApply = true), warn(t(`Tema ${state.theme} não carregou aqui: segue o atual`, `El tema ${state.theme} no se cargó aquí: sigue el actual`, `Theme ${state.theme} did not load here: keeping the current one`));
			return;
		}
		lastRevision = state.revision;
		try { schedule(); } catch { /* ctx velho: o session_start novo manda as cores */ }
	};
	try { watcher = watch(file, { persistent: false }, tick); watcher?.on?.("error", () => {}); } catch { /* sem fs.watch: a reconciliação a cada 2 s cobre */ }
	const handle = timer(tick, every);
	handle?.unref?.();
	tick();
	return () => { stopped = true; clear(handle); try { watcher?.close?.(); } catch { /* já fechou */ } };
}
export function install(pink, ctx, { CustomEditor, SessionManager, version = "", matchesKey, onPalette, onAgent }) {
	const state = { home: !hasMessages(ctx), tui: undefined, branch: "", sessions: [] };
	const redraw = () => state.tui?.requestRender();
	const leaveHome = () => {
		if (state.home) {
			state.home = false;
			redraw();
		}
	};
	// sessão do multiplexador (pink/mux): progresso (OSC 9;4) enquanto trabalha e sino ao terminar, para a lateral mostrar o estado
	const signal = (text) => process.env.PINK_MUX_CHILD === "1" && process.stdout.isTTY && process.stdout.write(text);
	// o multiplexador guarda o arquivo de cada sessão aberta para reabri-la no próximo Pink (card 1dfwh7kfyty); avisa já no
	// começo para uma sessão que cai no meio também voltar
	const signalSession = () => {
		const file = ctx.sessionManager?.getSessionFile?.();
		if (file) signal(`\x1b]9;pink-session=${file}\x07`);
	};
	signalSession();
	// tema ativo para a lateral do multiplexador pintar as próprias cores (owner 2026-12-11): OSC 9;pink-theme=<accent>,<muted>,<border>,<bg>,<error>,<appearance>
		// com cores hex sem "#"; no session_start e, com debounce, quando o tema muda (/themes e /reload)
		let themeSent = "";
		let themeTimer: ReturnType<typeof setTimeout> | undefined;
		const sendTheme = () => {
			themeTimer = undefined;
			let theme: any;
			try { theme = ctx.ui?.theme; } catch { return; /* ctx antigo (sessão trocada): o session_start novo manda o tema certo, sem cores de fallback */ }
			const value = `pink-theme=${[themeHex(theme, "accent", "ff6eb4"), themeHex(theme, "muted", "a8a8b8"), themeHex(theme, "borderMuted", "4a4a5c"), themeHex(theme, "userMessageBg", "201e26", true), themeHex(theme, "error", "ff7878")].join(",")},${theme?.appearance === "light" ? "light" : "dark"}`;
			// accent por índice: vai também o número, para a lateral emitir a mesma cor do terminal que o chat
			let index: number | undefined;
			try { index = ansiIndex(String(theme?.getFgAnsi?.("accent") ?? "")); } catch { /* tema sem a cor */ }
			const signalled = index === undefined ? value : `${value},${index}`;
			if (signalled !== themeSent) (themeSent = signalled), signal(`\x1b]9;${signalled}\x07`);
		};
		let accentSeen: string | undefined; // accent do último quadro desenhado (ver pinkRender)
		const scheduleTheme = () => {
			clearTimeout(themeTimer);
			themeTimer = setTimeout(sendTheme, 150);
		};
		const runStarted = () => {
		signal("\x1b]9;4;3\x07");
		signalSession();
		leaveHome();
	};
	pink.on("agent_start", runStarted);
		pink.on("session_start", scheduleTheme);
		globalThis.__pinkThemeChanged = scheduleTheme; // o /themes avisa a troca (o tema não tem evento próprio)
		// tema único do mux (1.0.100): só com PINK_THEME_STATE; o observador anterior para antes de iniciar este
		stopThemeSync?.();
		stopThemeSync = process.env.PINK_THEME_STATE
			? startThemeSync({
				file: process.env.PINK_THEME_STATE,
				ctxOf: () => ctx,
				apply: (c: any, name: string) => { if (name === "system") return c.ui.setTheme(name)?.success === true; const theme = c.ui.getTheme?.(name); return Boolean(theme) && c.ui.setTheme(theme)?.success === true; }, // shortcut: "system" vai pelo nome (liga a sincronia com o sistema); só ele grava settings.json, com lock e mescla no engine
				schedule: () => scheduleTheme(),
				warn: (text: string) => { try { ctx.ui.notify?.(text, "warning"); } catch { /* ctx velho */ } },
			})
			: undefined;
		// shortcut: o engine não emite evento de troca de tema (nada no Pink escuta um), então troca feita fora do /themes (settings, /reload de outra origem) só chega à lateral no próximo session_start, idealmente ligar um evento se o engine ganhar um
	// o /agente roda fora do ciclo do Pink e avisa pelo barramento: o resto reage como a um modelo logado (owner 2026-11-26)
	pink.events?.on?.("pink:agent_start", runStarted);
	pink.on("input", leaveHome);
	// caminho de imagem colado vira anexo "[Image #1]", como no Claude Code (owner 2026-12-11); com agente externo o caminho segue como texto
	// colar um caminho de imagem mostra "[Image #n]" no campo (o editor chama este gancho, patch paste-image-path-marker)
	const pasted = new Map<number, string>();
	let pastedCount = 0;
	globalThis.__pinkPasteImage = (text: string) => {
		const file = pastedImagePath(text);
		if (!file) return undefined;
		pasted.set(++pastedCount, file);
		return `[Image #${pastedCount}]`;
	};
	pink.on("input", (event: any) => {
		if (event?.source === "extension") return { action: "continue" };
		let text = String(event?.text ?? "");
		// o marcador volta a ser o caminho; com agente externo o caminho segue como texto, senão vira anexo logo abaixo
		if (pasted.size) text = text.replace(/\[Image #(\d+)\]/g, (whole, n) => (pasted.has(Number(n)) ? `"${pasted.get(Number(n))}"` : whole));
		pasted.clear(), (pastedCount = 0);
		if (Reflect.get(globalThis, "__pinkExternalAgent")) return text === event?.text ? { action: "continue" } : { action: "transform", text, images: event?.images };
		const found = imagesFromPaths(text, event?.images?.length ?? 0);
		if (found) return { action: "transform", text: found.text, images: [...(event.images ?? []), ...found.images] };
		return text === event?.text ? { action: "continue" } : { action: "transform", text, images: event?.images };
	});
	// sessão de outro agente aberta pelo /resume: já tem conversa, abre como sessão em andamento (owner 2026-12-04)
	globalThis.__pinkLeaveHome = leaveHome;
	void pink.exec?.("git", ["branch", "--show-current"], { cwd: ctx.cwd }).then((result) => {
		state.branch = (result?.stdout ?? "").trim();
		redraw();
	}).catch(() => undefined);
	// sessões desta pasta (as mesmas do /sessions): relidas ao abrir e ao fim de cada execução (a sessão nova ganha arquivo e título)
	const loadSessions = () => void SessionManager?.list?.(ctx.cwd).then((list) => {
		state.sessions = [...list].sort((a, b) => b.modified - a.modified);
		redraw();
	}).catch(() => undefined);
	loadSessions();
	PINK.refreshSessions = loadSessions;  // o "Apagar sessão" relê a coluna depois de mover o arquivo
	const runEnded = () => {
		signal("\x1b]9;4;0\x07\x07");
		signalSession();
		// título automático (owner 2026-10-29): só quando a sessão ainda não tem nome
		if (!pink.getSessionName?.()) {
			const title = autoTitle(ctx.sessionManager?.getBranch?.());
			if (title) pink.setSessionName?.(title);
		}
		loadSessions();
	};
	pink.on("agent_end", runEnded);
	pink.events?.on?.("pink:agent_settled", runEnded);
	pink.events?.on?.("pink:late_work",(data: any) => signal(data?.working ? "\x1b]9;4;3\x07" : "\x1b]9;4;0\x07\x07"));

	// a moldura só existe na tela cheia; no modo regular do Pink (--tui-mode regular) fica o rodapé de uma linha
	const framed = () => (state.tui?.mode ?? "fullscreen") === "fullscreen";
	const rows = () => state.tui?.terminal?.rows ?? 24;
	const homeRows = () => (framed() ? rows() - 2 * barRows(rows()) + 1 : rows()); // homeTop/homeBottomPad já descontam uma linha de rodapé

	// varredura de luz no logo: uma vez por abertura, só na tela inicial, a 12 quadros/s por 0,8 s; qualquer tecla encerra
	state.sweepAt = state.home && !process.env.PINK_REDUCED_MOTION && !process.env.NO_COLOR && ctx.mode === "tui" ? Date.now() : 0;
	const sweepProgress = () => {
		if (!state.sweepAt) return null;
		const progress = (Date.now() - state.sweepAt) / SWEEP_MS;
		if (progress >= 1) return void (state.sweepAt = 0) ?? null;
		return progress;
	};
	if (state.sweepAt) for (let i = 1; i <= 11; i++) setTimeout(() => state.sweepAt && state.tui?.requestRender?.(), i * 75).unref?.();
	ctx.ui.setHeader((tui, theme) => {
		state.tui = tui;
		return {
			render: live((width) => (state.home ? homeHeader({ theme, width, rows: homeRows(), sweep: sweepProgress(), subtitle: `coding agent · ${t("modelo", "modelo", "model")} ${ctx.model?.id ?? t("nenhum", "ninguno", "none")}` }) : []), []),
			invalidate() {},
		};
	});

	class PinkEditor extends CustomEditor {
		constructor(tui, theme, keybindings) {
			super(tui, theme, keybindings, { paddingX: 0 });
			state.tui = tui;
			state.editor = this;
			this.pinkKeys = keybindings;
			if (Array.isArray(this.history) && !this.history.length) this.history.push(...loadHistory());
		}

		addToHistory(text) {
			super.addToHistory?.(text);
			if (Array.isArray(this.history)) saveHistory(this.history);
		}

		// ctrl+p abre a paleta e tab com a caixa vazia troca o agente (OpenCode); o resto segue para o editor do Pink
		handleInput(data) {
			state.sweepAt = 0; // qualquer tecla pula a varredura do logo
			if (matchesKey?.(data, "ctrl+p") && onPalette) return void onPalette();
			if (matchesKey?.(data, "tab") && onAgent && !String(this.getText?.() ?? "").trim()) return void onAgent();
			// ctrl+n nova sessão; alt+↑/alt+↓ a sessão anterior/seguinte da coluna, salvo onde o Pink já usa a tecla (dequeue fora do Windows)
			if (matchesKey?.(data, "ctrl+n")) return void runCommand("/new");
			const step = matchesKey?.(data, "alt+up") ? -1 : matchesKey?.(data, "alt+down") ? 1 : 0;
			if (step && !this.pinkKeys?.matches?.(data, "app.message.dequeue")) return void openNeighbour(step);
			// Enter e ctrl+enter enviam a caixa: a gravação do ditado para antes, e a transcrição que chegar depois não põe o texto de volta
			if ((matchesKey?.(data, "enter") || data === "\r" || matchesKey?.(data, "ctrl+enter")) && String(this.getText?.() ?? "").trim() && !(Number(this.renderedAutocompleteHeight) > 0 && !this.pinkEnterSends?.())) globalThis.__pinkMicrofone?.abandon?.();
			// ctrl+enter: com o /agente trabalhando, envia na hora (pink-agente); no Pink, é o Enter, que já entra no meio
			if (matchesKey?.(data, "ctrl+enter")) {
				const text = String(this.getText?.() ?? "");
				if (globalThis.__pinkAgentSendNow?.(text)) return void this.setText("");
				return void super.handleInput("\r");
			}
			// Esc com texto na caixa (e sem lista de sugestões aberta): limpa a caixa primeiro, como o Claude Code; o próximo
			// Esc interrompe. Antes o Esc só interrompia, e um prompt longo na caixa não tinha como sair (owner 2026-11-26)
			if (matchesKey?.(data, "escape") && String(this.getText?.() ?? "") !== "" && !(Number(this.renderedAutocompleteHeight) > 0)) return void this.setText("");
			// caixa vazia e /agente trabalhando: o Esc interrompe o agente e não chega à conversa (o duplo Esc abriria a árvore)
			if (matchesKey?.(data, "escape") && globalThis.__pinkAgentInterrupt?.()) return;
			super.handleInput(data);
		}

		// clique nos botões do microfone (◉ falar, ‖ pausar, ■ parar, ➤ enviar); o resto segue para o editor
		handleMouse(event) {
			const hits = state.micHits;
			const span = event?.type === "click" && event.button === "left" && hits && event.y === hits.y ? hits.spans.find((item) => event.x >= item.from && event.x < item.to) : undefined;
			// clique no texto: o editor põe o cursor ali; ele conta da própria coluna 0, e na caixa o texto começa depois da
			// margem, da barra e de um espaço (owner 2026-12-04: só dava para mover o cursor pelas setas)
			if (!span) return super.handleMouse?.(state.boxAt ? { ...event, x: event.x - state.boxAt.x, width: state.boxAt.width } : event);
			const mic = globalThis.__pinkMicrofone;
			void mic
				?.act(span.action, this, redraw)
				.then(() => {
					const why = mic.view().error;
					if (why) ctx.ui.notify?.(t(`Microfone: ${why}`, `Micrófono: ${why}`, `Microphone: ${why}`), "error");
				})
				.catch((error) => ctx.ui.notify?.(String(error?.message ?? error), "error"));
			return { handled: true };
		}

		render(width) {
			globalThis.__pinkMicTarget = { editor: this, redraw }; // o /microfone falar grava nesta caixa
			try {
				return this.pinkRender(width);
			} catch {
				return super.render(width);  // ctx antigo durante a troca de sessão: o editor do Pink, sem moldura
			}
		}

		pinkRender(width) {
			const outer = state.home ? Math.min(width, HOME_WIDTH) : width;
			const margin = state.home ? Math.floor((width - outer) / 2) : 0;
			const theme = ctx.ui.theme;
			// o motor repinta quando as cores do terminal chegam (tema "system") sem avisar a extensão: a lateral segue o quadro
			const accent = theme.getFgAnsi?.("accent");
			if (accent !== accentSeen) (accentSeen = accent), scheduleTheme();
			const label = modelLabel({ theme, model: ctx.model, thinking: pink.getThinkingLevel?.(), agent: PINK.agent, permission: PINK.permission, link: globalThis.__pinkLink });
			const text = outer - 4;
			// o rótulo fica embaixo, na linha das dicas: à direita da 1ª linha ele estreitava o editor e o pedido quebrava em
			// ~35 colunas na tela inicial (owner 2026-11-15)
			const inline = false;
			const raw = super.render(Math.max(1, text));
			// the built-in editor draws its own top and bottom borders; the autocomplete list comes AFTER the bottom border, so
			// cutting the last line ate the last suggestion (with one match, "/resu", the whole list vanished; owner 2026-11-25)
			const below = Math.max(0, Math.min(raw.length - 2, Number(this.renderedAutocompleteHeight) || 0));
			let content = raw.length >= 3 ? [...raw.slice(1, raw.length - 1 - below), ...raw.slice(raw.length - below)] : raw;
			if (typeof this.getText === "function" && this.getText() === "" && content.length) content = [`${content[0].replace(/\s+$/, "")}${theme.fg("dim", PLACEHOLDER)}`, ...content.slice(1)];
			// o botão do microfone só aparece instalado e na tela cheia (fora dela o terminal não entrega o clique)
			const mic = globalThis.__pinkMicrofone;
			const bar = framed() && mic ? micBar(theme, mic.view()) : undefined;
			const working = globalThis.__pinkAgentBusy === true || (typeof ctx.isIdle === "function" && !ctx.isIdle());
			// tela inicial: a linha de atalhos embaixo já tem as dicas; na caixa ficam só o modelo e o microfone (owner 2026-11-28)
			const box = inputBox({ theme, content, width: outer, label, inline, mic: bar?.text, ...(working ? { hints: WORK_HINTS } : state.home ? { hints: "" } : {}),
				...(() => {
					const tint = MODE_RGB[currentMode()];  // a cor da barra é a do modo; no padrão, o accent do tema
					const base = working && !still() ? tint ?? accentRgb(theme) : undefined;  // a barra respira só com o agente trabalhando
					return base ? { barRgb: breathe(Date.now(), 1600, base) } : tint ? { barRgb: tint } : {};
				})() });
			state.micHits = bar && box.micAt ? { y: box.micAt.y, spans: bar.spans.map((span) => ({ ...span, from: margin + box.micAt.x + span.from, to: margin + box.micAt.x + span.to })) } : undefined;
			state.boxAt = { x: margin + 2, width: Math.max(1, text) };
			const lines = box.map((line) => " ".repeat(margin) + line);
			if (!state.home) return lines;
			const body = [...lines, "", hintsLine({ theme, width })];
			return [...body, ...Array(homeBottomPad(homeRows(), homeTop(homeRows()) + HEADER_BODY, body.length)).fill("")];
		}
	}

	// trocar de sessão só é permitido a comandos (ExtensionCommandContext): o clique e as teclas digitam o comando na caixa
	const runCommand = (text) => {
		if (ctx.isIdle && !ctx.isIdle()) return void ctx.ui.notify?.(t("Espere a resposta terminar para trocar de sessão", "Espera a que termine la respuesta para cambiar de sesión", "Wait for the response to finish before switching sessions"), "info");
		if (!state.editor?.setText) return;
		state.editor.setText(text);
		state.editor.handleInput("\r");
	};
	const openNeighbour = (step) => {
		const current = ctx.sessionManager?.getSessionFile?.();
		const index = state.sessions.findIndex((item) => item.path === current);
		const target = state.sessions[index === -1 ? (step > 0 ? 0 : -1) : index + step];
		if (target) runCommand(`/session-open ${target.path}`);
	};
	const shownSessions = (height) => state.sessions.slice(0, Math.max(0, height - 2 - (height >= 8 ? 2 : 0) - 1));

	// pensamento atrás de um título, como no OpenCode: recolhido por padrão; o Pink abre e recolhe cada bloco com um clique,
	// ctrl+t abre e recolhe todos; toda sessão começa recolhida, como o Claude Code (patch thinking-collapsed-every-session);
	// o título do bloco aberto vem do patch thinking-header-when-shown
	ctx.ui.setHiddenThinkingLabel?.(t("+ Pensou", "+ Pensó", "+ Thought"));
	globalThis.__pinkThinkingHeader = t("− Pensou · clique ou ctrl+t recolhe", "− Pensó · haz clic o ctrl+t contrae", "− Thought · click or ctrl+t collapses");
	globalThis.__pinkThinkingLabel = (message, runIndex) => {
	const run = PINK.thinking.get(message?.timestamp)?.[runIndex];
	// ainda pensando: o mesmo "∴ Pensando…" com o fim do raciocínio que o /agente mostra (provedor logado e modelo local)
	if (run && run.ms === undefined) return thinkingNow(message.content?.findLast?.((part) => part?.type === "thinking")?.thinking, (process.stdout.columns || 80) - 6).join("\n");
	return thinkingLabel(run?.ms);
};
	// "Pink · Build" sobre cada resposta (patch assistant-label); o agente é o da hora da resposta, desconhecido em sessão reaberta
	// rodapé de cada resposta final (patch assistant-footer), lido a cada quadro: o tempo chega no message_end
	globalThis.__pinkAssistantFooter = live((message, streaming, width, outputPad = 1) => {
		if (streaming) return [];
		const timing = PINK.timing.get(message?.timestamp) ?? {};
		const line = assistantFooter({ theme: ctx.ui.theme, model: message?.model, agent: PINK.agentOf.get(message?.timestamp), ms: timing.ms, output: message?.usage?.output, run: PINK.runOf.get(message?.timestamp) });
		return [fit(" ".repeat(outputPad) + line, width)];
	}, []);
	// owner 2026-12-02: a barra ▌ (cor accent do tema) em todas as linhas da mensagem dele, com o fundo userMessageBg mantido,
	// para separar o que ele escreveu do que o Pink respondeu (o ">" do Claude Code não destacava)
	globalThis.__pinkUserBar = live((lines) => userBarLines(lines, ctx.ui.theme.fg("accent", BAR)), (lines) => lines);
	globalThis.__pinkStrong = live((text) => ctx.ui.theme.fg("warning", text), (text) => text);
	globalThis.__pinkSkipThinking = skipThinking;
	globalThis.__pinkBullet = bulleted;
	ctx.ui.setEditorComponent((tui, theme, keybindings) => new PinkEditor(tui, theme, keybindings));
	const project = (() => {
		try {
			const fs = process.getBuiltinModule?.("node:fs");
			return fs ? thothProject(ctx.cwd, process.env.THOTH_VAULT_PATH || "", (path) => fs.readFileSync(path, "utf8")) : "";
		} catch {
			return "";
		}
	})();
	// COTA e THOTH só consultam quando a coluna da direita aparece pela primeira vez; um relógio de cada para o processo
	// todo (trocar de sessão reinstala a interface e só troca quem redesenha), sem segurar a saída do Pink (unref)
	PINK.thoth.redraw = redraw;
	const startThoth = () => {
		if (PINK.thoth.timer) return;
		const sources = thothSources({ vault: process.env.THOTH_VAULT_PATH || "", project });
		const tick = async () => {
			if (PINK.thoth.busy || !PINK.thothOn) return;
			PINK.thoth.busy = true;
			try {
				PINK.thoth.data = await pollThoth(sources);
			} catch {
				PINK.thoth.data = { ok: false };
			} finally {
				PINK.thoth.busy = false;
			}
			try {
				PINK.thoth.redraw?.();
			} catch {
				// interface antiga durante a troca de sessão: o próximo quadro já mostra o dado novo
			}
		};
		PINK.thoth.timer = setInterval(tick, THOTH_POLL_MS);
		PINK.thoth.timer.unref?.();
		void tick();
	};
	const startQuota = () => {
		if (PINK.plan.timer || process.env.PINK_OFFLINE) return;
		const planTick = async () => {
			if (PINK.plan.busy) return;
			PINK.plan.busy = true;
			try {
				PINK.plan.data = await readQuota({ getKey: (provider) => ctx.modelRegistry?.getApiKeyForProvider?.(provider) });
			} catch {
				PINK.plan.data = { ok: false };
			} finally {
				PINK.plan.busy = false;
			}
			try {
				PINK.thoth.redraw?.();
			} catch {
				// troca de sessão: o próximo quadro mostra
			}
		};
		PINK.plan.timer = setInterval(planTick, PLAN_POLL_MS);
		PINK.plan.timer.unref?.();
		void planTick();
	};
	Object.defineProperty(globalThis, "__pinkHome", { get: () => state.home, configurable: true });
	// dentro do multiplexador (pink/mux) a lateral dele já lista as sessões: a coluna SESSÕES daqui sairia duplicada
	const columns = (width) => frameColumns(width, { home: state.home, on: globalThis.__pinkSidebarOn ?? true, sessions: process.env.PINK_MUX_CHILD !== "1" });
	const bars = () => {
		const usage = ctx.getContextUsage?.();
		return { version, folder: tilde(ctx.cwd), branch: state.branch, agent: PINK.agent, model: externalModel() ?? ctx.model?.id, context: usage ? { tokens: usage.tokens, percent: usage.percent, window: usage.contextWindow } : undefined };
	};
	globalThis.__pinkFrame = {
		// clique na coluna SESSÕES: linha 0 título, 1 em branco, depois as sessões e "+ Nova sessão"
		mouse: live((slot, event) => {
			if (event?.type !== "click" || event.button !== "left") return undefined;
			if (slot === "right") {
				const hits = PINK.rightHits;
				const own = Object.keys(hits).find((key) => key.startsWith("own:") && hits[key] === event.y);
				const sub = Object.keys(hits).find((key) => key.startsWith("sub:") && hits[key] === event.y);
				// agente meu trabalhando agora como subagente: o clique mostra o trabalho dele, não uma conversa vazia (owner 2026-11-29)
				const mine = own ? String(PINK.own?.[Number(own.slice(4))]?.name ?? "").toLowerCase() : "";
				const working = mine ? PINK.rightAgents?.find((item) => item.live && (!item.mark || item.mark === "●") && String(item.agent ?? "").toLowerCase() === mine) : undefined;
				const live = working?.live ?? (sub ? PINK.rightAgents?.[Number(sub.slice(4))]?.live : undefined);
				const direct = globalThis.__pinkAgentClick;
				if (live) {
					// ctx velho rejeita calado (owner 2026-12-07: o clique não abria nada): tenta com o ctx desta tela, depois o comando
					const command = () => runCommand(`/acompanhar ${live.id} ${live.index}`);
					const again = () => (direct?.watchIn ? Promise.resolve().then(() => direct.watchIn(ctx, live.id, live.index)).then((ok) => ok === false && command(), command) : command());
					if (direct?.watch) Promise.resolve().then(() => direct.watch(live.id, live.index)).then((ok) => ok === false && again(), again).catch(() => {});
					else command();
					return { handled: true };
				}
				// trabalhando em segundo plano (sem passos ao vivo): não abre sessão vazia; mostra o que há (owner 2026-12-08)
					const busy = mine ? PINK.rightAgents?.find((item) => (!item.mark || item.mark === "●") && String(item.agent ?? "").toLowerCase() === mine) : undefined;
					if (busy) {
						const task = String(busy.task ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
						const since = busy.clock ?? elapsedLabel(Date.now() - busy.started);
						ctx.ui.notify?.(t(`${busy.agent} está trabalhando há ${since}: ${task || "sem descrição"}. Em segundo plano não há passos ao vivo; o resultado chega aqui quando ele terminar (/subagentes lista ou cancela).`, `${busy.agent} está trabajando desde hace ${since}: ${task || "sin descripción"}. En segundo plano no hay pasos en vivo; el resultado llega aquí al terminar (/subagentes lista o cancela).`, `${busy.agent} has been working for ${since}: ${task || "no description"}. Background work has no live steps; the result arrives here when it finishes (/subagentes lists or cancels).`), "info");
						return { handled: true };
					}
					if (event.y === hits.mcp) PINK.mcpOpen = !PINK.mcpOpen;
				else if (event.y === hits.own) PINK.ownOpen = !PINK.ownOpen;
				else if (own) {
					const slug = PINK.own?.[Number(own.slice(4))]?.slug ?? "";
					if (direct?.open && slug) Promise.resolve().then(() => direct.open(slug)).catch(() => runCommand(`/meus-agentes abrir ${slug}`)).catch(() => {});
					else runCommand(`/meus-agentes abrir ${slug}`);
				}
				else if (event.y === hits.ownAdd) runCommand("/meus-agentes novo");
				else return undefined;
				PINK.thoth.redraw?.();
				return { handled: true };
			}
			if (slot !== "left") return undefined;
			const shown = shownSessions(Math.max(1, rows() - 2 * barRows(rows())));
			const index = event.y - 2;
			if (index >= 0 && index < shown.length) runCommand(`/session-open ${shown[index].path}`);
			else if (index === shown.length) runCommand("/new");
			else return undefined;
			return { handled: true };
		}, undefined),
		visible: live((slot, viewport) => {
			if (slot === "top" || slot === "bottom") return true;
			const on = Boolean(columns(viewport.width)[slot]);
			if (slot === "right") globalThis.__pinkRightOn = on; // com a lateral, os subagentes saem de baixo da caixa de texto
			return on;
		}, false),
		render: live((slot, width) => {
			const theme = ctx.ui.theme;
			const height = Math.max(1, rows() - 2 * barRows(rows()));
			if (slot === "top") return topBar({ theme, width, rows: rows(), data: bars() });
			if (slot === "bottom") return bottomBar({ theme, width, rows: rows(), data: bars() });
			if (slot === "left") {
				const current = ctx.sessionManager?.getSessionFile?.();
				const title = ctx.sessionManager?.getSessionName?.() || sessionStats(ctx.sessionManager?.getEntries?.()).title || t("Sessão atual", "Sesión actual", "Current session");
				const listed = state.sessions.map((item) => ({ title: item.name || item.firstMessage, current: item.path === current, when: relativeTime(item.modified) }));
				const sessions = listed.some((item) => item.current) ? listed : [{ title, current: true, when: relativeTime(Date.now()) }, ...listed];
				return leftColumn({ theme, width: LEFT_WIDTH, height, data: { sessions, tools: (pink.getActiveTools?.() ?? []).length } });
			}
			const mcp = globalThis.__pinkMcp?.();
			PINK.own = globalThis.__pinkOwnAgents?.(); // pink-equipe; sem ele a seção não aparece
			PINK.thothOn = thothConfigured(mcp);
			startQuota();
			if (PINK.thothOn) startThoth();
			const stats = sessionStats(ctx.sessionManager?.getEntries?.());
			const total = stats.models.reduce((sum, item) => ({ input: sum.input + item.input, output: sum.output + item.output }), { input: 0, output: 0 });
			const branch = ctx.sessionManager?.getBranch?.() ?? [];
			const external = globalThis.__pinkAgentPanel?.(branch);  // com /agente, SESSÃO é a dele, não a do modelo do Pink
			const used = external ?? { ...total, cost: stats.cost, models: stats.models.map((item) => item.model).filter((model) => model && model !== "?") };
			return rightColumn({ theme, width: RIGHT_WIDTH, height, data: { input: used.input, output: used.output, cost: used.cost, models: used.models, agent: external?.name, unreported: Boolean(external?.answered && !external.input && !external.output), project: PINK.thothOn ? project : "", context: bars().context, todos: PINK.todos, thoth: PINK.thothOn ? PINK.thoth.data : { ad: true }, plan: PINK.plan.data, mcp, mcpOpen: PINK.mcpOpen, own: PINK.own, ownOpen: PINK.ownOpen, hits: (PINK.rightHits = {}), changes: changesFromBranch([...branch, ...(external?.pending ?? [])], PINK.created), agents: (PINK.rightAgents = [...runningSubagents(PINK.subagents, globalThis.__pinkSubagentJobs), ...(PINK.thothOn ? dagAgentsCached(ctx.cwd) : []), ...(globalThis.__pinkAgentChildren ?? [])]) } });
		}, []),
	};
	// tarefas sobre a caixa de digitar quando a coluna da direita não cabe (com ela, as tarefas aparecem no PLANO)
	ctx.ui.setWidget?.("pink-tarefas", (tui, theme) => ({
		// no teto: em janela estreita a lista inteira empurrava as perguntas do agente para fora da tela (owner 2026-11-20)
		render: live((width) => (!PINK.todos.some((item) => item.status === "pending" || item.status === "in_progress") || columns(tui.terminal?.columns ?? width).right ? [] : todoLines({ theme, todos: PINK.todos, width, max: Math.max(3, Math.floor((tui.terminal?.rows ?? 24) / 5)) })), []),
		invalidate() {},
	}));
	ctx.ui.setFooter((tui, theme) => {
		state.tui = tui;
		return {
			render: live((width) => {
				if (framed()) return []; // na tela cheia, o rodapé é o da moldura (largura toda, sob as colunas)
				const usage = ctx.getContextUsage?.();
				const window = usage?.contextWindow ?? ctx.model?.contextWindow;
				const used = usage && usage.percent !== null && window ? `${Math.round(usage.percent)}%/${Math.round(window / 1000)}k` : "";
				const left = theme.fg("muted", ` ${tilde(ctx.cwd)}${state.branch ? ` (${state.branch})` : ""}`);
				const right = `${theme.fg("muted", t("ctrl+t pensamento", "ctrl+t razonamiento", "ctrl+t thinking"))}${theme.fg("dim", `   ${used ? `ctx ${used}   ` : ""}pink ${version} `)}`;
				return [footerLine({ theme, width, left, right })];
			}, []),
			invalidate() {},
		};
	});
	return state;
}

// horário relativo da coluna SESSÕES: hoje "14:32", ontem "ontem", até uma semana "3d", depois "28/10"
export function relativeTime(when, now = new Date()) {
	const date = new Date(when);
	if (Number.isNaN(date.getTime())) return "";
	const day = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
	const days = Math.round((day(now) - day(date)) / 86400000);
	const two = (n) => String(n).padStart(2, "0");
	if (days <= 0) return `${two(date.getHours())}:${two(date.getMinutes())}`;
	if (days === 1) return "ontem";
	if (days < 7) return `${days}d`;
	return `${two(date.getDate())}/${two(date.getMonth() + 1)}`;
}

// título automático: a primeira mensagem do usuário com mais de 3 palavras (as sessões ficavam todas "oi")
export function autoTitle(entries, max = 50) {
	for (const entry of entries ?? []) {
		if (!isAsk(entry)) continue;
		const message = entry.message;
		const content = entry.type === "custom_message" ? entry.details?.text : Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join(" ") : message.content;
		const text = String(content ?? "").replace(/\s+/g, " ").trim();
		if (text.startsWith("/") || text.split(" ").length <= 3) continue;
		return text.length > max ? `${text.slice(0, max - 1)}…` : text;
	}
	return "";
}

// "Apagar sessão" nunca apaga (regra do owner): move o arquivo para <pasta das sessões>/.trash/, que o Pink não lista
export function trashSession(file, current, { fs, path, now = Date.now() }) {
	if (!file) return { ok: false, reason: t("sessão sem arquivo", "sesión sin archivo", "session has no file") };
	if (current && path.resolve(file).toLowerCase() === path.resolve(current).toLowerCase()) return { ok: false, reason: t("é a sessão atual: troque de sessão antes de apagar", "es la sesión actual: cambia de sesión antes de borrar", "it is the current session: switch sessions before deleting") };
	const dir = path.join(path.dirname(file), ".trash");
	fs.mkdirSync(dir, { recursive: true });
	let target = path.join(dir, path.basename(file));
	if (fs.existsSync(target)) target = path.join(dir, `${now}-${path.basename(file)}`);
	fs.renameSync(file, target);
	return { ok: true, target };
}

// ferramentas e pensamento compactos, como no OpenCode (owner 2026-10-29): uma linha cinza por bloco; ctrl+o (ferramentas)
// e ctrl+t (pensamento) expandem para a visão completa do Pink, com o diff do edit
const shorten = (text, max) => {
	const value = String(text ?? "").replace(/\s+/g, " ").trim();
	return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

export function diffStats(patch) {
	let add = 0;
	let del = 0;
	for (const line of String(patch ?? "").split("\n")) {
		if (line.startsWith("+") && !line.startsWith("+++")) add += 1;
		else if (line.startsWith("-") && !line.startsWith("---")) del += 1;
	}
	return { add, del };
}

// diff aberto como no Claude Code (owner 2026-11-20, card 1dfwh7kg4g2): número da linha, fundo vermelho no que saiu e
// verde no que entrou; linha longa quebra com o recuo do número. `diff` no formato do edit ("+12 texto", "-12 texto",
// " 12 texto", "   ..."); `max` linhas de diff, o resto vira "+N linhas (ctrl+o)"
// CJK e emoji ocupam 2 colunas; o diff é o primeiro lugar que desenha texto arbitrário de arquivo (Argus 2026-11-20)
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const cols = (ch) => (WIDE.test(ch) ? 2 : 1);
// controles (ESC, \r, NUL, U+2028...) do arquivo não chegam ao terminal: viram "·"
const clean = (text) => text.replace(/\t/g, "   ").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, "·");

export function diffBlock({ theme, diff, width, max = Infinity }) {
	const rows = String(diff ?? "").replace(/\r/g, "").split("\n").filter((line) => line !== "");
	const parsed = rows.map((line) => line.match(/^([+\- ])(\s*\d*)\s(.*)$/));
	const numWidth = Math.max(1, ...parsed.map((match) => (match ? match[2].trim().length : 0)));
	const room = Math.max(4, width - numWidth - 3);
	const paint = { "+": (text) => (theme.bg ? theme.bg("toolSuccessBg", text) : theme.fg("success", text)), "-": (text) => (theme.bg ? theme.bg("toolErrorBg", text) : theme.fg("error", text)) };
	const out = [];
	const shown = rows.slice(0, max);
	shown.forEach((line, index) => {
		const match = parsed[index];
		if (!match) return void out.push(fit(theme.fg("dim", " ".repeat(numWidth + 1) + clean(line.trim())), width));
		const [, sign, num, content] = match;
		const pieces = [];
		let piece = "", used = 0;
		for (const ch of clean(content)) {
			if (used + cols(ch) > room) pieces.push([piece, used]), (piece = ""), (used = 0);
			piece += ch;
			used += cols(ch);
		}
		pieces.push([piece, used]);
		pieces.forEach(([piece, used], part) => {
			const head = `${part === 0 ? num.trim().padStart(numWidth) : " ".repeat(numWidth)} ${part === 0 && sign !== " " ? sign : " "} `;
			const text = head + piece + " ".repeat(Math.max(0, width - numWidth - 3 - used));
			out.push(paint[sign] ? paint[sign](text) : theme.fg("toolDiffContext", text));
		});
	});
	if (rows.length > shown.length) out.push(fit(theme.fg("dim", `${" ".repeat(numWidth + 1)}… +${rows.length - shown.length} ${t("linhas", "líneas", "lines")} (ctrl+o)`), width));
	return out;
}

// o write vira um diff só de linhas novas (o arquivo inteiro entrou)
// só as `max` primeiras linhas viram diff (arquivo de MBs não é montado inteiro); o resto entra como "+N linhas"
export function writeDiff(content, max = 40) {
	if (typeof content !== "string") return "";
	const all = content.replace(/\r/g, "").replace(/\n$/, "");
	const head = all.split("\n", max);
	const rest = (all.match(/\n/g)?.length ?? 0) + 1 - head.length;
	return [...head.map((line, index) => `+${index + 1} ${line}`), ...(rest > 0 ? [`   … +${rest} ${t("linhas", "líneas", "lines")} (ctrl+o)`] : [])].join("\n");
}

export function toolSummary(name, args = {}, result) {
	const file = (value) => String(value ?? "").replace(/\\/g, "/");
	if (name === "read") return `${t("Leu", "Leyó", "Read")} ${file(args.path)}`;
	if (name === "write") return `${t("Escreveu", "Escribió", "Wrote")} ${file(args.path)}${typeof args.content === "string" ? ` · ${args.content.split("\n").length} ${t("linhas", "líneas", "lines")}` : ""}`;
	if (name === "edit") {
		const patch = result?.details?.patch ?? result?.details?.diff;
		const stats = patch ? diffStats(patch) : undefined;
		return `${t("Editou", "Editó", "Edited")} ${file(args.path)}${stats ? ` +${stats.add} −${stats.del}` : ""}`;
	}
	if (name === "bash" || name === "powershell") return `${t("Rodou", "Ejecutó", "Ran")}: ${shorten(args.command, 60)}`;
	if (name === "grep") return `${t("Buscou", "Buscó", "Searched")} "${shorten(args.pattern, 40)}"`;
	if (name === "find") return `${t("Procurou", "Buscó", "Looked for")} ${shorten(args.pattern ?? args.path, 40)}`;
	if (name === "ls") return `${t("Listou", "Listó", "Listed")} ${file(args.path ?? ".")}`;
	if (name === "todowrite") {
		const todos = normalizeTodos(args.todos);
		return `${t("Plano", "Plan", "Plan")} · ${todos.filter((item) => item.status === "completed").length}/${todos.length}`;
	}
	return name;
}

// chamadas seguidas sem texto do modelo no meio viram uma linha só, como no Claude Code ("Rodou 3 comandos, leu 2 arquivos");
// edit, write e o plano ficam de fora: cada um tem a própria linha (e o diff)
const GROUP_SKIP = new Set(["edit", "write", "todowrite", "subagent"]);
export function toolGroups(entries) {
	const groups = new Map();
	let group;
	for (const entry of entries ?? []) {
		const message = entry?.type === "message" ? entry.message : undefined;
		if (!message) continue;
		if (message.role === "toolResult") {
			const call = groups.get(message.toolCallId)?.calls.find((item) => item.id === message.toolCallId);
			if (call) Object.assign(call, { done: true, isError: Boolean(message.isError) });
			continue;
		}
		if (message.role !== "assistant") {
			group = undefined;
			continue;
		}
		for (const part of Array.isArray(message.content) ? message.content : []) {
			if (part?.type === "text" && part.text?.trim()) group = undefined;
			else if (part?.type === "toolCall") {
				if (GROUP_SKIP.has(part.name)) {
					group = undefined;
					continue;
				}
				group ??= { calls: [] };
				group.calls.push({ id: part.id, name: part.name, done: false, isError: false });
				groups.set(part.id, group);
			}
		}
	}
	return groups;
}

const groupKind = (name) => (name === "bash" || name === "powershell" ? "cmd" : name === "read" ? "read" : name === "grep" || name === "find" ? "search" : name === "ls" ? "ls" : name === "tela" ? "tela" : String(name).startsWith("web") ? "web" : "tool");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const GROUP_LABEL = {
	cmd: (n) => t(`rodou ${plural(n, "comando", "comandos")}`, `ejecutó ${plural(n, "comando", "comandos")}`, `ran ${plural(n, "shell command", "shell commands")}`),
	read: (n) => t(`leu ${plural(n, "arquivo", "arquivos")}`, `leyó ${plural(n, "archivo", "archivos")}`, `read ${plural(n, "file", "files")}`),
	search: (n) => t(`buscou ${plural(n, "padrão", "padrões")}`, `buscó ${plural(n, "patrón", "patrones")}`, `searched for ${plural(n, "pattern", "patterns")}`),
	ls: (n) => t(`listou ${plural(n, "pasta", "pastas")}`, `listó ${plural(n, "carpeta", "carpetas")}`, `listed ${plural(n, "folder", "folders")}`),
	web: (n) => t(`consultou ${plural(n, "página", "páginas")}`, `consultó ${plural(n, "página", "páginas")}`, `fetched ${plural(n, "page", "pages")}`),
	tela: (n) => t(`usou a tela (${plural(n, "ação", "ações")})`, `usó la pantalla (${plural(n, "acción", "acciones")})`, `used the screen (${plural(n, "action", "actions")})`),
	tool: (n) => t(`usou ${plural(n, "ferramenta", "ferramentas")}`, `usó ${plural(n, "herramienta", "herramientas")}`, `used ${plural(n, "tool", "tools")}`),
};
export function groupSummary(calls) {
	const counts = new Map();
	for (const call of calls) counts.set(groupKind(call.name), (counts.get(groupKind(call.name)) ?? 0) + 1);
	const text = [...counts].map(([kind, n]) => GROUP_LABEL[kind](n)).join(", ");
	const failed = calls.filter((call) => call.isError).length;
	return { text: text.charAt(0).toUpperCase() + text.slice(1), failed: failed ? ` · ${failed} ${failed === 1 ? t("falhou", "falló", "failed") : t("falharam", "fallaron", "failed")}` : "", running: calls.some((call) => !call.done) };
}

// o grupo da chamada, recalculado só quando a sessão cresce (o desenho pede a cada quadro)
function groupOf(id) {
	const session = PINK.session;
	if (!id || !session?.getBranch) return undefined;
	const key = `${session.getLeafId?.()}:${session.getEntryCount?.()}`;
	if (PINK.groups?.session !== session || PINK.groups.key !== key) PINK.groups = { session, key, map: toolGroups(session.getBranch()) };
	return PINK.groups.map.get(id);
}

// lançamento de subagentes nos modelos do Pink, no mesmo formato do /agente: nome e tarefa de cada um (owner 2026-11-28)
export function subagentLaunch(args, theme, pad, width) {
	const list = (Array.isArray(args?.tasks) ? args.tasks : Array.isArray(args?.chain) ? args.chain : [args]).filter((item) => item?.agent);
	if (!list.length) return [];
	const flat = (text) => String(text ?? "").replace(/\{previous\}/g, "").replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
	const head = list.length === 1 ? t("1 subagente lançado", "1 subagente lanzado", "1 subagent launched") : `${list.length} ${t("subagentes lançados", "subagentes lanzados", "subagents launched")}`;
	const margin = " ".repeat(pad);
	return [`${margin}${theme.fg("success", "●")} ${theme.fg("text", head)}${args.background ? theme.fg("dim", t(" em segundo plano", " en segundo plano", " in the background")) : ""}`, ...list.map((item, index) => `${margin}  ${theme.fg("muted", index === list.length - 1 ? "└" : "├")} ${theme.fg("text", flat(item.agent))}${flat(item.task) ? theme.fg("muted", ` (${flat(item.task)})`) : ""}`)].map((row) => fit(row, width));
}

// o resultado fica preso ao comando com ⎿ (owner 2026-11-28): as últimas linhas; o resto vira "… N linhas ocultas (ctrl+o)"
export const TAIL_LINES = 3;
export function outputTail(text, max = TAIL_LINES) {
	const all = String(text ?? "").split("\n").map((row) => cleanLine(row)).filter(Boolean);
	return { lines: all.slice(-max), hidden: Math.max(0, all.length - max) };
}
export function tailRows(theme, tail, { width, pad = 0, error = false, hint = " (ctrl+o)" }) {
	if (!tail?.lines?.length) return [];
	const margin = " ".repeat(pad + 2);
	const rows = [...(tail.hidden ? [theme.fg("dim", `… ${tail.hidden} ${tail.hidden === 1 ? t("linha oculta", "línea oculta", "hidden line") : t("linhas ocultas", "líneas ocultas", "hidden lines")}${hint}`)] : []), ...tail.lines.map((row) => theme.fg(error ? "error" : "dim", row))];
	return rows.map((row, i) => fit(`${margin}${i ? "  " : theme.fg("dim", "⎿ ")}${row}`, width));
}

// pedido de permissão com moldura (só ele: a conversa segue sem caixas); amarelo é "esperando você"
export function framedAsk(title, body, width = Math.min(90, (process.stdout.columns || 80) - 6)) {
	const inner = Math.max(20, width - 4);
	const wrap = (text) => String(text).split("\n").flatMap((row) => row.replace(/\s+$/, "").match(new RegExp(`.{1,${inner}}`, "g")) ?? [""]);
	const edge = (text) => paint(250, 204, 21, text);
	const head = `─ ${String(title).slice(0, inner - 2)} `;
	return [edge(`╭${head}${"─".repeat(Math.max(0, inner + 2 - head.length))}╮`),
		...wrap(body).map((row) => `${edge("│")} ${row}${" ".repeat(Math.max(0, inner - [...row].length))} ${edge("│")}`),
		edge(`╰${"─".repeat(inner + 2)}╯`)].join("\n");
}

export function compactToolRenderer(toolName, next) {
	const base = next?.();
	const empty = { render: () => [], invalidate() {} };
	const line = (theme, pad, text, extra = "") => ({ render: (width) => [fit(`${" ".repeat(pad)}${theme.fg("muted", `→ ${text}`)}${extra}`, width)], invalidate() {} });
	// em grupo, só a primeira chamada desenha (a linha do grupo); as outras somem; sozinha, a linha detalhada de sempre
	const grouped = (theme, pad, id, single) => (GROUP_SKIP.has(toolName) ? single : {
		render: (width) => {
			const group = groupOf(id);
			if (!group || group.calls.length < 2) return single.render(width);
			if (group.calls[0].id !== id) return [];
			const sum = groupSummary(group.calls);
			return [fit(`${" ".repeat(pad)}${theme.fg("muted", `→ ${sum.text}`)}${sum.running ? theme.fg("dim", " …") : ""}${sum.failed ? theme.fg("error", sum.failed) : ""}`, width)];
		},
		invalidate: () => single.invalidate?.(),
	});
	// expandido: a visão do Pink; as do Pink com moldura própria ("default") ganham só o recuo, já que esta é "self"
	const wrap = (component, pad) => (!component || base?.renderShell === "self" ? component : {
		render: (width) => component.render(Math.max(1, width - 2 * pad)).map((row) => " ".repeat(pad) + row),
		invalidate: () => component.invalidate?.(),
		handleMouse: (event) => component.handleMouse?.(event),
	});
	const output = (result, theme, pad) => ({
		render: (width) => (result?.content ?? []).filter((part) => part?.type === "text").flatMap((part) => String(part.text).split("\n")).map((row) => fit(" ".repeat(pad) + theme.fg("toolOutput", row), width)),
		invalidate() {},
	});
	return {
		renderShell: "self",
		renderCall(args, theme, context) {
			if (context.expanded) return wrap(base?.renderCall?.(args, theme, context) ?? line(theme, 0, `${toolName} ${shorten(JSON.stringify(args ?? {}), 80)}`), context.outputPad);
			if (toolName === "subagent") return { render: (width) => subagentLaunch(args, theme, context.outputPad, width), invalidate() {} };
			return context.isPartial ? grouped(theme, context.outputPad, context.toolCallId, line(theme, context.outputPad, toolSummary(toolName, args ?? {}), theme.fg("dim", " …"))) : empty;
		},
		renderResult(result, options, theme, context) {
			if (options.expanded) return wrap(base?.renderResult?.(result, options, theme, context) ?? output(result, theme, 0), context.outputPad);
			if (options.isPartial) return empty;
			const time = context.durationMs >= 100 ? theme.fg("dim", ` · ${(context.durationMs / 1000).toFixed(1)}s`) : "";
			const shellText = (result?.content ?? []).filter((part) => part?.type === "text").map((part) => part.text).join("\n");
			const failed = context.isError || ((toolName === "bash" || toolName === "powershell") && exitFailed(shellText));
			const summary = line(theme, context.outputPad, toolSummary(toolName, context.args ?? {}, result), `${time}${failed ? theme.fg("error", t(" · erro", " · error", " · error")) : ""}`);
			// edit e write: o diff fica aberto sob a linha (como no Claude Code); o write mostra as primeiras 40 linhas
			const diff = context.isError ? "" : toolName === "edit" ? result?.details?.diff : toolName === "write" ? writeDiff(context.args?.content) : "";
			if (!diff) {
				// comando e ferramenta com erro mostram o fim da saída; em grupo segue uma linha só
				const shell = toolName === "bash" || toolName === "powershell";
				const text = shell || context.isError ? (result?.content ?? []).filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
				const tail = outputTail(text);
				return grouped(theme, context.outputPad, context.toolCallId, !tail.lines.length ? summary : {
					render: (width) => [...summary.render(width), ...tailRows(theme, tail, { width, pad: context.outputPad, error: failed })],
					invalidate() {},
				});
			}
			const cache = new Map();
			const pad2 = context.outputPad + 2;
			return {
				render: (width) => {
					if (!cache.has(width)) cache.set(width, [...summary.render(width), ...diffBlock({ theme, diff, width: Math.max(8, width - pad2), max: 200 }).map((row, i) => (i ? " ".repeat(pad2) : `${" ".repeat(context.outputPad)}${theme.fg("dim", "⎿ ")}`) + row)]);
					return cache.get(width);
				},
				invalidate: () => cache.clear(),
			};
		},
	};
}

// texto de fora na tela: uma linha só, sem sequências de terminal nem caracteres de controle
export const cleanLine = (text) => String(text ?? "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\u0000-\u001f\u007f-\u009f]|\p{Cf}/gu, " ").replace(/\s+/g, " ").trim();
export const tailLine = (text, room) => { const line = cleanLine(text); return line.length > room ? `…${line.slice(1 - room)}` : line; };
export function thinkingNow(text, room) {
	const line = tailLine(text, Math.max(10, room));
	return [t("∴ Pensando…", "∴ Pensando…", "∴ Thinking…"), ...(line ? [`  ${line}`] : [])];
}

export function thinkingLabel(ms) {
	return `+ ${t("Pensou", "Pensó", "Thought")}${ms > 0 ? ` · ${(ms / 1000).toFixed(1)}s` : ""}`;
}

export const LANGUAGE_PROMPT = `\n\n# Idioma (Pink)\nResponda no idioma em que o usuário escreve. Quando não der para saber (mensagem curta, só código), responda ${t("em português do Brasil", "en español", "in English")}.`;

// rodapé de cada resposta, como o do OpenCode: "Pink · thoth · 20.5s · 45.6 tok/s" (tempo e velocidade só quando medidos)
// modelo de agente externo: o apelido e o ID completo do mesmo modelo mostram o mesmo nome ("sonnet" e "claude-sonnet-5-5" -> "sonnet")
export function externalModelName(id) {
	if (!id) return undefined;
	const name = shortModel(id);
	return name.match(/^claude-(opus|sonnet|haiku)(?![a-z])/i)?.[1].toLowerCase() ?? name;
}

export function shortModel(id) {
	return String(id ?? "").split("/").at(-1).replace(/-\d{8}$/, "");
}

// tempo e tokens do pedido inteiro (todos os passos), como o Claude Code: "6m 44s · ↓ 6.4k tokens" (card 1dfwh7kffjy)
export function elapsedLabel(ms) {
	const s = Math.max(0, Math.floor((ms || 0) / 1000));
	const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
	return h ? `${h}h ${m}m ${r}s` : m ? `${m}m ${r}s` : `${r}s`;
}

export function tokenLabel(n) {
	const v = Math.max(0, Math.round(n || 0));
	const short = (x) => x.toFixed(1).replace(/\.0$/, "");
	return v < 1000 ? String(v) : v < 999950 ? `${short(v / 1000)}k` : `${short(v / 1e6)}M`;
}

export const runLabel = ({ ms, output }) => `${elapsedLabel(ms)} · ↓ ${tokenLabel(output)} tokens`;
// "Trabalhando… (6s · ↓ 306 tokens)", como o "Thinking… (...)" do Claude Code; o /agente usa o mesmo
export const workingLabel = (run) => `${t("Trabalhando", "Trabajando", "Working")}… (${runLabel(run)})`;
// 3 min sem token novo: avisa (um comando longo, como um build, também cai aqui; por isso "sem resposta", não "travou")
export const STALL_MS = 3 * 60 * 1000;
export const stallNote = (quietMs) => (quietMs >= STALL_MS ? ` · ${t("sem resposta há", "sin respuesta hace", "no output for")} ${elapsedLabel(quietMs).replace(/ \d+s$/, "")} · ${t("esc interrompe", "esc interrumpe", "esc stops")}` : "");

// os provedores só mandam usage.output no fim de cada passo: durante o passo, estima pelo texto que já chegou (~4 caracteres/token)
export function streamedTokens(message) {
	let chars = 0;
	for (const part of Array.isArray(message?.content) ? message.content : []) {
		chars += String(part?.text ?? part?.thinking ?? "").length + (part?.arguments ? JSON.stringify(part.arguments).length : 0);
	}
	return Math.round(chars / 4);
}

// um pedido: soma a saída de cada resposta terminada; a resposta em andamento conta à parte (estimada) até terminar
// shortcut: tokens gastos dentro de ferramentas (usage no toolResult) ficam de fora; somar se alguma ferramenta chamar modelo
export function createRun(now = Date.now) {
	const start = now();
	let done = 0, live = 0, last, stop;
	return {
		live(message) { if (message?.role === "assistant") live = Math.max(message.usage?.output || 0, streamedTokens(message)); },
		add(message) {
			if (message?.role !== "assistant") return;
			done += message.usage?.output || streamedTokens(message);
			live = 0;
			last = message.timestamp;
			stop = message.stopReason;
		},
		get last() { return last; },
		get failed() { return stop === "error"; },
		summary: () => ({ ms: now() - start, output: done + live }),
	};
}

// a nova tentativa automática do Pink (erro do provedor, contexto estourado) é agent_end + agent_start: continua o mesmo pedido
export const RETRY_WINDOW_MS = 120000;
export function continueRun(previous, endedAt, now = Date.now()) {
	return previous?.failed && now - endedAt < RETRY_WINDOW_MS ? previous : undefined;
}

export function assistantFooter({ theme, model, agent, ms, output, run }) {
	const parts = [bold(theme, theme.fg("accent", "Pink"))];
	if (agent === "plan") parts.push(theme.fg("accent", AGENTS.plan.label));
	if (model) parts.push(theme.fg("text", shortModel(model)));
	if (run) return [...parts, theme.fg("muted", runLabel(run))].join(theme.fg("dim", " · "));  // última resposta do pedido
	if (ms > 0) parts.push(theme.fg("muted", `${(ms / 1000).toFixed(1)}s`));
	if (ms >= 250 && output > 0) parts.push(theme.fg("muted", `${(output / (ms / 1000)).toFixed(1)} tok/s`)); // janela curta demais não mede velocidade
	return parts.join(theme.fg("dim", " · "));
}


// estado das funções do OpenCode, compartilhado entre os comandos e a interface
// agentOf: o agente de cada resposta (pelo timestamp da mensagem); created: caminhos que o write criou (não existiam antes)
export const PINK = { agent: "build", permission: ["ask", "all"].includes(globalThis.__pinkPermissionSaved) ? globalThis.__pinkPermissionSaved : "edits", todos: [], snapshots: new Map(), redo: [], agentOf: new Map(), timing: new Map(), runOf: new Map(), run: undefined, runTimer: undefined, lastRun: undefined, lastRunEnd: 0, thinking: new Map(), created: new Set(), thoth: { data: { ok: false, loading: true }, timer: undefined, busy: false, redraw: undefined }, plan: { data: { ok: false, loading: true }, timer: undefined, busy: false }, mcpOpen: false, rightHits: {} };
PINK.subagents = new Map();
PINK.live = new Map();
// /acompanhar (pink-equipe): os que estão rodando agora e os passos de cada um
globalThis.__pinkSubagentRunning = () => runningSubagents(PINK.subagents).filter((item) => item.live);
globalThis.__pinkSubagentLive = (id, index) => PINK.live.get(id)?.[index];

// mensagem do usuário como no Claude Code (patch user-bar): ">" na primeira linha, sem caixa nem fundo; o recuo de 1 do
// Markdown vira o espaço depois do ">"
const BG = /\x1b\[(?:48;(?:2;\d+;\d+;\d+|5;\d+)|49)m/g;
export function userLines(lines, mark = ">") {
	const first = lines.findIndex((row) => String(row).replace(/\x1b\[[0-9;]*m/g, "").trim());
	return lines.map((row, index) => `${index === first ? mark : " "}${String(row).replace(BG, "")}`);
}

// arrastar para copiar (owner 2026-12-10): a seleção da conversa vem da tela como está, com a barra do usuário (▌) e o
// "●" da resposta na primeira coluna, mais o recuo de 1 coluna das linhas seguintes da resposta. Só essa coluna sai;
// "│" de tabela e de árvore fica (a seleção da conversa não pega a lateral: vem do texto da própria conversa).
const MARK = /^[▌●]/;
export function cleanCopy(text) {
	let lines = String(text).split("\n").map((line) => line.replace(/\s+$/, ""));
	const drop = (line) => (MARK.test(line) ? line.slice(line[1] === " " ? 2 : 1) : line.slice(1));
	// a coluna de marcas só existe se todas as linhas depois da primeira começam nela (marca ou o recuo de 1 espaço)
	const rest = lines.slice(1).filter(Boolean);
	if (rest.length && rest.every((line) => MARK.test(line) || line[0] === " ")) {
		// a primeira linha pode começar no meio do texto: só perde a coluna se começa numa marca ou no recuo
		lines = lines.map((line, index) => (line && (index > 0 || MARK.test(line) || line[0] === " ") ? drop(line) : line));
	} else if (MARK.test(lines[0])) lines[0] = drop(lines[0]);
	while (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
	return lines.join("\n");
}
globalThis.__pinkCopyText = cleanCopy;

// mensagem do usuário: a barra em cada linha, fundo preservado (o patch user-bar já estreitou o texto em 1 coluna)
export function userBarLines(lines, bar = BAR) {
	return lines.map((row) => `${bar}${row}`);
}

// "●" na primeira linha de cada texto da resposta, como no Claude Code (patch assistant-bullet); o resto recua junto
export function bulleted(inner) {
	return { render: (width) => userLines(inner.render(Math.max(1, width - 1)), "●"), invalidate: () => inner.invalidate?.() };
}

// "+ Pensou" some na resposta que só chama ferramenta (sem texto): a linha do grupo já diz o que aconteceu
export function skipThinking(message) {
	const content = Array.isArray(message?.content) ? message.content : [];
	return content.some((part) => part?.type === "toolCall") && !content.some((part) => part?.type === "text" && part.text?.trim());
}

function userText(entry) {
	if (entry?.type === "custom_message") return String(entry.details?.text ?? "");
	const content = entry?.message?.content;
	return Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : String(content ?? "");
}

async function openPalette(pink, ctx) {
	const choice = await ctx.ui.select?.(t("Comandos  (Enter coloca na caixa de digitar)", "Comandos  (Enter lo pone en la caja de escribir)", "Commands  (Enter puts it in the input box)"), paletteItems(pink.getCommands?.() ?? []));
	if (choice) ctx.ui.setEditorText?.(choice.split("  ")[0]);
}

function switchAgent(ctx, next = PINK.agent === "build" ? "plan" : "build") {
	PINK.agent = next;
	ctx.ui?.notify?.(next === "plan" ? t("Agente Plano: só leitura (tab volta ao Build)", "Agente Plan: solo lectura (tab vuelve a Build)", "Plan agent: read-only (tab goes back to Build)") : t("Agente Build: edita e roda comandos", "Agente Build: edita y ejecuta comandos", "Build agent: edits and runs commands"), "info");
}

// modo de permissão (card 1dfwh7kfzfg), alt+m roda: pergunta tudo → aceita edições → plano. Não usa tab (Build/Plano) nem
// shift+tab (pensamento). O pink-permissions lê o modo por globalThis.__pinkPermissionMode na hora de cada ferramenta.
export const MODES = { ask: t("Pergunta tudo: confirma cada edição e comando", "Pregunta todo: confirma cada edición y comando", "Ask everything: confirms every edit and command"), edits: t("Aceita edições: só confirma o perigoso (padrão)", "Acepta ediciones: solo confirma lo peligroso (predeterminado)", "Accept edits: only confirms risky actions (default)"), plan: t("Plano: só leitura", "Plan: solo lectura", "Plan: read-only"), all: t("Permitir tudo: não pergunta nada; só as suas regras deny valem", "Permitir todo: no pregunta nada; solo valen tus reglas deny", "Allow everything: never asks; only your deny rules apply") };
export const currentMode = () => (PINK.agent === "plan" ? "plan" : PINK.permission);
// "tudo" fica fora do alt+m: só entra de propósito, por /modo tudo ou /permissoes, e com confirmação
export const nextMode = (mode = currentMode()) => ({ ask: "edits", edits: "plan", plan: "ask", all: "edits" })[mode] ?? "edits";
export async function setMode(ctx, mode) {
	if (!MODES[mode]) return;
	if (mode === "plan") return switchAgent(ctx, "plan");
	if (mode === "all" && currentMode() !== "all" && ctx.ui?.confirm && !(await ctx.ui.confirm(t("Permitir tudo?", "¿Permitir todo?", "Allow everything?"), t("O agente edita e roda comandos sem perguntar, inclusive os destrutivos (apagar pastas, push forçado) e os arquivos protegidos (segredos e .git). Os agentes do /agente também. Vale até fechar o Pink ou trocar o modo.", "El agente edita y ejecuta comandos sin preguntar, incluso los destructivos (borrar carpetas, push forzado) y los archivos protegidos (secretos y .git). Los agentes de /agente también. Vale hasta cerrar Pink o cambiar el modo.", "The agent edits and runs commands without asking, including destructive ones (deleting folders, forced push) and protected files (secrets and .git). /agente agents too. Lasts until Pink closes or the mode changes.")))) return;
	PINK.permission = mode;
	// fora do PINK: o /reload reimporta o módulo e o "pergunta tudo" não pode voltar sozinho ao padrão menos seguro
	globalThis.__pinkPermissionSaved = mode;
	PINK.agent = "build";
	ctx.ui?.notify?.(`${t("Modo", "Modo", "Mode")} ${MODES[mode]} (${t("alt+m troca", "alt+m cambia", "alt+m switches")})`, "info");
}
Object.defineProperty(globalThis, "__pinkPermissionMode", { get: () => currentMode(), configurable: true });
globalThis.__pinkSetMode = setMode; // o /permissoes (pink-permissions) troca o modo por aqui
const MODE_ARGS = { perguntar: "ask", preguntar: "ask", ask: "ask", editar: "edits", edit: "edits", plano: "plan", plan: "plan", tudo: "all", todo: "all", all: "all" };

const modeChoices = () => [
	{ value: t("perguntar", "preguntar", "ask"), description: t("pergunta antes de cada ação", "pregunta antes de cada acción", "asks before each action") },
	{ value: t("editar", "editar", "edit"), description: t("aceita edições de arquivo", "acepta ediciones de archivos", "accepts file edits") },
	{ value: t("plano", "plan", "plan"), description: t("só lê e planeja", "solo lee y planifica", "reads and plans only") },
	{ value: t("tudo", "todo", "all"), description: t("permite tudo, sem perguntar", "permite todo, sin preguntar", "allows everything, never asks") },
];

export const INIT_PROMPT = "Analise este repositório e crie o arquivo AGENTS.md na raiz (ou atualize, se já existir, sem perder o que vale). Inclua, de forma concisa: os comandos de build, teste e lint (e como rodar um único teste), a arquitetura em alto nível e as convenções de código que um agente precisa seguir. Não invente o que não estiver no repositório.";

const DELETE_ITEM = t("× Apagar uma sessão…", "× Borrar una sesión…", "× Delete a session…");

async function deleteSession(ctx) {
	const { SessionManager } = await import("@earendil-works/pi-coding-agent");
	const current = ctx.sessionManager?.getSessionFile?.();
	const path = node("node:path");
	const list = (await SessionManager.list(ctx.cwd)).filter((item) => !current || path.resolve(item.path).toLowerCase() !== path.resolve(current).toLowerCase()).sort((a, b) => b.modified - a.modified).slice(0, 40);
	if (!list.length) return void ctx.ui.notify?.(t("Nenhuma outra sessão para apagar (a atual não pode ser apagada)", "No hay otra sesión para borrar (la actual no se puede borrar)", "No other session to delete (the current one cannot be deleted)"), "info");
	const labels = list.map((item, i) => `${i + 1}. ${String(item.name || item.firstMessage || t("(sem título)", "(sin título)", "(untitled)")).replace(/\s+/g, " ").slice(0, 60)}  · ${relativeTime(item.modified)}`);
	const choice = await ctx.ui.select?.(t("Apagar qual sessão? (vai para a lixeira .trash)", "¿Qué sesión borrar? (va a la papelera .trash)", "Which session to delete? (moves it to the .trash bin)"), labels);
	if (!choice) return;
	const item = list[labels.indexOf(choice)];
	if (!(await ctx.ui.confirm?.(t("Apagar sessão?", "¿Borrar sesión?", "Delete session?"), `${choice}\n${t("O arquivo vai para", "El archivo va a", "The file goes to")} ${path.join(path.dirname(item.path), ".trash")} (${t("nada é excluído", "no se borra nada", "nothing is deleted")}).`))) return;
	try {
		const done = trashSession(item.path, current, { fs: node("node:fs"), path });
		ctx.ui.notify?.(done.ok ? t(`Sessão na lixeira: ${done.target}`, `Sesión en la papelera: ${done.target}`, `Session moved to the bin: ${done.target}`) : t(`Não apagada: ${done.reason}`, `No borrada: ${done.reason}`, `Not deleted: ${done.reason}`), done.ok ? "info" : "error");
	} catch (error) {
		ctx.ui.notify?.(t(`Não apagada: ${error?.message ?? error}`, `No borrada: ${error?.message ?? error}`, `Not deleted: ${error?.message ?? error}`), "error");
	}
	PINK.refreshSessions?.();
}

function registerOpenCodeFunctions(pink) {
	const command = (name, description, handler) => pink.registerCommand?.(name, { description, handler: noArgs(`/${name}`, handler) });
	let session;
	pink.on?.("session_start", async (_event, ctx) => { session = ctx; });
	const themeChoices = () => (session?.ui?.getAllThemes?.() ?? []).map((theme) => ({ value: theme.name }));
	command("plan", t("Agente Plano: só lê e planeja, não edita (tab troca)", "Agente Plan: solo lee y planifica, no edita (tab cambia)", "Plan agent: reads and plans, does not edit (tab switches)"), async (_args, ctx) => switchAgent(ctx, "plan"));
	command("build", t("Agente Build: edita e roda comandos (tab troca)", "Agente Build: edita y ejecuta comandos (tab cambia)", "Build agent: edits and runs commands (tab switches)"), async (_args, ctx) => switchAgent(ctx, "build"));
	// sair do Pink (fecha todas as sessões e reabre na próxima vez): o atalho e o comando mandam o sinal OSC 9 para o multiplexador,
	// que pede a confirmação de sempre; fora da faixa de abas não há o que fechar, então só avisa
	const quitAll = (ctx) => {
		if (process.env.PINK_MUX_CHILD === "1" && process.stdout.isTTY) return void process.stdout.write("\x1b]9;pink-quit-all\x07");
		ctx?.ui?.notify?.(t("Sair de todas as sessões só existe no Pink com a faixa de abas.", "Salir de todas las sesiones solo existe en Pink con la barra de pestañas.", "Quitting all sessions only exists in Pink with the tab bar."), "info");
	};
	pink.registerShortcut?.("alt+x", { description: t("Sai do Pink: fecha todas as sessões e reabre na próxima vez", "Sale de Pink: cierra todas las sesiones y las reabre la próxima vez", "Quit Pink: closes all sessions and reopens them next time"), handler: (ctx) => quitAll(ctx) });
	pink.registerCommand?.("sair-do-pink", {
		description: t("Sai do Pink: fecha todas as sessões e reabre na próxima vez (alt+x)", "Sale de Pink: cierra todas las sesiones y las reabre la próxima vez (alt+x)", "Quit Pink: closes all sessions and reopens them next time (alt+x)"),
		handler: noArgs("/sair-do-pink", async (_args, ctx) => quitAll(ctx)),
	});
	pink.registerShortcut?.("alt+m", { description: t("Troca o modo de permissão: pergunta tudo, aceita edições, plano", "Cambia el modo de permisos: pregunta todo, acepta ediciones, plan", "Switches the permission mode: ask everything, accept edits, plan"), handler: (ctx) => setMode(ctx, nextMode()) });
	pink.registerCommand?.("modo", {
		description: t("Modo de permissão: perguntar, editar ou plano (sem nome, troca para o próximo; alt+m)", "Modo de permisos: preguntar, editar o plan (sin nombre, pasa al siguiente; alt+m)", "Permission mode: ask, edit or plan (no name, moves to the next; alt+m)"),
		getArgumentCompletions: completeFrom(modeChoices),
		handler: async (args, ctx) => {
			const name = String(args ?? "").trim().toLowerCase();
			if (name && !MODE_ARGS[name]) return void ctx.ui.notify?.(t("Use /modo perguntar, editar, plano ou tudo", "Usa /modo preguntar, editar, plan o todo", "Use /modo ask, edit, plan or all"), "warning");
			await setMode(ctx, name ? MODE_ARGS[name] : nextMode());
		},
	});
	command("help", t("Paleta de comandos (ctrl+p)", "Paleta de comandos (ctrl+p)", "Command palette (ctrl+p)"), async (_args, ctx) => openPalette(pink, ctx));
	command("details", t("Mostra ou esconde a saída das ferramentas (ctrl+o)", "Muestra u oculta la salida de las herramientas (ctrl+o)", "Show or hide tool output (ctrl+o)"), async (_args, ctx) => ctx.ui.setToolsExpanded?.(!ctx.ui.getToolsExpanded?.()));
	command("init", t("Cria ou atualiza o AGENTS.md do projeto", "Crea o actualiza el AGENTS.md del proyecto", "Create or update the project's AGENTS.md"), async () => pink.sendUserMessage?.(INIT_PROMPT));
	pink.registerCommand?.("efeitos", { description: t("Liga ou desliga animações e cores (fica salvo)", "Enciende o apaga animaciones y colores (queda guardado)", "Turns animations and colors on or off (it is saved)"), getArgumentCompletions: completeFrom(() => Object.keys(EFFECTS).map((value) => ({ value, label: value, description: EFFECTS[value].label }))), handler: async (args, ctx) => {
		const typed = String(args ?? "").trim().toLowerCase();
		const labels = Object.values(EFFECTS).map((item) => item.label);
		const name = EFFECTS[typed] ? typed : Object.keys(EFFECTS)[labels.indexOf(await ctx.ui.select?.(t("Efeitos", "Efectos", "Effects"), labels))];
		if (!name) return;
		ctx.ui.notify?.(saveEffects(name) ? t(`Efeitos: ${EFFECTS[name].label}`, `Efectos: ${EFFECTS[name].label}`, `Effects: ${EFFECTS[name].label}`) : t("Efeitos trocados só nesta sessão (não deu para salvar).", "Efectos cambiados solo en esta sesión (no se pudo guardar).", "Effects changed for this session only (could not save)."), "info");
	} });
	pink.registerCommand?.("themes", { description: t("Escolhe o tema (fica salvo)", "Elige el tema (queda guardado)", "Choose the theme (it is saved)"), getArgumentCompletions: completeFrom(themeChoices), handler: async (args, ctx) => {
		const themes = (ctx.ui.getAllThemes?.() ?? []).map((theme) => theme.name);
		const typed = String(args ?? "").trim();
		if (typed && !themes.includes(typed)) return void unknown(ctx, "/themes", typed, themes.map((value) => ({ value })));
		const name = typed || (await ctx.ui.select?.("Temas", themes));
		if (!name) return;
		const done = ctx.ui.setTheme?.(name);
		if (done?.success && process.env.PINK_THEME_STATE && process.stdout.isTTY) process.stdout.write(themeChoiceSequence(name)); // escolha: o mux grava e os outros filhos aplicam (1.0.100)
			globalThis.__pinkThemeChanged?.();
		if (done?.success && process.env.PINK_THEME_STATE && !themeChoiceSequence(name)) ctx.ui.notify?.(t(`Tema ${name} aplicado só nesta sessão: o nome tem caracteres que as outras sessões não recebem`, `Tema ${name} aplicado solo en esta sesión: el nombre tiene caracteres que las otras sesiones no reciben`, `Theme ${name} applied to this session only: the name has characters the other sessions cannot receive`), "warning");
		ctx.ui.notify?.(done?.success ? t(`Tema ${name}`, `Tema ${name}`, `Theme ${name}`) : t(`Tema ${name} não carregou: ${done?.error ?? "?"}`, `El tema ${name} no se cargó: ${done?.error ?? "?"}`, `Theme ${name} did not load: ${done?.error ?? "?"}`), done?.success ? "info" : "error");
	} });
	command("sessions", t("Lista as sessões desta pasta e troca de sessão", "Lista las sesiones de esta carpeta y cambia de sesión", "Lists this folder's sessions and switches session"), async (_args, ctx) => {
		const { SessionManager } = await import("@earendil-works/pi-coding-agent");
		const list = (await SessionManager.list(ctx.cwd)).sort((a, b) => b.modified - a.modified).slice(0, 40);
		if (!list.length) return void ctx.ui.notify?.(t("Nenhuma sessão salva nesta pasta ainda (ela é salva quando você conversa). /resume mostra as de outras pastas.", "Todavía no hay sesiones guardadas en esta carpeta (se guarda cuando conversas). /resume muestra las de otras carpetas.", "No saved sessions in this folder yet (one is saved when you chat). /resume shows other folders'."), "info");
		const labels = list.map((item, i) => `${i + 1}. ${String(item.name || item.firstMessage || t("(sem título)", "(sin título)", "(untitled)")).replace(/\s+/g, " ").slice(0, 60)}  · ${new Date(item.modified).toLocaleString(t("pt-BR", "es-419", "en-US"))}`);
		const choice = await ctx.ui.select?.(t("Sessões", "Sesiones", "Sessions"), [DELETE_ITEM, ...labels]);
		if (choice === DELETE_ITEM) return void (await deleteSession(ctx));
		if (choice) await ctx.switchSession(list[labels.indexOf(choice)].path);
	});
	pink.registerCommand?.("session-open", { description: t("Abrir uma sessão pelo arquivo (o clique e alt+↑/↓ na coluna SESSÕES usam este)", "Abre una sesión por archivo (el clic y alt+↑/↓ en la columna SESIONES usan este)", "Open a session by file (the click and alt+↑/↓ in the SESSIONS column use this)"), handler: async (args, ctx) => {
		const target = String(args ?? "").trim();
		if (target && node("node:fs").existsSync(target)) return void (await ctx.switchSession(target));
		ctx.ui.notify?.(target ? t(`Sessão não encontrada: ${target}. Use /sessions para escolher na lista.`, `Sesión no encontrada: ${target}. Usa /sessions para elegir de la lista.`, `Session not found: ${target}. Use /sessions to pick from the list.`) : t("/session-open pede o arquivo da sessão. Use /sessions para escolher na lista.", "/session-open pide el archivo de la sesión. Usa /sessions para elegir de la lista.", "/session-open needs the session file. Use /sessions to pick from the list."), "warning");
	} });
	command("delete-session", t("Apagar sessão (vai para a lixeira .trash, com confirmação)", "Borrar sesión (va a la papelera .trash, con confirmación)", "Delete session (moves it to the .trash bin, with confirmation)"), async (_args, ctx) => deleteSession(ctx));
	command("todos", t("Mostra a lista de tarefas do agente", "Muestra la lista de tareas del agente", "Show the agent's task list"), async (_args, ctx) => {
		const lines = PINK.todos.length ? todoLines({ theme: ctx.ui.theme, todos: PINK.todos, width: 100 }) : [t("Sem tarefas nesta sessão (o agente cria a lista quando o pedido tem vários passos)", "Sin tareas en esta sesión (el agente crea la lista cuando el pedido tiene varios pasos)", "No tasks in this session (the agent creates the list when a request has several steps)")];
		ctx.ui.notify?.(lines.join("\n"), "info");
	});
	command("undo", t("Desfaz a última mensagem, as respostas e as mudanças nos arquivos", "Deshace el último mensaje, las respuestas y los cambios en los archivos", "Undo the last message, the responses and the file changes"), async (_args, ctx) => {
		await ctx.waitForIdle?.();
		const user = lastUserEntry(ctx.sessionManager.getBranch());
		if (!user) return void ctx.ui.notify?.(t("Nada para desfazer", "Nada que deshacer", "Nothing to undo"), "info");
		const leaf = ctx.sessionManager.getLeafId();
		const snapshot = PINK.snapshots.get(user.id) ?? (await savedSnapshot(ctx.sessionManager.getEntries?.(), user.id, ctx.cwd));
		if ((await ctx.navigateTree(user.id))?.cancelled) return;
		const restored = snapshot ? await gitRestore(snapshot) : undefined;
		PINK.redo.push({ leaf, files: restored?.now });
		ctx.ui.setEditorText?.(userText(user));
		ctx.ui.notify?.(restored ? t(`Desfeito: conversa e ${restored.changed} arquivo(s). /redo refaz`, `Deshecho: conversación y ${restored.changed} archivo(s). /redo rehace`, `Undone: conversation and ${restored.changed} file(s). /redo redoes`) : t("Desfeito: conversa (arquivos sem ponto salvo: fora do Git ou de antes desta execução do Pink). /redo refaz", "Deshecho: conversación (archivos sin punto guardado: fuera de Git o de antes de esta ejecución de Pink). /redo rehace", "Undone: conversation (files with no saved point: outside Git or from before this Pink run). /redo redoes"), "info");
	});
	command("redo", t("Refaz o que o /undo desfez, com os arquivos", "Rehace lo que deshizo /undo, con los archivos", "Redo what /undo undid, with the files"), async (_args, ctx) => {
		await ctx.waitForIdle?.();
		const item = PINK.redo.pop();
		if (!item) return void ctx.ui.notify?.(t("Nada para refazer", "Nada que rehacer", "Nothing to redo"), "info");
		if (item.leaf && (await ctx.navigateTree(item.leaf))?.cancelled) return void PINK.redo.push(item);
		const restored = item.files ? await gitRestore(item.files) : undefined;
		ctx.ui.setEditorText?.("");
		ctx.ui.notify?.(restored ? t(`Refeito: conversa e ${restored.changed} arquivo(s)`, `Rehecho: conversación y ${restored.changed} archivo(s)`, `Redone: conversation and ${restored.changed} file(s)`) : t("Refeito: conversa", "Rehecho: conversación", "Redone: conversation"), "info");
	});
	// "Trabalhando · 1m 12s · ↓ 3.1k tokens" ao vivo; no fim, o rodapé da última resposta guarda o total do pedido
	// (registrado antes do ponto de restauração: o Pink espera cada gancho, e o git não pode atrasar o relógio)
	pink.on("agent_start", async (_event, ctx) => {
		clearInterval(PINK.runTimer);
		const run = (PINK.run = continueRun(PINK.lastRun, PINK.lastRunEnd) ?? createRun());
		const show = () => {
			try {
				ctx.ui.setWorkingMessage?.(workingLabel(run.summary()));
			} catch {
				clearInterval(PINK.runTimer);  // ctx velho (sessão trocada): para o relógio
			}
		};
		show();
		PINK.runShow = show;  // o message_update também atualiza (tokens), o relógio só o tempo
		PINK.runTimer = setInterval(show, 1000);
		PINK.runTimer.unref?.();
		// uma linha vazia entre o "Trabalhando" e a caixa; o relógio de cima (1 s) redesenha a tela e a lista de baixo junto
		// fábrica, não [""]: a lista vira Text(""), que não desenha nada, e o "Trabalhando" ficava colado (owner 2026-11-25)
		// as etapas (interpretar, mapear, investigar...) vão aqui, embaixo do "Trabalhando"; o spinner do motor já redesenha a tela
		PINK.stages = [{ key: "interpret", count: 1 }];
		clearDone();
		// a etapa atual é a única linha animada e leva o tempo e os tokens: a linha "Trabalhando" do motor sai (owner
		// 2026-11-29); sem o spinner dele ninguém redesenha, então o redesenho vem daqui, a 12 quadros/s
		ctx.ui.setWorkingVisible?.(false);
		clearInterval(PINK.stageTimer);
		PINK.stageTimer = setInterval(() => { try { globalThis.__pinkMicTarget?.redraw?.(); } catch {} }, FRAME_MS);
		PINK.stageTimer.unref?.();
		const status = () => { try { return PINK.run ? runLabel(PINK.run.summary()) : ""; } catch { return ""; } };
		ctx.ui.setWidget?.(ABOVE_BOX, (_tui, theme) => ({ render: (width) => [...stageLines(theme, PINK.stages ?? [], { width, status: status() }), ""], invalidate() {} }), { placement: "aboveEditor" });
		ctx.ui.setWidget?.(BELOW_BOX, (_tui, theme) => ({
			render: (width) => belowBox(theme, width, { agents: [...runningSubagents(PINK.subagents), ...dagAgentsCached(ctx.cwd)], side: globalThis.__pinkRightOn === true }),
			invalidate() {},
		}), { placement: "belowEditor" });
	});
	pink.on("agent_end", async (_event, ctx) => {
		clearInterval(PINK.runTimer);
		clearInterval(PINK.stageTimer);
		ctx.ui.setWorkingVisible?.(true);
		PINK.subagents.clear(); // ferramenta bloqueada ou interrompida não manda tool_result
		ctx.ui.setWorkingMessage?.();
		ctx.ui.setWidget?.(BELOW_BOX, undefined);
		let summary = "";
		try { summary = PINK.run ? runLabel(PINK.run.summary()) : ""; } catch {}
		if (PINK.stages?.length) showDone(ctx.ui, PINK.stages, summary);
		else clearDone(ctx.ui);
		if (PINK.run?.last !== undefined) PINK.runOf.set(PINK.run.last, PINK.run.summary());
		[PINK.lastRun, PINK.lastRunEnd, PINK.run, PINK.runShow] = [PINK.run, Date.now(), undefined, undefined];
	});
	// ponto de restauração dos arquivos antes de cada mensagem (só na TUI, só num repositório Git)
	const restorePoint = async (ctx) => {
		const leaf = ctx?.sessionManager?.getLeafEntry?.();
		if (ctx?.mode !== "tui" || !isAsk(leaf)) return;
		PINK.redo.length = 0;
		const snapshot = await gitSnapshot(ctx.cwd).catch(() => undefined);
		if (!snapshot) return;
		PINK.snapshots.set(leaf.id, snapshot);
		// card 1dfwh7kfmqr: o ponto também vai para a sessão (fora do contexto do modelo); o /undo funciona depois de reabrir
		try { pink.appendEntry?.(UNDO_ENTRY, { entryId: leaf.id, top: snapshot.top, tree: snapshot.tree }); } catch { /* sem gravar: o /undo desta execução ainda vale */ }
	};
	pink.on("agent_start", async (_event, ctx) => restorePoint(ctx));
	pink.events?.on?.("pink:agent_start", (data) => void restorePoint(data?.ctx));
	pink.on("message_start", async (event) => {
		if (event?.message?.role !== "assistant") return;
		PINK.agentOf.set(event.message.timestamp, PINK.agent);
		PINK.timing.set(event.message.timestamp, { start: PINK.turnStart ?? Date.now() });  // do pedido ao fim, como o OpenCode
	});
	pink.on("message_update", async (event) => {
		if (PINK.run) {
			PINK.run.live(event?.message);
			PINK.runShow?.();
		}
		const kind = event?.assistantMessageEvent?.type;
		if (kind === "text_delta" && PINK.stages && PINK.stages.at(-1)?.key !== "answer") PINK.stages = pushStage(PINK.stages, { key: "answer" });
		if (kind !== "thinking_start" && kind !== "thinking_end") return;
		const key = event.message?.timestamp;
		const runs = PINK.thinking.get(key) ?? [];
		if (kind === "thinking_start") runs.push({ start: Date.now() });
		else if (runs.length && runs.at(-1).ms === undefined) runs.at(-1).ms = Date.now() - runs.at(-1).start;
		PINK.thinking.set(key, runs);
	});
	pink.on("after_provider_response", async (event) => {
		globalThis.__pinkLink = classifyLink({ status: event?.status });
	});
	// enquanto compacta (pode levar um tempo e parecia travado; owner 2026-11-29): aviso fixo até terminar ou falhar
	pink.on("session_before_compact", async (event, ctx) => {
		ctx?.ui?.setStatus?.("pink-compactando", t("⟳ compactando a conversa…", "⟳ compactando la conversación…", "⟳ compacting the conversation…"));
		toast(ctx?.ui, t("Compactando a conversa para caber no contexto…", "Compactando la conversación para caber en el contexto…", "Compacting the conversation to fit the context…"), "info");
	});
	pink.on("session_compact", async (event, ctx) => {
		ctx?.ui?.setStatus?.("pink-compactando", undefined);
		toast(ctx?.ui, event?.willRetry || event?.reason === "overflow" ? t("Conversa compactada: retomando o pedido.", "Conversación compactada: retomando el pedido.", "Conversation compacted: resuming the request.") : t("Conversa compactada; seguindo de onde parou.", "Conversación compactada; siguiendo desde donde quedó.", "Conversation compacted; carrying on."), "info");
	});
	pink.on("session_compact_failed", async (event, ctx) => {
		ctx?.ui?.setStatus?.("pink-compactando", undefined);
		if (!event?.aborted) toast(ctx?.ui, t(`Não deu para compactar: ${String(event?.errorMessage ?? "erro").slice(0, 80)}. Use /compact para tentar de novo.`, `No se pudo compactar: ${String(event?.errorMessage ?? "error").slice(0, 80)}. Usa /compact para reintentar.`, `Could not compact: ${String(event?.errorMessage ?? "error").slice(0, 80)}. Use /compact to try again.`), "error");
	});
	pink.on("turn_start", async () => {
		PINK.turnStart = Date.now();
	});
	pink.on("message_end", async (event, ctx) => {
		PINK.run?.add(event?.message);
		for (const run of PINK.thinking.get(event?.message?.timestamp) ?? []) run.ms ??= Date.now() - run.start;  // interrompido no meio: não fica "Pensando" para sempre
		const hint = chatgptLimitHint(event?.message?.errorMessage);
		if (hint) toast(ctx?.ui, hint, "warning", 12000);  // um sistema de aviso só (Renoir)
		if (!hint && event?.message?.role === "assistant") {
			if (event.message.stopReason === "error") reportLink(ctx?.ui, { error: event.message.errorMessage ?? "" });
			else if (event.message.stopReason !== "aborted") globalThis.__pinkLink = "ok";
		}
		const timing =event?.message?.role === "assistant" ? PINK.timing.get(event.message.timestamp) : undefined;
		if (timing?.start) timing.ms = Date.now() - timing.start;
	});
	pink.on("tool_execution_update", (event) => trackLive(PINK.live, event));
	pink.on("tool_result", async (event) => {
		trackSubagent(PINK.subagents, event);
		trackLive(PINK.live, { ...event, type: "tool_result" });
		const shellFailed = ["bash", "powershell"].includes(event?.toolName) && exitFailed((event?.content ?? []).filter((part) => part?.type === "text").map((part) => part.text).join("\n"));
		if ((event?.isError || shellFailed) && PINK.stages?.length && PINK.stages.at(-1).key !== "answer") PINK.stages = [...PINK.stages.slice(0, -1), { ...PINK.stages.at(-1), failed: true }];  // ferramenta com erro: ✗ vermelho
		// Git Bash, docker e cia. mexem no modo do console do Windows: o teclado parava de chegar ao Pink ("trava")
		if (process.platform === "win32" && (event?.toolName === "bash" || event?.toolName === "powershell")) {
			try {
				globalThis.__pinkReassertInput?.();
			} catch {}
		}
	});
	pink.on("tool_call", async (event, ctx) => {
		trackSubagent(PINK.subagents, event);
		if (PINK.stages) PINK.stages = pushStage(PINK.stages, stageOf(event?.toolName, event?.input ?? {}));
		const target = event.toolName === "write" ? event.input?.path : undefined;
		if (typeof target === "string" && target) {
			try {
				if (!node("node:fs").existsSync(node("node:path").resolve(ctx.cwd ?? ".", target))) PINK.created.add(target);
			} catch {
				// sem como saber: a coluna ALTERAÇÕES mostra "editado"
			}
		}
		if (PINK.agent !== "plan") return;
		const decision = planDecision(event.toolName, pink.getAllTools?.().find((tool) => tool.name === event.toolName)?.annotations);
		if (decision === "allow") return;
		if (decision === "ask" && ctx.hasUI && (await ctx.ui.confirm?.(t("Agente Plano: rodar este comando?", "Agente Plan: ¿ejecutar este comando?", "Plan agent: run this command?"), (ctx.mode === "tui" ? framedAsk(event.toolName, String(event.input?.command ?? event.toolName)) : String(event.input?.command ?? event.toolName))))) return;
		return { block: true, reason: t(`Agente Plano (só leitura): ${event.toolName} não é permitido. Peça ao usuário para trocar para o Build (tab).`, `Agente Plan (solo lectura): ${event.toolName} no está permitido. Pide al usuario que cambie a Build (tab).`, `Plan agent (read-only): ${event.toolName} is not allowed. Ask the user to switch to Build (tab).`) };
	});
	// seções do prompt, não o prompt inteiro: devolver systemPrompt forçava o texto e apagava as seções das outras extensões (Ponytail)
	pink.on("before_agent_start", async (event) => {
		if (!thothConfigured()) for (const file of event?.systemPromptOptions?.contextFiles ?? []) file.content = stripThothRules(file.content);
		const sections = event?.systemPromptOptions?.sections;
		if (!sections || typeof sections !== "object") return { systemPrompt: `${event.systemPrompt ?? ""}${LANGUAGE_PROMPT}${PINK.agent === "plan" ? PLAN_PROMPT : ""}` };
		sections.pink_language = LANGUAGE_PROMPT.trim();
		if (PINK.agent === "plan") sections.pink_plan = PLAN_PROMPT.trim();
		else delete sections.pink_plan;
	});
	pink.on("session_tree", async (_event, ctx) => {
		PINK.todos = todosFromBranch(ctx.sessionManager?.getBranch?.());
	});
}

const TODO_RUNTIMES = new WeakSet();

async function registerTodoTool(pink) {
	// uma vez por runtime: trocar de sessão cria um runtime novo, que precisa da ferramenta de novo (antes sumia: "4 ativas")
	if (TODO_RUNTIMES.has(pink) || !pink.registerTool) return;
	TODO_RUNTIMES.add(pink);
	const { Type } = await import("typebox");
	const status = Type.Union(["pending", "in_progress", "completed", "cancelled"].map((value) => Type.Literal(value)));
	pink.registerTool({
		name: "todowrite",
		label: t("Tarefas", "Tareas", "Tasks"),
		description: "Create and update the session todo list shown to the user. Send the WHOLE list on every change. Use it for work with 3 or more steps: keep exactly one item in_progress and mark items completed as soon as they are done.",
		parameters: Type.Object({ todos: Type.Array(Type.Object({ content: Type.String({ description: "What to do, short" }), status })) }),
		annotations: { readOnlyHint: true },
		async execute(_id, params) {
			PINK.todos = normalizeTodos(params?.todos);
			return { content: [{ type: "text", text: PINK.todos.map((item) => `[${item.status}] ${item.content}`).join("\n") || "(empty list)" }], details: { todos: PINK.todos } };
		},
	});
}

export default function (pink) {
	// /idioma (owner 2026-12-04, card 1dfwh7kj793): o mesmo que clicar em PT · ES · EN na lateral. Grava a escolha; esta e as
	// outras sessões abertas releem em até meio segundo. Texto montado quando o Pink abre (parte dos menus) só muda ao reabrir.
	const LANG_CHOICES = () => [
		{ value: "pt", label: "pt", description: "Português" },
		{ value: "es", label: "es", description: "Español" },
		{ value: "en", label: "en", description: "English" },
	];
	pink.registerCommand("idioma", {
		description: t("Idioma do Pink: pt, es ou en (vale para todas as sessões)", "Idioma de Pink: pt, es o en (vale para todas las sesiones)", "Pink's language: pt, es or en (applies to every session)"),
		getArgumentCompletions: completeFrom(LANG_CHOICES),
		handler: async (args: string, ctx: any) => {
			let value: string | undefined = String(args ?? "").trim().toLowerCase().split(/\s+/)[0];
			if (!value && (value = await choose(ctx, t("Idioma do Pink", "Idioma de Pink", "Pink's language"), LANG_CHOICES())) === undefined) return;
			if (!LANG_CHOICES().some((choice) => choice.value === value)) return unknown(ctx, "/idioma", value, LANG_CHOICES());
			if (process.env.PINK_LANG && process.env.PINK_LANG_AUTO !== process.env.PINK_LANG)
				return ctx.ui?.notify?.(t(`PINK_LANG=${process.env.PINK_LANG} está fixo no ambiente e vale antes da escolha; tire a variável para trocar por aqui.`, `PINK_LANG=${process.env.PINK_LANG} está fijo en el entorno y vale antes de la elección; quita la variable para cambiar desde aquí.`, `PINK_LANG=${process.env.PINK_LANG} is set in the environment and wins over the choice; unset it to switch here.`), "warning");
			saveLang(value);
			ctx.ui?.notify?.(t("Idioma: português. Parte dos menus muda só ao reabrir o Pink.", "Idioma: español. Parte de los menús cambia solo al reabrir Pink.", "Language: English. Some menus only change after reopening Pink."), "info");
		},
	});
	// ao sair, o contexto da extensão já foi desligado quando o Pink imprime a linha de retomar: o fechamento é montado no
	// session_shutdown (contexto ainda ativo) e só recebe o comando de continuar depois
	pink.on("session_shutdown", async (event, ctx) => {
		stopThemeSync?.(); stopThemeSync = undefined; // o observador do tema do mux para com a sessão (o install seguinte inicia outro)
		for (const name of PINK_GLOBALS) globalThis[name] = undefined;  // a sessão seguinte reinstala; até lá, nada lê o ctx antigo
		clearInterval(PINK.runTimer);
		if (event?.reason !== "quit" || ctx?.mode !== "tui") return;
		try {
			const stats = sessionStats(ctx.sessionManager?.getEntries?.());
			const banner = exitBanner({ theme: ctx.ui.theme, title: stats.title, stats, resume: "\u0000" });
			globalThis.__pinkExitBanner = (resume) => {
				const text = banner.replace("\u0000", resume);
				// dentro da lateral de sessões (mux) a saída cai num terminal virtual que some: o mux lê o fechamento deste arquivo
				if (process.env.PINK_MUX_BANNER) try { node("node:fs").writeFileSync(process.env.PINK_MUX_BANNER, text); } catch { /* sem arquivo, só o terminal virtual */ }
				return text;
			};
		} catch {
			globalThis.__pinkExitBanner = undefined;  // sem fechamento, o Pink imprime a linha dele
		}
	});
	pink.on("input", builtinWithArgs);
	pink.registerCommand?.("lateral", {
		description: t("Mostra ou esconde a lateral (sessão, contexto, tokens)", "Muestra u oculta la barra lateral (sesión, contexto, tokens)", "Show or hide the sidebar (session, context, tokens)"),
		handler: noArgs("/lateral", async (_args, ctx) => {
			globalThis.__pinkSidebarOn = !(globalThis.__pinkSidebarOn ?? true);
			ctx.ui.notify?.(globalThis.__pinkSidebarOn ? t("Lateral visível", "Barra lateral visible", "Sidebar shown") : t("Lateral escondida", "Barra lateral oculta", "Sidebar hidden"), "info");
		}),
	});
	registerOpenCodeFunctions(pink);
	pink.registerToolRenderer?.(compactToolRenderer);
	pink.on("session_start", async (_event, ctx) => {
		await registerTodoTool(pink);
		PINK.session = ctx.sessionManager;
		PINK.todos = todosFromBranch(ctx.sessionManager?.getBranch?.());
		if (ctx.mode !== "tui") return;
		const { CustomEditor, SessionManager, VERSION } = await import("@earendil-works/pi-coding-agent");
		const { matchesKey } = await import("@earendil-works/pi-tui");
		install(pink, ctx, { CustomEditor, SessionManager, version: VERSION ?? "", matchesKey, onPalette: () => openPalette(pink, ctx), onAgent: () => switchAgent(ctx) });
	});
}
