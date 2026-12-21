#!/usr/bin/env node
// Pink com várias sessões ao mesmo tempo (owner 2026-11-15, card 1dfwh7kffcu): uma lateral à esquerda lista as sessões e o
// resto da tela é a sessão ativa. O modo interativo do Pink segura uma sessão por vez, então cada sessão é um Pink filho num
// terminal virtual (node-pty + @xterm/headless) e este processo só desenha a lateral, a tela do filho ativo e repassa o teclado.
// Sem terminal interativo, com comando de uma vez (-p, --help, install...) ou sem node-pty, roda o Pink normal, sem lateral.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// PINK_MUX_CLI só vale como caminho absoluto: um relativo seria resolvido na pasta do projeto aberto (arquivo plantado no repositório)
const CLI = process.env.PINK_MUX_CLI && path.isAbsolute(process.env.PINK_MUX_CLI) ? process.env.PINK_MUX_CLI : path.join(HERE, "..", "bundle", "cli.js");
export const SIDEBAR = 26; // largura mínima da lateral, com o separador fora
const MAX_SIDEBAR = 36;
const NARROW = 60; // abaixo disso a lateral fica só com número e estado
const MOUSE = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/; // clique no modo SGR (ESC[?1006h)
const ACTIVE_BG = "48;2;73;36;61";
// cliques, roda e arrasto em SGR (a sessão rola e seleciona texto com eles); Shift+arrastar seleciona pelo terminal
const MOUSE_ON = "\x1b[?1000h\x1b[?1002h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1006l\x1b[?1002l\x1b[?1000l";
// owner 2026-12-08: o foco da janela vai só para a sessão ativa (CSI I/O), como o terminal avisa; o resumo ao voltar lê isso
const FOCUS_ON = "\x1b[?1004h", FOCUS_OFF = "\x1b[?1004l", FOCUS_IN = "\x1b[I", FOCUS_OUT = "\x1b[O";
// no Windows o ConPTY consome o pedido de mouse do Pink e o terminal virtual nunca o vê: repassa sempre
const ALWAYS_FORWARD_MOUSE = process.platform === "win32";
const SUBCOMMANDS = new Set(["install", "uninstall", "remove", "update", "list", "auth", "mcp", "config"]);
const ONE_SHOT = new Set(["-p", "--print", "--mode", "-h", "--help", "-v", "--version", "--export", "--list-models"]);
const FIRST_ONLY = new Set(["-c", "--continue", "-r", "--resume"]); // continuar a mesma sessão em dois processos estragaria o arquivo
const FIRST_ONLY_VALUE = new Set(["--session", "--session-id", "--fork"]);
// opções do Pink que recebem valor (pink --help); qualquer outro texto solto é a mensagem inicial, que fica só na primeira sessão
const TAKES_VALUE = new Set(["--provider", "--model", "--api-key", "--system-prompt", "--append-system-prompt", "--mode", "--session-dir", "--models", "--thinking", "--skill", "--prompt-template", "--theme", "--use-theme", "--export", "--tui-mode", "--extension", "-e", "--tools"]);
const SPIN = ["◜", "◠", "◝", "◞", "◡", "◟"]; // círculo em linha girando (owner 2026-12-04: nem círculo cheio, nem bola)
const CARD_BG = "48;2;32;30;38"; // fundo do card das outras sessões (a ativa usa ACTIVE_BG)
const PINK = "38;2;255;110;180";

// idioma da lateral: a mesma escolha de extensions/pink-i18n.ts (PINK_LANG, idioma de exibição do Windows, LANG, locale)
// shortcut: cópia curta do detect(): este arquivo roda antes do Pink e não importa .ts; mudou lá, mude aqui
function detectLang(vars = process.env) {
	const pick = (tag) => { const base = String(tag ?? "").trim().toLowerCase().split(/[-_.]/)[0]; return base === "pt" || base === "es" ? base : "en"; };
	if (vars.PINK_LANG && vars.PINK_LANG_AUTO !== vars.PINK_LANG) return pick(vars.PINK_LANG);
	const saved = savedLang(vars);
	if (saved) return saved;
	if (process.platform === "win32") {
		try {
			const out = String(spawnSync(`${vars.SystemRoot || "C:\\Windows"}\\System32\\reg.exe`, ["query", "HKCU\\Control Panel\\International\\User Profile", "/v", "Languages"], { windowsHide: true, timeout: 3000, encoding: "utf8" }).stdout ?? "");
			const first = out.match(/REG_MULTI_SZ\s+([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)/)?.[1];
			if (first) return pick(first);
		} catch { /* sem registro: segue */ }
	}
	const posix = vars.LC_ALL || vars.LC_MESSAGES || vars.LANG;
	if (posix && !/^(C|POSIX)(\.|$)/.test(posix)) return pick(posix);
	return pick(Intl.DateTimeFormat().resolvedOptions().locale);
}
// a escolha de /idioma ou do PT · ES · EN da lateral (owner 2026-12-04, card 1dfwh7kj793): o mesmo arquivo de
// extensions/pink-i18n-core.mjs, que as sessões releem sozinhas
export const langFile = (vars = process.env) => path.join(vars.PINK_CODING_AGENT_DIR || path.join(homedir(), ".pink", "agent"), "idioma");
function savedLang(vars = process.env) {
	try {
		const value = readFileSync(langFile(vars), "utf8").trim().toLowerCase();
		return value === "pt" || value === "es" || value === "en" ? value : undefined;
	} catch {
		return undefined;
	}
}
let LANG = detectLang();
const t = (pt, es, en) => (LANG === "pt" ? pt : LANG === "es" ? es : en);
const sessionName = (index) => `${t("Sessão", "Sesión", "Session")} ${index + 1}`;
let YES = "";
let NO = "";
export function setMuxLang(value) {
	LANG = value;
	YES = t("[ sim ]", "[ sí ]", "[ yes ]");
	NO = t("[ não ]", "[ no ]", "[ no ]");
}
setMuxLang(LANG);
export const muxLang = () => LANG;
const forcedLang = () => Boolean(process.env.PINK_LANG) && process.env.PINK_LANG_AUTO !== process.env.PINK_LANG;
export const LANGS = ["pt", "es", "en"];

// o lançador põe "--provider thoth --model thoth" antes de tudo; o Pink só reconhece subcomando como 1º argumento
export function subcommandFirst(argv) {
	let i = 0;
	while (i < argv.length && argv[i].startsWith("-")) {
		if (ONE_SHOT.has(argv[i].split("=")[0])) return argv; // "pink -p list": a mensagem é "list", não o subcomando
		i += TAKES_VALUE.has(argv[i]) ? 2 : 1;
	}
	return i > 0 && SUBCOMMANDS.has(argv[i]) ? argv.slice(i) : argv;
}

export function wantsMux(argv, env, tty) {
	if (!tty || env.PINK_MUX_CHILD === "1" || env.PINK_NO_MUX === "1" || argv.includes("--sem-sessoes")) return false;
	if (argv.some((arg) => ONE_SHOT.has(arg.split("=")[0]))) return false;
	return !(argv[0] && SUBCOMMANDS.has(argv[0]));
}

// argumentos das sessões abertas depois da primeira: sem continuar sessão nem a mensagem inicial
export function laterArgs(argv) {
	const out = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (FIRST_ONLY.has(arg)) continue;
		if (FIRST_ONLY_VALUE.has(arg)) { i++; continue; }
		if (FIRST_ONLY_VALUE.has(arg.split("=")[0])) continue;
		if (!arg.startsWith("-")) continue; // mensagem inicial
		out.push(arg);
		if (TAKES_VALUE.has(arg) && i + 1 < argv.length) out.push(argv[++i]);
	}
	return out;
}

// a lateral é toda por clique (owner 2026-11-15): os cliques saem da entrada e o resto vai para a sessão ativa. Texto colado
// (entre ESC[200~ e ESC[201~, mesmo chegando em vários pedaços: `state.pasting`) nunca vira clique
export function parseKeys(data, state = {}) {
	const out = [];
	let buffer = "";
	for (let i = 0; i < data.length; i++) {
		if (data.startsWith("\x1b[200~", i)) state.pasting = true;
		if (data.startsWith("\x1b[201~", i)) state.pasting = false;
		const mouse = !state.pasting && data[i] === "\x1b" ? MOUSE.exec(data.slice(i, i + 32)) : null;
		if (mouse) {
			if (buffer) out.push({ forward: buffer });
			buffer = "";
			out.push({ mouse: { button: Number(mouse[1]), x: Number(mouse[2]), y: Number(mouse[3]), press: mouse[4] === "M" } });
			i += mouse[0].length - 1;
			continue;
		}
		buffer += data[i];
	}
	if (buffer) out.push({ forward: buffer });
	return out;
}

// largura na tela: CJK e emoji ocupam 2 colunas, marcas de combinação 0
export function charWidth(ch) {
	const cp = ch.codePointAt(0) ?? 0;
	if (cp === 0 || (cp >= 0x300 && cp <= 0x36f) || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
	if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0x1f300 && cp <= 0x1faff)) return 2;
	return 1;
}

export function fit(text, width) {
	let out = "";
	let used = 0;
	for (const ch of text) {
		const w = charWidth(ch);
		if (used + w > width) break;
		out += ch;
		used += w;
	}
	return out + " ".repeat(Math.max(0, width - used));
}

export function shortTitle(title, index) {
	// o título vem do processo da sessão: sem caracteres de controle ele não consegue mexer no terminal ao ser desenhado
	const clean = (title ?? "").replace(/[\u0000-\u001f\u007f-\u009f]|\p{Cf}/gu, "").replace(/^\s*p(?:i|ink)\s*-\s*/i, "").replace(/^#+\s+/, "").trim(); // "# Missão" do markdown vira "Missão"
	// só o nome do programa (antes da pasta ser confiável o Pink ainda não pôs a pasta no título) conta como vazio
	return clean && !/^p(?:i|ink)$/i.test(clean) ? clean : sessionName(index);
}

// estado de uma sessão a partir dos sinais do Pink filho: progresso (OSC 9;4) = trabalhando; fim do progresso ou sino numa
// sessão que não está na tela = espera a pessoa (!) até ela abrir a sessão
// sessão que morreu sozinha some da lateral: o código de saída vai para o crash.log (0xC000013A = Ctrl+C do console,
// 0xC0000005/0xC0000409 = queda do processo, 1 = erro tratado), e é ele que diz a causa
export function exitCodeText(code) {
	const n = Number(code);
	return Number.isFinite(n) && (n > 255 || n < -255) ? `0x${(n >>> 0).toString(16).toUpperCase()}` : String(code);
}

// queda do processo (não é saída pedida nem erro tratado): código NTSTATUS de erro no Windows, ou sinal de falha fora dele.
// A sessão é reaberta sozinha, no máximo 3 vezes em 10 minutos, para uma falha que se repete não virar um laço
const CRASH_SIGNALS = new Set([4, 6, 7, 8, 11]); // ILL, ABRT, BUS, FPE, SEGV
// 70: o filho do mux saiu por erro não tratado do JavaScript (troca "uncaught-exit-code" do rebrand); 1 segue sendo saída comum
// 0x80000003: breakpoint do "Fatal error" do V8, abaixo da faixa 0xC0000000
export const UNCAUGHT_EXIT = 70;
export function crashRestarts(code, signal, previous = [], now = Date.now()) {
	const status = Number(code) >>> 0;
	if (!(CRASH_SIGNALS.has(signal) || status === UNCAUGHT_EXIT || status === 0x80000003 || (status >= 0xc0000000 && status !== 0xc000013a))) return undefined; // 0xC000013A = Ctrl+C
	const recent = previous.filter((at) => now - at < 600_000);
	return recent.length < 3 ? [...recent, now] : undefined;
}
// últimas linhas com texto da tela da sessão (owner 2026-12-09: só o código não dizia a causa das quedas); sem controles
// shortcut: só o que o terminal virtual já leu quando o processo saiu; a última escrita antes da queda pode faltar
export function screenTail(buffer, count = 15) {
	const lines = [];
	try {
		for (let y = buffer.length - 1; y >= 0 && lines.length < count; y--) {
			const text = buffer.getLine(y)?.translateToString(true).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trimEnd();
			if (text) lines.unshift(text);
		}
	} catch { /* terminal já descartado */ }
	return lines;
}
export function logChildExit(session, exitCode, signal, env = process.env, write = appendFileSync, tail = []) {
	try {
		const dir = env.PINK_CODING_AGENT_DIR || path.join(homedir(), ".pink", "agent");
		mkdirSync(dir, { recursive: true });
		const screen = tail.length ? `${tail.map((line) => `    | ${line}`).join("\n")}\n` : "";
		write(path.join(dir, "crash.log"), `${new Date().toISOString()} mux: sessão ${session.cwd} saiu sozinha · código ${exitCodeText(exitCode)}${signal ? ` · sinal ${signal}` : ""} · ${Math.round((Date.now() - session.started) / 1000)}s aberta${tail.length ? " · últimas linhas da tela:" : ""}\n${screen}`);
	} catch { /* sem disco, sem registro */ }
}

// o próprio mux morria sem rastro (owner 2026-11-29: tela congelada, mouse vazando no PowerShell, nada no crash.log nem no
// Windows). Agora ele registra quando abre e quando sai: abertura sem saída no log = processo encerrado por fora (ou queda
// nativa, que deixa o relatório do Node em ~/.pink/agent)
export function logMux(text, env = process.env, write = appendFileSync) {
	try {
		const dir = env.PINK_CODING_AGENT_DIR || path.join(homedir(), ".pink", "agent");
		mkdirSync(dir, { recursive: true });
		write(path.join(dir, "crash.log"), `${new Date().toISOString()} mux pid=${process.pid} ${text}\n`);
	} catch { /* sem disco, sem registro */ }
}
export function watchMux(proc = process, env = process.env) {
	logMux(`aberto · node ${proc.version}`, env);
	proc.on("uncaughtExceptionMonitor", (err, origin) => logMux(`${origin}: ${err?.stack || err}`, env));
	proc.on("exit", (code) => logMux(`saiu · código ${exitCodeText(code)}`, env));
	try {
		proc.report.reportOnFatalError = true;
		proc.report.directory = env.PINK_CODING_AGENT_DIR || path.join(homedir(), ".pink", "agent");
	} catch { /* Node sem relatório */ }
}

export function onSignal(session, signal, isActive) {
	if (signal === "work") session.working = true;
	if (signal === "idle") {
		const was = session.working;
		session.working = false;
		// subagente ou comando ainda em 2º plano: a sessão segue trabalhando; o aviso vem quando o último terminar
		if (was && !isActive && !isWorking(session)) (session.attention = true), surface(session);
	}
	if (signal === "bell" && !isActive) (session.attention = true), surface(session);
	return session;
}

// o Pink filho avisa o arquivo da sessão dele (OSC 9;pink-session=<arquivo>) ao fim de cada execução: é o que reabre depois
export function sessionFileSignal(data) {
	const text = String(data);
	if (!text.startsWith("pink-session=")) return undefined;
	const file = text.slice("pink-session=".length);
	const inside = path.relative(sessionsDir(), file); // só arquivo da pasta de sessões: texto impresso por ferramenta não registra outro
	return path.isAbsolute(file) && file.endsWith(".jsonl") && inside && !inside.startsWith("..") && !path.isAbsolute(inside) ? file : undefined;
}

export const pidAlive = (pid) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error.code !== "ESRCH";
	}
};

// sessões abertas ao sair (owner 2026-11-18, card 1dfwh7kfyty): fechar no × tira da lista, "sair do Pink" mantém; o Pink
// seguinte reabre só estas, cada uma na pasta dela
export const openListFile = (env = process.env, home = homedir()) => path.join(sessionsDir(env, home), "abertas.json");

// fechada de propósito: × (dismissed), derrubada depois do prazo (closing) ou /quit (código 0). Queda não conta
export const leftOnPurpose = (session, exitCode) => Boolean(session.dismissed || session.closing) || exitCode === 0;

// a lista tem dono (o pid do mux que a grava): com o dono vivo, outro Pink não reabre as mesmas sessões (o mesmo arquivo em
// dois processos estraga a sessão) nem sobrescreve a lista dele. shortcut: pid reaproveitado pelo sistema conta como vivo
export function readOpenList(file, exists = existsSync, alive = pidAlive) {
	let saved;
	try {
		saved = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return { sessions: [], busy: false };
	}
	if (Number.isInteger(saved?.pid) && saved.pid !== process.pid && alive(saved.pid)) return { sessions: [], busy: true };
	const seen = new Set();
	const sessions = (Array.isArray(saved?.sessions) ? saved.sessions : []).filter((item) => {
		if (typeof item?.file !== "string" || typeof item?.cwd !== "string" || !item.file.endsWith(".jsonl")) return false;
		const key = process.platform === "win32" ? path.resolve(item.file).toLowerCase() : path.resolve(item.file);
		if (seen.has(key) || !exists(item.file) || !exists(item.cwd)) return false; // apagada ou pasta removida: não reabre
		seen.add(key);
		return true;
	});
	return { sessions, busy: false };
}

export function progressSignal(data) {
	const [kind, state] = String(data).split(";");
	if (kind !== "4") return undefined;
	return state === "0" || state === undefined ? "idle" : "work";
}

// estado que o Pink filho informa ao terminal (OSC 7501, program-status do pi-tui): working, blocked (pergunta ou permissão
// aberta, kind=question|permission), done, error, idle; msg em base64 (card 1dfwh7kfyyg)
const PROGRAM_STATES = new Set(["idle", "working", "blocked", "done", "error"]);
export function parseProgramStatus(data) {
	const pairs = {};
	for (const part of String(data).split(":")) {
		const at = part.indexOf("=");
		if (at > 0) pairs[part.slice(0, at)] = part.slice(at + 1);
	}
	if (pairs.state === "clear") return { state: "clear" }; // o filho parou de informar (stop/suspensão): a lateral esquece o estado
	if (!PROGRAM_STATES.has(pairs.state)) return undefined; // inclui a pergunta "?" de suporte
	let message = "";
	try { message = pairs.msg ? oneLine(Buffer.from(pairs.msg, "base64").toString("utf8")) : ""; } catch { /* msg inválida: sem texto */ }
	return { state: pairs.state, kind: pairs.kind === "permission" ? "permission" : pairs.kind ? "question" : undefined, message };
}

// trabalhando pelo progresso (OSC 9;4) ou pelo estado do programa (OSC 7501): qualquer um dos dois basta
export const isWorking = (session) => Boolean(session.working || session.program?.state === "working" || (!session.exited && (session.subagents ?? 0) + (session.jobs ?? 0) > 0));
// terminou ou perguntou e a pessoa ainda não viu: o card pisca até ela abrir a sessão (owner 2026-12-04)
// fila (owner 2026-12-11): a sessão que terminou, perguntou ou deu erro sobe para o topo do grupo, a mais recente em cima; as
// outras ficam onde estavam. Ver a sessão (markSeen) só tira o destaque: a posição (surfaced) fica até outra sessão subir ou ela fechar.
let surfaceSeq = 0; // contador, não Date.now(): dois avisos no mesmo milissegundo não podem empatar
export const surface = (session) => (session.surfaced = ++surfaceSeq);
export const surfacedAt = (session) => (session.surfaced && !session.exited ? session.surfaced : 0);
// ver a sessão: o destaque de "não visto" some; a posição na fila não muda (surfacedAt)
export const markSeen = (session) => {
	session.attention = false;
};
export const waitsForYou = (session) => !session.exited && Boolean(session.attention || session.program?.state === "blocked");
const DONE_BG = "48;2;92;66;24"; // âmbar escuro: terminou
const ASK_BG = "48;2;104;30;76"; // rosa escuro: pergunta ou permissão

// título da aba do terminal: o mesmo círculo da lateral girando enquanto alguma sessão trabalha e, quando termina, o ✳
// verde (emoji) até a pessoa voltar ao Pink (owner 2026-12-08)
export const tabBusy = (sessions) => sessions.some((session) => !session.exited && isWorking(session));
export function tabTitle(sessions, frame, folder, done = false) {
	const name = String(folder ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
	const mark = tabBusy(sessions) ? `${SPIN[frame % SPIN.length]} ` : done ? "✳️ " : "";
	return `${mark}Pink - ${name}`;
}

export function icon(session, frame) {
	if (session.exited) return "×";
	if (session.program?.state === "blocked") return "?";
	if (session.attention || session.program?.state === "error") return "!";
	if (isWorking(session)) return SPIN[frame % SPIN.length];
	return "·";
}

// cerca de 20% da tela, como no print do owner
export function sidebarWidth(columns) {
	return columns < NARROW ? 5 : Math.min(MAX_SIDEBAR, Math.max(SIDEBAR, Math.round(columns * 0.2)));
}

// o Pink põe no título "pink - nome - pasta" ou "pink - pasta"; a pasta conhecida vem antes, porque pode ter " - " no nome
export function sessionLabel(title, index, folder = "") {
	const text = shortTitle(title, index);
	if (folder && text === folder) return { name: sessionName(index), folder };
	if (folder && text.endsWith(` - ${folder}`)) return { name: text.slice(0, -folder.length - 3), folder };
	const parts = text.split(" - ");
	if (parts.length > 1) return { name: parts.slice(0, -1).join(" - "), folder: parts.at(-1) };
	return { name: sessionName(index), folder: text === sessionName(index) ? folder : text };
}

// o que roda em segundo plano na sessão: subagentes (OSC 9;pink-subagents=N) e comandos (OSC 9;pink-jobs=N)
// a sessão pede uma sessão nova ligada a um agente dela (clique em MEUS AGENTES): abre ao lado, sem trocar a atual
export function openAgentSignal(data) {
	const match = OPEN_AGENT.exec(String(data));
	return match ? match[1] : undefined;
}
// o arquivo da sessão principal dona (pink-equipe lê dela o que o agente fez)
const OPEN_AGENT = /^pink-open-agent=((?:equipe:)?[a-z0-9][a-z0-9-]{0,63})(?:;owner=([A-Za-z0-9_-]{1,2000}))?$/;
export function openOwnerSignal(data) {
	const match = OPEN_AGENT.exec(String(data));
	return match?.[2] ? Buffer.from(match[2], "base64url").toString("utf8") : undefined;
}
// a contagem do 2º plano chegou a zero com a resposta já terminada: o trabalho acabou de verdade (owner 2026-12-04: o giro
// parava com os agentes ainda trabalhando)
export function onBackground(session, background, isActive) {
	const before = isWorking(session);
	session[background.kind] = background.count;
	if (before && !isWorking(session) && !isActive) (session.attention = true), surface(session);
	return session;
}
export function backgroundSignal(data) {
	const match = /^pink-(subagents|jobs)=(\d{1,3})$/.exec(String(data));
	return match ? { kind: match[1], count: Number(match[2]) } : undefined;
}

// tema da sessão (OSC 9;pink-theme=<accent>,<muted>,<border>,<bg>,<error>,<appearance>[,<índice do accent>]): 6 hex por cor e
// índice 0-255 quando o chat pinta o accent com a paleta do terminal; qualquer outra coisa é ignorada
const THEME_SIGNAL = /^pink-theme=([0-9a-f]{6}),([0-9a-f]{6}),([0-9a-f]{6}),([0-9a-f]{6}),([0-9a-f]{6}),(dark|light)(?:,(25[0-5]|2[0-4]\d|1?\d?\d))?$/i;
export function themeSignal(data) {
	const match = THEME_SIGNAL.exec(String(data));
	return match ? { accent: match[1], muted: match[2], border: match[3], bg: match[4], error: match[5], appearance: match[6].toLowerCase(), ...(match[7] ? { index: Number(match[7]) } : {}) } : undefined;
}
// cores da lateral: a da sessão ativa vem do tema dela; sem tema (ou tema "system" sem hex) valem as constantes
const DEFAULT_PALETTE = { pink: PINK, activeBg: ACTIVE_BG, cardBg: CARD_BG, askBg: ASK_BG };
const mixHex = (from, to, amount) => [0, 2, 4].map((i) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - amount) + parseInt(to.slice(i, i + 2), 16) * amount).toString(16).padStart(2, "0")).join("");
const rgbCode = (hex, layer) => `${layer};2;${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";")}`;
export function sidebarPalette(theme) {
	if (!theme) return DEFAULT_PALETTE;
	const base = theme.appearance === "light" ? "000000" : "ffffff";
	return {
		// mesma forma do sgrOf, para o terminal pintar a lateral e o chat com a mesma entrada da paleta
		pink: theme.index === undefined ? rgbCode(theme.accent, 38) : theme.index < 8 ? String(30 + theme.index) : theme.index < 16 ? String(82 + theme.index) : `38;5;${theme.index}`,
		activeBg: rgbCode(mixHex(theme.bg, theme.accent, 0.3), 48),
		cardBg: rgbCode(mixHex(theme.bg, base, 0.07), 48),
		askBg: rgbCode(mixHex(theme.bg, theme.accent, 0.45), 48),
	};
}

// escolha de tema (1.0.100): o filho /themes manda OSC 9;pink-theme-choice=<nome>; só o nome válido (ver THEME_CHOICE_NAME), até 64 caracteres
const THEME_CHOICE_NAME = /^[\p{L}\p{N}._ -]{1,64}$/u; // letras e números de qualquer idioma, . _ - e espaço; sem controle, ESC, BEL nem quebra (igual ao filho)
export function themeChoiceSignal(data) {
	const match = /^pink-theme-choice=(.*)$/.exec(String(data));
	return match && THEME_CHOICE_NAME.test(match[1]) ? match[1] : null;
}
// estado do tema que os filhos observam: cada escolha explícita (/themes) gera revisão nova, mesmo com o mesmo nome
// (senão "system" repetido não reaplica o objeto nos outros filhos); a republicação não passa por aqui
export function nextThemeState(state, name) {
	if (!THEME_CHOICE_NAME.test(name)) return state;
	return { ...state, revision: state.revision + 1, theme: name };
}
// diretório que guarda o estado do tema (base; quem chama cria um subdiretório com mkdtemp). No Windows: Pink\run na pasta local
// do usuário, sem fallback (sem ACL privada não há estado compartilhado); no POSIX: XDG_RUNTIME_DIR ou tmpdir (mkdtemp cria com 0700).
// A proteção no Windows depende de a pasta local do usuário ser privada por padrão; a ACL do subdiretório é restringida em restringirAcl.
export function themeRunBase() {
	if (process.platform === "win32") {
		if (!process.env.LOCALAPPDATA) return undefined;
		const base = path.join(process.env.LOCALAPPDATA, "Pink", "run");
		try { mkdirSync(base, { recursive: true, mode: 0o700 }); return base; } catch { return undefined; }
	}
	return process.env.XDG_RUNTIME_DIR || tmpdir();
}
// ACL só para o usuário atual (icacls, sem shell, nomes validados); lança se o icacls falhar
const NOME_WINDOWS_OK = /^[\p{L}\p{N}._ -]+$/u;
export function restringirAcl(dir, env = process.env) {
	const usuario = env.USERNAME ?? "";
	if (!NOME_WINDOWS_OK.test(usuario)) throw new Error("nome de usuário fora do padrão para a ACL");
	const dominio = env.USERDOMAIN ?? "";
	const conta = dominio && NOME_WINDOWS_OK.test(dominio) ? `${dominio}\\${usuario}` : usuario;
	execFileSync("icacls", [dir, "/inheritance:r", "/grant:r", `${conta}:(OI)(CI)F`]);
}
// diretórios pink-theme-* de um mux que morreu sem limpeza, com mais de um dia; erro de um não para os outros.
// shortcut: um mux vivo sem escolha por mais de 1 dia perde o diretório (a publicação falha e é logada); upgrade: marca de vida no nome
export function recolherTemasAntigos(base, agora = Date.now()) {
	try {
		for (const nome of readdirSync(base)) {
			if (!nome.startsWith("pink-theme-")) continue;
			const dir = path.join(base, nome);
			try { if (agora - statSync(dir).mtimeMs > 86400000) rmSync(dir, { recursive: true, force: true }); } catch { /* em uso ou sem permissão: fica */ }
		}
	} catch { /* base sem leitura: nada a recolher */ }
}

function status(session, folder) {
	const text = baseStatus(session, folder);
	const count = (session.subagents ?? 0) + (session.jobs ?? 0);
	return count && !session.exited ? `${text} · ${count} ${t("em 2º plano", "en 2º plano", "in background")}` : text;
}

function baseStatus(session, folder) {
	if (session.exited) return t("encerrada", "cerrada", "closed");
	if (session.program?.state === "blocked") return session.program.kind === "permission" ? t("pede permissão · espera você", "pide permiso · te espera", "needs permission · your turn") : t("pergunta · espera você", "pregunta · te espera", "question · your turn");
	if (session.program?.state === "error") return t("parou com erro", "se detuvo con error", "stopped with error");
	if (isWorking(session)) return t("trabalhando…", "trabajando…", "working…");
	if (session.crashes?.length && session.attention) return t("caiu e foi reaberta", "cayó y se reabrió", "crashed, reopened");
	if (session.attention) return t("terminou · espera você", "terminó · te espera", "done · your turn");
	return folder || t("pronta", "lista", "ready");
}

export function hitAt(hits, x, y) {
	return hits.find((hit) => hit.y === y && x >= hit.from && x < hit.to)?.action;
}

// sessões fixadas (`pin` = posição): ficam no topo do grupo delas, na ordem da pessoa. ☆/★ fixa no fim das fixadas ou solta
export function togglePin(sessions, index) {
	const session = sessions[index];
	if (session.pin === undefined) session.pin = 1 + Math.max(-1, ...sessions.map((other) => other.pin ?? -1));
	else delete session.pin;
}

// arrastar `from` e soltar sobre `to`: fixa na posição dele; sobre uma não fixada, entra depois da última fixada
export function dropPin(sessions, from, to) {
	if (!from || !to || from === to || Boolean(from.agent) !== Boolean(to.agent)) return false;
	const pinned = sessions.filter((session) => session.pin !== undefined && Boolean(session.agent) === Boolean(from.agent)).sort((a, b) => a.pin - b.pin);
	const at = pinned.indexOf(to);
	if (pinned.includes(from)) pinned.splice(pinned.indexOf(from), 1);
	pinned.splice(at < 0 ? pinned.length : at, 0, from);
	pinned.forEach((session, rank) => { session.pin = rank; });
	return true;
}

// a lateral linha a linha (texto com cor, sempre `width` colunas visíveis) e onde cada clique cai (`hits`, base 0):
// select:N, pin:N (☆/★), close:N (o ✕), new, quit, yes, no
// `scroll`: primeiro card visível (ordem de exibição), devolvido já limitado; `follow` rola até a sessão ativa aparecer
export function sidebar({ sessions, active, width, rows, frame = 0, confirm, folder = "", blink = false, palette = DEFAULT_PALETTE, scroll = 0, follow = false }) {
	const { pink: PINK, activeBg: ACTIVE_BG, cardBg: CARD_BG, askBg: ASK_BG } = palette; // cores do tema da sessão ativa (sidebarPalette)
	const plain = (text) => fit(text, width);
	const paint = (code, text) => `\x1b[${code}m${plain(text)}\x1b[0m`;
	const compact = width < SIDEBAR;
	const hits = [];
	const lines = [];
	const hit = (action, from = 0, to = width) => hits.push({ y: lines.length, from, to, action });
	// PT ES EN no canto do título: um clique troca o idioma de todas as sessões (bandeira emoji não aparece no terminal do Windows)
	const title = compact ? " Pk" : t(" SESSÕES", " SESIONES", " SESSIONS");
	const chips = compact ? "" : LANGS.map((code) => code.toUpperCase()).join(" ");
	if (chips && width - 1 - title.length > chips.length) {
		const start = width - 1 - chips.length;
		LANGS.forEach((code, i) => hit(`lang:${code}`, start + i * 3, start + i * 3 + 2));
		const painted = LANGS.map((code) => (code === LANG ? `\x1b[1;7;${PINK}m${code.toUpperCase()}\x1b[0m` : `\x1b[2m${code.toUpperCase()}\x1b[0m`)).join(" ");
		lines.push(`\x1b[1;${PINK}m${fit(title, start)}\x1b[0m${painted} `);
	} else lines.push(paint(`1;${PINK}`, title));
	lines.push(plain(""));
	const asking = confirm && !compact ? wrap(confirm, width - 1) : [];
	const bottomRows = compact ? 0 : asking.length ? asking.length + 1 : 1;
	// cada sessão num card de 2 linhas com fundo (nome, ☆ e ✕ em cima; estado e horário embaixo) e um espaço
	// (owner 2026-11-23, card 1dfwh7kgeyf); sem altura para todas, 1 linha cada
	// conversas com agentes (MEUS AGENTES) num grupo próprio abaixo das sessões; o índice segue o da lista (clique e atalhos)
	// cada sessão de agente pertence à principal que a abriu: só aparece com ela (ou com uma irmã) ativa; sem dona na lista, sempre
	const main = sessions[active]?.agent ? sessions[active].owner : sessions[active];
	const visible = (session) => !session.agent || !session.owner || !sessions.includes(session.owner) || session.owner === main;
	const order = [...sessions.keys()].filter((index) => visible(sessions[index])).sort((a, b) => Number(Boolean(sessions[a].agent)) - Number(Boolean(sessions[b].agent)) || (sessions[a].pin ?? Number.MAX_SAFE_INTEGER) - (sessions[b].pin ?? Number.MAX_SAFE_INTEGER) || surfacedAt(sessions[b]) - surfacedAt(sessions[a]));
	const firstAgent = order.find((index) => sessions[index].agent);
	const groupRows = firstAgent === undefined ? 0 : 2;
	// lateral larga: card sempre grande (respiro em cima e embaixo, owner 2026-12-11); sem caber todos, a lista rola
	const area = rows - bottomRows - 1 - lines.length; // linhas entre o título e o "+"
	const roomy = !compact && area >= 5 + groupRows;
	const tall = roomy || (!compact && order.length * 3 + groupRows <= area - 1);
	let first = 0;
	let end = order.length;
	let scrolls = false;
	if (roomy) {
		const height = (from, to) => (to - from) * 5 + (order.slice(from, to).includes(firstAgent) ? 2 : 0);
		let last = 0; // maior rolagem: dali até o fim cabe tudo
		while (height(last, order.length) > area) last++;
		scrolls = last > 0;
		first = Math.max(0, Math.min(scroll, last));
		const at = order.indexOf(active);
		if (follow && at >= 0) {
			first = Math.min(first, at);
			while (height(first, at + 1) > area) first++;
		}
		end = first;
		while (end < order.length && height(first, end + 1) <= area) end++;
		if (first) lines[1] = paint("2", `  ↑ ${first}`);
	}
	order.slice(first, end).forEach((index) => {
		const session = sessions[index];
		if (index === firstAgent) lines.push(paint(`1;${PINK}`, compact ? " Ag" : t(" SESSÕES DE AGENTES", " SESIONES DE AGENTES", " AGENT SESSIONS")), plain(""));
		const on = index === active;
		const bar = on ? `\x1b[${ACTIVE_BG};${PINK}m▌\x1b[0m` : " ";
		const mark = icon(session, frame);
		const spin = isWorking(session) && !session.exited && mark !== "!" && mark !== "?";
		// meio tempo aceso, meio apagado (blink vem do relógio do mux, 600 ms cada fase)
		const flash = !on && blink && waitsForYou(session) ? (session.program?.state === "blocked" ? ASK_BG : DONE_BG) : undefined;
		const markText = (bg) => (spin ? `\x1b[${bg}${PINK}m${mark}\x1b[0m\x1b[${bg}1m` : mark);
		if (compact) {
			hit(`select:${index}`);
			const bg = on ? `${ACTIVE_BG};` : flash ? `${flash};` : "";
			return lines.push(`${bar}\x1b[${bg}1m${fit(`${index < 9 ? index + 1 : " "} ${mark}`, width - 1)}\x1b[0m`);
		}
		const { name, folder: where } = sessionLabel(session.title, index, session.cwd ? path.basename(session.cwd) : folder);
		const tone = (session.attention || session.program?.state === "blocked") && !on ? "38;2;240;196;135;" : "";
		const star = session.pin === undefined ? "☆" : "★";
		const bg = tall ? `${on ? ACTIVE_BG : flash ?? CARD_BG};` : on ? `${ACTIVE_BG};` : flash ? `${flash};` : "";
		const plainBg = bg.slice(0, -1); // bg termina em ";": sem cortar, o "m" vazio vira reset e apaga o fundo
		// ☆ e × nas 6 últimas colunas, colados à direita: o × cai na mesma coluna do último dígito do horário (linha de baixo);
		// sem fundo próprio (virava um quadrado). Área de clique: ☆ = 4 colunas, × = o espaço antes dele + ele; registra os cliques
		const BUTTONS = 6;
		const MARGIN = 2; // folga à direita: horário e botões não encostam na borda
		const buttons = (blank = false) => {
			const from = width - BUTTONS - MARGIN;
			hit(`select:${index}`, 0, from);
			hit(`pin:${index}`, from, from + 4);
			hit(`close:${index}`, from + 4);
			return `\x1b[${plainBg}m${fit(blank ? "" : `   ${star} ×`, BUTTONS)}${" ".repeat(MARGIN)}\x1b[0m`;
		};
		if (!tall) {
			const right = buttons();
			return lines.push(`${bar}\x1b[${bg}${tone}1m${fit(` ${mark} ${name}`, width - 1 - BUTTONS - MARGIN)}\x1b[0m${right}`);
		}
		const clock = Number.isFinite(session.started) ? ` ${new Date(session.started).toTimeString().slice(0, 5)}` : "";
		const breathe = () => {
			hit(`select:${index}`);
			lines.push(`${bar}\x1b[${plainBg}m${fit("", width - 1)}\x1b[0m`);
		};
		// o respiro de cima também é botão (alvo de 2 linhas); estado e respiro de baixo não, para não fechar sem querer
		if (roomy) {
			// com respiro: horário, ☆ e × sobem para a linha de cima, e o nome fica com a linha toda
			const right = buttons();
			const free = width - 1 - BUTTONS - MARGIN;
			lines.push(`${bar}\x1b[${plainBg}m${fit("", Math.max(0, free - clock.length))}${clock.slice(0, free)}\x1b[0m${right}`);
			hit(`select:${index}`);
			lines.push(`${bar}\x1b[${bg}${tone}1m${fit(` ${mark} ${name}`, width - 1).replace(mark, markText(bg))}\x1b[0m`);
			hit(`select:${index}`);
			lines.push(`${bar}\x1b[${bg}2m${fit(`   ${status(session, where)}`, width - 1)}\x1b[0m`);
			breathe();
			lines.push(plain(""));
			return;
		}
		const nameRow = fit(` ${mark} ${name}`, width - 1 - BUTTONS - MARGIN).replace(mark, markText(bg));
		const right = buttons();
		lines.push(`${bar}\x1b[${bg}${tone}1m${nameRow}\x1b[0m${right}`);
		hit(`select:${index}`);
		const state = `   ${status(session, where)}`;
		const time = state.length <= width - 1 - MARGIN - clock.length ? clock : ""; // o horário cede lugar ao texto do estado
		const gap = time ? MARGIN : 0; // sem horário o texto do estado usa a largura toda
		lines.push(`${bar}\x1b[${bg}2m${fit(state, width - 1 - gap - time.length)}${time}${" ".repeat(gap)}\x1b[0m`);
		if (roomy) breathe();
		lines.push(plain(""));
	});
	if (!tall) lines.push(plain(""));
	const top = Math.max(0, rows - bottomRows);
	// rolando, o "+" e o "↓ N" ficam parados no pé
	if (scrolls) {
		while (lines.length < top - 1) lines.push(plain(""));
		if (end < order.length) lines[top - 2] = paint("2", `  ↓ ${order.length - end}`);
	}
	// shortcut: sem rolagem na lateral estreita ou sem altura para um card grande; as de baixo somem, o "+" fica
	if (lines.length > top - 1) {
		lines.length = Math.max(0, top - 1);
		hits.splice(0, hits.length, ...hits.filter((item) => item.y < lines.length));
	}
	hit("new");
	lines.push(paint(`1;${PINK}`, compact ? " +" : t("  + nova sessão", "  + nueva sesión", "  + new session")));
	while (lines.length < top) lines.push(plain(""));
	const out = lines.slice(0, top);
	const kept = hits.filter((item) => item.y < top);
	if (asking.length) {
		for (const line of asking) out.push(paint(`1;${PINK}`, ` ${line}`));
		kept.push({ y: out.length, from: 2, to: 2 + YES.length, action: "yes" }, { y: out.length, from: 4 + YES.length, to: 4 + YES.length + NO.length, action: "no" });
		out.push(paint("1", `  ${YES}  ${NO}`));
	} else if (!compact) {
		kept.push({ y: out.length, from: 0, to: width, action: "quit" });
		out.push(paint("2", t("  sair do Pink", "  salir de Pink", "  quit Pink")));
	}
	return { lines: out.slice(0, rows), hits: kept.filter((item) => item.y < rows), scroll: first };
}

// ---- seletor da nova sessão (owner 2026-11-15, card 1dfwh7kffh8): pasta do projeto, sessões salvas de todas as pastas, excluir

const samePath = (a, b) => {
	const [x, y] = [path.resolve(a ?? ""), path.resolve(b ?? "")];
	return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
};
const oneLine = (text) => String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f]|\p{Cf}/gu, " ").replace(/\s+/g, " ").trim();
const textOf = (content) => (typeof content === "string" ? content : Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => part.text).join(" ") : "");

// onde o Pink grava as sessões (sessions.md): variável da pasta de sessões, senão <pasta do agente>/sessions
// shortcut: ignora o sessionDir do settings.json; quem usa precisa da variável PINK_CODING_AGENT_SESSION_DIR
export function sessionsDir(env = process.env, home = homedir()) {
	if (env.PINK_CODING_AGENT_SESSION_DIR) return env.PINK_CODING_AGENT_SESSION_DIR;
	return path.join(env.PINK_CODING_AGENT_DIR || path.join(home, ".pink", "agent"), "sessions");
}

// cabeçalho (cwd), nome (/name) e primeira mensagem de uma sessão. A 1ª mensagem vem depois do contexto do sistema, que
// passa de centenas de KB: lê em blocos até achá-la (no máximo 4 MB) e procura o nome também no fim do arquivo
// shortcut: um /name gravado no meio de um arquivo grande não aparece, fica a 1ª mensagem
const BLOCK = Buffer.alloc(262144);
function readHead(file) {
	let cwd;
	let name = "";
	let first = "";
	const take = (line) => {
		let entry;
		try {
			entry = JSON.parse(line);
		} catch {
			return; // linha cortada pelo começo ou fim do bloco
		}
		if (entry?.type === "session" && !cwd && typeof entry.cwd === "string" && entry.cwd) cwd = entry.cwd;
		else if (entry?.type === "session_info" && entry.name) name = oneLine(entry.name);
		else if (!first && entry?.type === "message" && entry.message?.role === "user") first = oneLine(textOf(entry.message.content));
		// conversa com um agente (/agente ou sessão dele aberta pelo /resume): o pedido fica numa custom_message
		else if (!first && entry?.type === "custom_message" && entry.customType === "pink-agente-pedido" && typeof entry.details?.text === "string") first = oneLine(entry.details.text);
	};
	try {
		const fd = openSync(file, "r");
		try {
			const size = statSync(file).size;
			let at = 0;
			let rest = Buffer.alloc(0);
			while (at < size && at < 4 << 20 && !(cwd && first)) {
				const read = readSync(fd, BLOCK, 0, BLOCK.length, at);
				if (!read) break;
				at += read;
				let data = Buffer.concat([rest, BLOCK.subarray(0, read)]);
				for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10)) {
					take(data.toString("utf8", 0, end));
					data = data.subarray(end + 1);
				}
				rest = Buffer.from(data);
			}
			if (at >= size && rest.length) take(rest.toString("utf8"));
			if (at < size) {
				const read = readSync(fd, BLOCK, 0, BLOCK.length, Math.max(at, size - BLOCK.length));
				for (const line of BLOCK.toString("utf8", 0, read).split("\n")) if (line.includes("session_info")) take(line);
			}
		} finally {
			closeSync(fd);
		}
	} catch {
		return {};
	}
	return { cwd, name: name || first };
}

// "pink --session <id>" (o comando que aparece ao sair) acha a sessão em qualquer pasta: o Pink só procura na pasta atual.
// Id parcial que casa com mais de uma sessão não é resolvido aqui (fica com o Pink, que pergunta na pasta atual).
export function findSession(dir, id) {
	if (!/^[0-9a-f-]{4,}$/i.test(id ?? "")) return undefined;
	let folders = [];
	try {
		folders = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
	} catch {
		return undefined;
	}
	const found = [];
	for (const folder of folders) {
		let names = [];
		try {
			names = readdirSync(path.join(dir, folder.name));
		} catch {
			continue;
		}
		for (const n of names) if (n.endsWith(".jsonl") && n.toLowerCase().includes(`_${id.toLowerCase()}`)) found.push(path.join(dir, folder.name, n));
		if (found.length > 1) return undefined;
	}
	return found.length === 1 ? { file: found[0], cwd: readHead(found[0]).cwd } : undefined;
}

// troca o id pelo arquivo e entra na pasta da sessão, para retomar de qualquer lugar
export function resolveSessionArg(argv, dir, exists = existsSync) {
	const at = argv.findIndex((arg) => arg === "--session" || arg.startsWith("--session="));
	if (at < 0 || argv.includes("--session-dir")) return { argv };
	const inline = argv[at].startsWith("--session=");
	const id = inline ? argv[at].slice("--session=".length) : argv[at + 1];
	if (id === undefined || exists(id)) return { argv };
	const found = findSession(dir, id);
	if (!found) return { argv };
	const out = [...argv];
	if (inline) out[at] = `--session=${found.file}`;
	else out[at + 1] = found.file;
	return { argv: out, cwd: found.cwd && exists(found.cwd) ? found.cwd : undefined };
}

// as sessões salvas de todas as pastas, da mais recente para a mais antiga (no máximo `limit`)
export function listSessions(dir, limit = 300) {
	const files = [];
	let folders = [];
	try {
		folders = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
	} catch {
		return [];
	}
	for (const folder of folders) {
		let names = [];
		try {
			names = readdirSync(path.join(dir, folder.name));
		} catch {
			continue;
		}
		for (const name of names) {
			if (!name.endsWith(".jsonl")) continue;
			const file = path.join(dir, folder.name, name);
			try {
				files.push({ file, mtime: statSync(file).mtimeMs });
			} catch { /* sumiu entre a listagem e o stat */ }
		}
	}
	files.sort((a, b) => b.mtime - a.mtime);
	return files.slice(0, limit).map((item) => ({ ...item, ...readHead(item.file) })).filter((item) => item.cwd);
}

// a pasta atual e as pastas das sessões salvas que ainda existem, sem repetir
export function recentFolders(saved, current, exists = existsSync, limit = 8) {
	const out = [current];
	for (const item of saved) {
		if (out.length >= limit) break;
		if (!out.some((folder) => samePath(folder, item.cwd)) && exists(item.cwd)) out.push(item.cwd);
	}
	return out;
}

const when = (ms) => {
	const date = new Date(ms);
	const two = (n) => String(n).padStart(2, "0");
	return `${two(date.getDate())}/${two(date.getMonth() + 1)} ${two(date.getHours())}:${two(date.getMinutes())}`;
};

// o seletor na área da sessão: linhas com `width` colunas e onde cada clique cai (base 0): cancel, folder:N, input,
// resume:N, delete:N. `saved[i].open` = a sessão está aberta agora (não exclui; clicar mostra ela)
export function pickerView({ folders, saved, input = "", width, rows, scroll = 0, error = "", current = "", asking, palette = DEFAULT_PALETTE }) {
	const { pink: PINK } = palette; // cor do tema da sessão ativa (sem tema: o rosa de sempre)
	const plain = (text) => fit(text, width);
	const paint = (code, text) => `\x1b[${code}m${plain(text)}\x1b[0m`;
	const lines = [];
	const hits = [];
	const hit = (action, from = 0, to = width) => hits.push({ y: lines.length, from, to, action });
	const cancel = t("[ cancelar ]", "[ cancelar ]", "[ cancel ]");
	hit("cancel", Math.max(0, width - cancel.length - 1), width);
	lines.push(`\x1b[1;${PINK}m${fit(t(" Nova sessão", " Nueva sesión", " New session"), width - cancel.length - 1)}\x1b[0m\x1b[2m${cancel} \x1b[0m`);
	lines.push(plain(""), paint("1", t(" Abrir numa pasta", " Abrir en una carpeta", " Open in a folder")));
	folders.forEach((folder, index) => {
		hit(`folder:${index}`);
		const tag = samePath(folder, current) ? t("(atual)", "(actual)", "(current)") : "";
		// o cwd vem do arquivo da sessão: sem códigos de controle na tela
		lines.push(plain(`   ▸ ${fit(oneLine(path.basename(folder) || folder), 20)} ${fit(tag, 8)}${oneLine(folder)}`));
	});
	const label = t("   Outra pasta: ", "   Otra carpeta: ", "   Other folder: ");
	hit("input");
	const caret = { y: lines.length, x: Math.min(width - 1, charsWidth(label) + charsWidth(input)) };
	const field = Math.max(1, width - charsWidth(label) - 1);
	lines.push(`${label}\x1b[48;2;60;60;70m${fit(input.length > field ? input.slice(-field) : input, field)}\x1b[0m `);
	lines.push(error ? paint("38;2;255;120;120", `   ${error}`) : paint("2", t("   digite o caminho e Enter · Esc fecha", "   escribe la ruta y Enter · Esc cierra", "   type the path and Enter · Esc closes")));
	lines.push(plain(""), paint("1", t(` Sessões anteriores, de todas as pastas (${saved.length})`, ` Sesiones anteriores, de todas las carpetas (${saved.length})`, ` Previous sessions, from all folders (${saved.length})`)));
	const top = lines.length;
	const room = Math.max(0, rows - top - 1);
	const start = Math.max(0, Math.min(scroll, saved.length - Math.max(1, room)));
	const del = t(" excluir ", " borrar ", " delete ");
	const ASK = `${t(" excluir?", " ¿borrar?", " delete?")} ${YES} ${NO} `;
	saved.slice(start, start + room).forEach((item, offset) => {
		const index = start + offset;
		const confirming = asking === item.file && !item.open;
		const tail = confirming ? ASK : item.open ? t("  aberta ", "  abierta ", "  open ") : del;
		hit(`resume:${index}`, 0, width - tail.length);
		if (confirming) {
			const yes = width - tail.length + tail.indexOf(YES);
			const no = width - tail.length + tail.indexOf(NO);
			hit(`yes:${index}`, yes, yes + YES.length);
			hit(`no:${index}`, no, no + NO.length);
		} else if (!item.open) hit(`delete:${index}`, width - del.length);
		const text = `   ${when(item.mtime)}  ${fit(oneLine(path.basename(item.cwd) || item.cwd), 18)} ${item.name || t("(sem mensagens)", "(sin mensajes)", "(no messages)")}`;
		lines.push(`${fit(text, width - tail.length)}\x1b[${confirming ? `1;${PINK}` : item.open ? "2" : "38;2;255;140;140"}m${tail}\x1b[0m`);
	});
	if (!saved.length) lines.push(paint("2", t("   nenhuma sessão salva ainda", "   ninguna sesión guardada todavía", "   no saved sessions yet")));
	while (lines.length < rows - 1) lines.push(plain(""));
	const more = room && saved.length > room ? `   ${start + 1}-${Math.min(saved.length, start + room)} ${t("de", "de", "of")} ${saved.length} · ${t("role com a roda do mouse", "desplaza con la rueda", "scroll with the mouse wheel")}` : "";
	lines.push(paint("2", more));
	return { lines: lines.slice(0, rows), hits: hits.filter((item) => item.y < rows), caret, scroll: start, room };
}

const charsWidth = (text) => [...text].reduce((sum, ch) => sum + charWidth(ch), 0);

// manda a sessão para a lixeira do sistema (recuperável); nunca apaga direto. Só arquivo .jsonl dentro da pasta de sessões.
// Assíncrona: a tela e as sessões abertas seguem enquanto o sistema move o arquivo
export async function trashFile(file, root) {
	const target = path.resolve(file);
	const base = path.resolve(root) + path.sep;
	const inside = process.platform === "win32" ? target.toLowerCase().startsWith(base.toLowerCase()) : target.startsWith(base);
	if (!inside || !target.endsWith(".jsonl") || !existsSync(target)) return false;
	const run = (command, args, env = {}) => new Promise((done) => {
		try {
			execFile(command, args, { timeout: 10000, windowsHide: true, env: { ...process.env, ...env } }, () => done());
		} catch {
			done(); // comando ausente: tenta o próximo
		}
	});
	if (process.platform === "win32") {
		// o caminho vai por variável de ambiente, nunca dentro do comando (sem injeção)
		// shortcut: se o arquivo estiver em uso, o Windows pode mostrar uma caixa de erro; o timeout de 10 s libera o Pink
		await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:PINK_TRASH_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin')"], { PINK_TRASH_FILE: target });
	} else {
		await run("trash", ["--", target]);
		if (existsSync(target)) await run("gio", ["trash", "--", target]);
	}
	return !existsSync(target);
}

function wrap(text, width) {
	const out = [];
	let line = "";
	for (const word of text.split(" ")) {
		if (line && (line + " " + word).length > width) {
			out.push(line);
			line = word;
		} else line = line ? `${line} ${word}` : word;
	}
	if (line) out.push(line);
	return out;
}

// uma linha do terminal virtual em texto com SGR, exatamente `columns` células
function sgrOf(cell) {
	const parts = ["0"];
	if (cell.isBold()) parts.push("1");
	if (cell.isDim()) parts.push("2");
	if (cell.isItalic()) parts.push("3");
	if (cell.isUnderline()) parts.push("4");
	if (cell.isBlink()) parts.push("5");
	if (cell.isInverse()) parts.push("7");
	if (cell.isInvisible()) parts.push("8");
	if (cell.isStrikethrough()) parts.push("9");
	const color = (rgb, palette, value, base, bright, ext) => {
		if (rgb) parts.push(`${ext};2;${(value >> 16) & 255};${(value >> 8) & 255};${value & 255}`);
		else if (palette) parts.push(value < 8 ? String(base + value) : value < 16 ? String(bright + value - 8) : `${ext};5;${value}`);
	};
	color(cell.isFgRGB(), cell.isFgPalette(), cell.getFgColor(), 30, 90, 38);
	color(cell.isBgRGB(), cell.isBgPalette(), cell.getBgColor(), 40, 100, 48);
	return parts.join(";");
}

export function serializeLine(line, columns, scratch) {
	if (!line) return " ".repeat(columns);
	let out = "";
	let last = "0";
	for (let x = 0; x < columns; x++) {
		const cell = line.getCell(x, scratch);
		if (!cell) {
			out += " ";
			continue;
		}
		if (cell.getWidth() === 0) continue; // a segunda metade de um caractere largo
		const sgr = sgrOf(cell);
		if (sgr !== last) {
			out += `\x1b[${sgr}m`;
			last = sgr;
		}
		out += (cell.getChars() || " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, " "); // defesa: célula nunca leva código de controle ao terminal
	}
	return `${out}\x1b[0m`;
}

async function runPlain() {
	process.argv = process.argv.filter((arg) => arg !== "--sem-sessoes"); // o cli.js do Pink relê process.argv e recusa a opção
	await import(pathToFileURL(CLI).href);
}

async function main() {
	const resumed = resolveSessionArg(subcommandFirst(process.argv.slice(2)), sessionsDir());
	process.argv = [...process.argv.slice(0, 2), ...resumed.argv];
	if (resumed.cwd) process.chdir(resumed.cwd);
	const argv = process.argv.slice(2).filter((arg) => arg !== "--sem-sessoes");
	const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
	if (!wantsMux(process.argv.slice(2), process.env, tty)) return runPlain();
	let pty;
	let Terminal;
	try {
		pty = (await import("node-pty")).default;
		Terminal = (await import("@xterm/headless")).default.Terminal;
	} catch {
		return runPlain(); // sem o terminal virtual nesta máquina: o Pink de sempre, sem lateral
	}
	const out = process.stdout;
	const sessions = [];
	let active = 0;
	let opened = 0; // nome único do arquivo de fechamento de cada sessão
		// tema único (1.0.100): o mux guarda a escolha num diretório privado e novo (0700, nome aleatório) que os filhos observam
		// pelo PINK_THEME_STATE; o mux não escreve no PTY. Publicação: arquivo temporário com criação exclusiva (wx) e rename;
		// se o rename falhar (arquivo ocupado ou negado), a escolha fica pendente e tenta de novo, sempre só a mais recente
		let themeDir;
		let themeStateFile;
			try {
				const base = themeRunBase();
				if (!base) throw new Error("sem pasta local do usuário para o estado do tema");
				recolherTemasAntigos(base);
				themeDir = mkdtempSync(path.join(base, "pink-theme-"));
				if (process.platform === "win32") restringirAcl(themeDir);
				themeStateFile = path.join(themeDir, "estado.json");
			} catch (erro) {
				if (themeDir) try { rmSync(themeDir, { recursive: true, force: true }); } catch { /* fica até o próximo recolhimento */ }
				themeDir = undefined;
				logMux(`tema: sem diretório privado para o estado (${erro.message}); o tema não é compartilhado entre as sessões nesta execução`);
			}
		let themeState = { version: 1, revision: 0, theme: "" };
		let lastTheme; // último tema da sessão ativa: a lateral usa quando a sessão ativa ainda não tem o seu
		let themePublished = -1; // última revisão que chegou ao arquivo
		let themeAttempts = 0;
		let themeTimer;
			let themeKeep; // renova a data do diretório enquanto este mux vive: o recolhimento de outro mux só leva o que ficou um dia parado
		let themeFailSince = 0;
		let themeWarned = false;
		const themeDelays = [200, 500, 1000, 2000]; // depois, a cada 5 s
		const publishTheme = () => {
			clearTimeout(themeTimer);
			if (!themeStateFile || themePublished === themeState.revision) return;
			const tmp = path.join(themeDir, `${randomBytes(8).toString("hex")}.tmp`);
				let criado = false; // só apagamos o tmp que este mux criou com wx; um arquivo alheio no caminho não é nosso
			try {
				writeFileSync(tmp, JSON.stringify(themeState), { flag: "wx", mode: 0o600 }); // criação exclusiva: nunca segue um link existente
					criado = true;
				renameSync(tmp, themeStateFile); // o tmp vira o arquivo; se falhar, o catch apaga o tmp
				themePublished = themeState.revision;
					renovarTema();
				themeAttempts = 0;
				themeFailSince = 0;
			} catch {
				if (criado) try { unlinkSync(tmp); } catch { /* já sumiu */ }
				if (!themeFailSince) themeFailSince = Date.now();
				if (!themeWarned && Date.now() - themeFailSince >= 30000) {
					themeWarned = true; // uma linha só: o log do mux
					logMux("tema: não consegui publicar a escolha para as outras sessões (o arquivo de estado segue ocupado ou negado); elas seguem o tema anterior");
				}
				themeTimer = setTimeout(publishTheme, themeDelays[themeAttempts] ?? 5000);
				themeTimer.unref?.();
				themeAttempts++;
			}
		};
		const applyThemeChoice = (name) => {
			const next = nextThemeState(themeState, name);
			if (next === themeState) return; // mesmo nome: nenhuma revisão nova
			themeState = next; // a memória já tem a escolha mais recente; a publicação segue com ela
			themeAttempts = 0;
			publishTheme();
		};
		const renovarTema = () => {
				if (!themeDir) return;
				const agora = new Date();
				try { utimesSync(themeDir, agora, agora); } catch { /* sem renovação: o recolhimento pode levar o diretório */ }
			};
			const cleanThemeDir = () => {
				clearInterval(themeKeep);
			clearTimeout(themeTimer);
			if (!themeDir) return;
			const dir = themeDir;
			const remove = () => rmSync(dir, { recursive: true, force: true });
			try { remove(); } catch {
				try { remove(); } catch {
					const depois = setTimeout(() => { try { remove(); } catch { /* sem nova tentativa */ } }, 30000); // o finish fecha o processo antes: vale com o mux vivo
					depois.unref?.();
					logMux("tema: não consegui apagar o diretório do estado do tema; nova tentativa em 30 s (o próximo início recolhe o que sobrar)");
					return;
				}
			}
			themeDir = undefined; // limpeza feita: nada mais é publicado
			themeStateFile = undefined;
		};
		publishTheme(); // revisão 0 no arquivo: os filhos leem o estado desde o início
		if (themeDir) (themeKeep = setInterval(renovarTema, 3600000)).unref?.(); // a cada hora, sem manter o mux vivo
	// fechamentos de um mux que morreu sem passar pelo finish (janela fechada, processo morto)
	try {
		for (const name of readdirSync(tmpdir())) {
			const pid = Number(/^pink-exit-(\d+)-\d+\.txt$/.exec(name)?.[1]);
			if (!pid) continue;
			try { process.kill(pid, 0); } catch (error) { if (error.code === "ESRCH") try { unlinkSync(path.join(tmpdir(), name)); } catch { /* outro mux limpou */ } }
		}
	} catch { /* sem acesso ao temporário: só sobra lixo */ }
	let frame = 0;
	let confirm; // { text, yes }
	let cache = [];
	let layout = []; // onde cada clique na lateral cai, do último desenho
	let sideScroll = 0;
	let followed; // última sessão ativa já trazida para a vista; depois disso a roda manda
	const folder = path.basename(process.cwd());
	let picker; // seletor da nova sessão aberto: { folders, saved, input, scroll, error, hits, room }
	// sessão salva que está aberta agora: retomada por aqui (mesmo arquivo), aberta com -c/-r/--session (qualquer uma da pasta)
	// ou gravada por uma sessão aberta desta pasta depois que ela começou. Na dúvida conta como aberta (só impede excluir)
	// shortcut: o /resume feito dentro do Pink não chega até aqui; uma conversa antiga reaberta assim e ainda sem mensagem nova aparece com "excluir"
	const isOpen = (item) => sessions.some((session) => (session.file && samePath(session.file, item.file)) || (samePath(session.cwd, item.cwd) && (session.resumed || item.mtime >= session.started - 2000)));
	let modes = {};
	let pending;
	let spinner;
	let quittingAll = false; // "sair do Pink": as sessões saem, mas a lista de abertas fica para a próxima vez
	const restore = readOpenList(openListFile());
	// "pink" sem sessão nem mensagem reabre e mantém a lista; pink -c / --session / "mensagem" não mexe nela (não apaga as salvas)
	const plainStart = laterArgs(argv).length === argv.length;
	const saveOpen = () => {
		if (quittingAll || restore.busy || !plainStart) return; // outro Pink aberto é o dono da lista
		const list = sessions.filter((session) => session.file).map(({ file, cwd, agent, owner, pin }) => ({ file, cwd, ...(agent ? { agent, ...(owner?.file ? { owner: owner.file } : {}) } : {}), ...(pin === undefined ? {} : { pin }) }));
		const target = openListFile();
		try {
			writeFileSync(`${target}.tmp`, JSON.stringify({ pid: process.pid, sessions: list }));
			renameSync(`${target}.tmp`, target); // morrer no meio da escrita não deixa a lista cortada
		} catch { /* sem a lista, o próximo Pink abre só uma sessão */ }
	};

	const size = () => {
		const columns = out.columns || 100;
		const rows = out.rows || 30;
		const side = sidebarWidth(columns);
		return { columns, rows, side, inner: Math.max(10, columns - side - 1) };
	};

	let langChecked = 0;
	let lastTab = "";
	let tabWasWorking = [];
	let tabDone = false; // terminou e a pessoa ainda não voltou (tecla, clique ou foco limpa)
	const render = () => {
		pending = undefined;
		// /idioma numa sessão grava o arquivo: a lateral relê a cada meio segundo, como as sessões
		if (Date.now() - langChecked > 500 && !forcedLang()) {
			langChecked = Date.now();
			const saved = savedLang();
			if (saved && saved !== LANG) setMuxLang(saved);
		}
		const { rows, side, inner } = size();
		// lateral estreita: a pergunta vai para a última linha da tela (abaixo), não para a coluna de 5
		if (sessions[active]?.theme) lastTheme = sessions[active].theme;
		const palette = sidebarPalette(sessions[active]?.theme ?? lastTheme); // a lateral, o seletor e a divisória usam o tema da sessão ativa
			const { lines, hits, scroll } = sidebar({ scroll: sideScroll, follow: followed !== sessions[active], sessions, active, width: side, rows, frame, folder, palette,blink: Math.floor(Date.now() / 600) % 2 === 0, confirm: side < SIDEBAR ? undefined : confirm?.text });
		layout = hits;
		sideScroll = scroll;
		followed = sessions[active];
		const current = sessions[active];
		const buffer = current?.term.buffer.active;
		// só as que não estão na lateral (owner 2026-12-04): a aberta já se acha clicando nela
		const view = picker ? pickerView({ ...picker, saved: picker.saved.filter((item) => !isOpen(item)), width: inner, rows, current: process.cwd(), palette }) : undefined;
		if (view) {
			picker.scroll = view.scroll;
			picker.hits = view.hits;
			picker.room = view.room;
		}
		let text = "\x1b[?2026h";
		for (let y = 0; y < rows; y++) {
			const right = view ? view.lines[y] ?? " ".repeat(inner) : buffer ? serializeLine(buffer.getLine(buffer.viewportY + y), inner, current.scratch) : " ".repeat(inner);
			const full = `${lines[y] ?? " ".repeat(side)}\x1b[2;${palette.pink}m│\x1b[0m${right}`;
			// lateral estreita não cabe a pergunta: ela ocupa a última linha da tela inteira
			const shown = confirm && side < SIDEBAR && y === rows - 1 ? `\x1b[1;${palette.pink}m${fit(` ${confirm.text}  ${t("s = sim · n = não", "s = sí · n = no", "y = yes · n = no")}`, side + 1 + inner)}\x1b[0m` : full;
			if (cache[y] !== shown) text += `\x1b[${y + 1};1H${shown}`;
			cache[y] = shown;
		}
		// os modos do teclado seguem a sessão ativa (setas no modo aplicação, texto colado entre marcadores)
		const want = { cursorKeys: Boolean(current?.term.modes.applicationCursorKeysMode), paste: Boolean(current?.term.modes.bracketedPasteMode) };
		if (want.cursorKeys !== modes.cursorKeys) text += want.cursorKeys ? "\x1b[?1h" : "\x1b[?1l";
		if (want.paste !== modes.paste) text += want.paste ? "\x1b[?2004h" : "\x1b[?2004l";
		modes = want;
		const hidden = current?.term._core?.coreService?.isCursorHidden ?? false;
		if (view && !confirm) text += `\x1b[${view.caret.y + 1};${side + 2 + view.caret.x}H\x1b[?25h`;
		else if (current && !view && !hidden && !confirm) text += `\x1b[${buffer.cursorY + 1};${side + 2 + buffer.cursorX}H\x1b[?25h`;
		else text += "\x1b[?25l";
		// ✳ só quando uma sessão que trabalhava terminou viva; fechar ou cair no meio do trabalho não é "concluiu"
		const workingNow = sessions.filter((session) => !session.exited && isWorking(session));
		if (workingNow.length) tabDone = false;
		else if (tabWasWorking.some((session) => !session.exited && sessions.includes(session))) tabDone = true;
		tabWasWorking = workingNow;
		const tab = tabTitle(sessions, frame, folder, tabDone);
		if (tab !== lastTab) { text += `\x1b]0;${tab}\x07`; lastTab = tab; }
		out.write(`${text}\x1b[?2026l`);
	};
	const schedule = () => {
		pending ??= setTimeout(render, 16);
	};
	// o relógio gira o círculo e faz piscar o card que espera a pessoa; para sozinho quando nenhum dos dois falta
	const needsClock = () => sessions.some((session, index) => (!session.exited && isWorking(session)) || (index !== active && waitsForYou(session)));
	const tick = () => {
		const busy = needsClock();
		if (busy && !spinner) spinner = setInterval(() => { frame++; schedule(); if (!needsClock()) tick(); }, 150);
		if (!busy && spinner) { clearInterval(spinner); spinner = undefined; }
	};

	const keys = {}; // estado da colagem entre pedaços (parseKeys)
	let outerFocus = true; // a janela do terminal está com o foco
	const sendFocus = (session, on) => { try { session.child.write(on ? FOCUS_IN : FOCUS_OUT); } catch { /* pty já fechado */ } };
	const select = (index) => {
		if (!sessions.length) return;
		keys.pasting = false; // um fim de colagem perdido não pode desligar os cliques para sempre
		const before = sessions[active];
		active = (index + sessions.length) % sessions.length;
		markSeen(sessions[active]); // ver a sessão tira só o destaque; a posição na fila fica (surfacedAt)
		if (before && before !== sessions[active]) { sendFocus(before, false); if (outerFocus) sendFocus(sessions[active], true); } // o foco segue a sessão ativa
		cache = [];
		schedule();
	};

	const open = (args, cwd = process.cwd(), file = undefined, extraEnv = {}) => {
		const { rows, inner } = size();
		const term = new Terminal({ cols: inner, rows, allowProposedApi: true, scrollback: 0 });
		const banner = path.join(tmpdir(), `pink-exit-${process.pid}-${++opened}.txt`); // o fechamento (logo e resumo) que a sessão escreve ao sair
		// opções do node (ex.: --no-maglev do pink24) valem também na sessão
		const child = pty.spawn(process.execPath, [...process.execArgv, CLI, ...args], { name: "xterm-256color", cols: inner, rows, cwd, env: { ...process.env, ...extraEnv, ...(themeStateFile ? { PINK_THEME_STATE: themeStateFile } : {}), PINK_MUX_CHILD: "1", PINK_MUX_BANNER: banner, PINK_PROGRAM_STATUS: "1", PI_PROGRAM_STATUS: "1" } }); // PINK_ no pacote do Pink (rebrand), PI_ no pi-tui original: o filho informa o estado sem perguntar se o terminal suporta
		// com o arquivo conhecido, a identidade é o arquivo, não a pasta inteira
		const resumed = !file && args.some((arg) => FIRST_ONLY.has(arg) || FIRST_ONLY_VALUE.has(arg.split("=")[0]));
		const session = { term, child, cwd, file, resumed, banner, started: Date.now(), title: "", working: false, attention: false, exited: false, scratch: undefined, agent: extraEnv.PINK_OPEN_AGENT };
		session.scratch = term.buffer.active.getNullCell?.();
		const isActive = () => sessions[active] === session;
		term.onTitleChange((title) => { session.title = title; schedule(); });
		term.onBell(() => { onSignal(session, "bell", isActive()); tick(); schedule(); });
		term.parser.registerOscHandler(7501, (data) => {
			const program = parseProgramStatus(data);
			if (program) {
				const changed = session.program?.state !== program.state;
				if (changed && ["blocked", "error"].includes(program.state) && !isActive()) surface(session); // sobe na lista (fila: a mais recente em cima)
				session.program = program.state === "clear" ? undefined : program;
				tick(); // liga ou desliga o giro
				schedule();
			}
			return true;
		});
		term.parser.registerOscHandler(9, (data) => {
			// escolha do /themes: grava o estado para os outros filhos; não escreve no PTY e não mexe na cor da lateral desta sessão
			const choice = themeChoiceSignal(data);
			if (choice) { applyThemeChoice(choice); return true; }
			if (String(data).startsWith("pink-theme=")) {
					const theme = themeSignal(data); // inválido: ignorado, a lateral segue com o tema anterior
					if (theme) session.theme = theme;
					schedule();
					return true;
				}
				const file = sessionFileSignal(data);
			if (file) {
				session.file = file;
				saveOpen();
				return true;
			}
			const agent = openAgentSignal(data);
			if (agent) {
				// a principal é a dona (pedido de dentro de uma sessão de agente vale para a dona dela); o mesmo agente já aberto
				// para essa dona é reaproveitado; fechado no ×, a próxima chamada abre outro
				const owner = session.agent && session.owner ? session.owner : session;
				const existing = sessions.findIndex((item) => item.agent === agent && item.owner === owner && !item.exited);
				if (existing >= 0) return select(existing), true;
				try {
					const from = openOwnerSignal(data);
					open(laterArgs(argv), session.cwd, undefined, { PINK_OPEN_AGENT: agent, ...(from ? { PINK_OPEN_OWNER: from } : {}) });
					sessions[sessions.length - 1].owner = owner;
					saveOpen();
				} catch { /* não abriu: a sessão atual segue */ }
				return true;
			}
			const background = backgroundSignal(data);
			if (background) onBackground(session, background, isActive());
			const signal = progressSignal(data);
			if (signal) onSignal(session, signal, isActive());
			tick();
			schedule();
			return true;
		});
		child._agent?.inSocket?.on("error", () => {}); /* shortcut: API interna do node-pty; EPIPE ao escrever em pty fechado derrubava o mux, trocar se o node-pty expuser o evento */
			term.onData((data) => { try { child.write(data); } catch { /* pty já fechado */ } }); // respostas às perguntas do Pink ao terminal (posição do cursor, cores)
		child.onData((data) => term.write(data, () => { if (isActive()) schedule(); }));
		child.onExit(({ exitCode, signal }) => {
			session.exited = true;
			if (!session.closing && exitCode !== 0) logChildExit(session, exitCode, signal, undefined, undefined, screenTail(term.buffer.active, 60)); // 60: o erro fatal do V8 põe a linha da causa acima da pilha nativa (~25 linhas)
			const index = sessions.indexOf(session);
			if (index < 0) return;
			const crashes = !leftOnPurpose(session, exitCode) && !quittingAll && !finished && session.file && existsSync(session.file) ? crashRestarts(exitCode, signal, session.crashes) : undefined;
			if (crashes) {
				const was = active;
				try {
					open([...laterArgs(argv), "--session", session.file], session.cwd, session.file, { PINK_CRASH_REOPEN: "1" }); // o filho avisa que a queda cortou um pedido (não reenvia)
					const fresh = sessions.pop();
					Object.assign(fresh, { crashes, title: session.title, attention: true, agent: session.agent, owner: session.owner, pin: session.pin });
						surface(fresh); // sobe na fila como os outros avisos: sem isso surfacedAt dá 0 e a sessão reaberta cai para o fim
					for (const other of sessions) if (other.owner === session) other.owner = fresh; // as sessões de agente desta seguem com ela
					sessions.splice(index, 1, fresh); // no lugar da que caiu
					term.dispose();
					cache = [];
					return select(was); // ver a sessão tira o aviso
				} catch { /* não reabriu: segue como queda sem volta */ }
			}
			sessions.splice(index, 1);
			// só fechar de propósito (×, /quit: código 0) tira da lista; erro ou morte (rede, janela fechada) mantém
			if (leftOnPurpose(session, exitCode)) saveOpen();
			// fechada no × ou em "sair do Pink": sai sem erro; saiu sozinha: espera o terminal virtual ler o resto da saída (a mensagem de erro)
			if (!sessions.length) return session.closing ? finish(0) : term.write("", () => finish(exitCode ?? 0, session));
			try { unlinkSync(session.banner); } catch { /* não saiu pelo /quit */ }
			term.dispose();
			if (active >= index && active > 0) active--;
			select(active);
			tick();
		});
		sessions.push(session);
		select(sessions.length - 1);
		if (file) saveOpen();
	};

	let finished = false;
	const finish = (code, last) => {
		if (finished) return;
		finished = true;
		for (const session of sessions) {
			try { session.child.kill(); } catch { /* já saiu */ }
		}
		out.write(`${MOUSE_OFF}${FOCUS_OFF}\x1b[?2004l\x1b[?1l\x1b[0m\x1b[?25h\x1b[?7h\x1b[?1049l\x1b]0;\x07`); // título vazio: a aba volta ao nome do shell
		// a última sessão saiu com erro (provedor errado, configuração): a mensagem dela fica no terminal, como no Pink sem lateral
		// shortcut: só a tela visível (scrollback 0); erro maior que a tela perde o começo
		if (code && last) {
			const buffer = last.term.buffer.active;
			const lines = [];
			for (let y = 0; y < last.term.rows; y++) lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
			out.write(`${lines.join("\n").trim()}\n`);
		}
		// saiu sem erro: o logo do Pink e o resumo da sessão ficam no terminal, como no Pink sem lateral
		if (!code && last) try { out.write(readFileSync(last.banner, "utf8")); } catch { /* fechou sem passar pelo /quit */ }
		for (const session of [...sessions, last]) try { if (session) unlinkSync(session.banner); } catch { /* não existe */ }
		cleanThemeDir();
		process.exit(code);
	};

	const ask = (text, yes) => {
		confirm = { text, yes };
		cache = [];
		schedule();
	};
	// sair pela lateral pede /quit à sessão (o Pink grava o fechamento e a última sessão o mostra ao sair); se ela não sair
	// em 4 s, encerra à força como antes, sem o fechamento
	const quitGently = (target) => {
		try {
			target.child.write("\x03"); // limpa o que estiver digitado (e interrompe se estiver trabalhando)
			setTimeout(() => { try { target.child.write("/quit\r"); } catch { /* já saiu */ } }, 150);
		} catch { /* já saiu */ }
		setTimeout(() => {
			if (target.exited) return;
			target.closing = true;
			try { target.child.kill(); } catch { /* já saiu */ }
		}, 4000);
	};
	// troca de idioma pela lateral: grava a escolha (as sessões releem o arquivo) e, passado o tempo da releitura, faz cada
	// sessão redesenhar a tela inteira (uma linha a menos e de volta, como num redimensionamento)
	const chooseLang = (value) => {
		if (!LANGS.includes(value)) return;
		if (forcedLang()) return ask(t(`PINK_LANG=${process.env.PINK_LANG} está fixo no ambiente; tire a variável para trocar por aqui.`, `PINK_LANG=${process.env.PINK_LANG} está fijo en el entorno; quita la variable para cambiar desde aquí.`, `PINK_LANG=${process.env.PINK_LANG} is set in the environment; unset it to switch here.`), () => {});
		if (value === savedLang() && value === LANG) return;
		try {
			mkdirSync(path.dirname(langFile()), { recursive: true });
			writeFileSync(`${langFile()}.${process.pid}.tmp`, value);
			renameSync(`${langFile()}.${process.pid}.tmp`, langFile());
		} catch { /* sem gravar, vale só nesta janela */ }
		process.env.PINK_LANG = value;
		process.env.PINK_LANG_AUTO = value;
		setMuxLang(value);
		cache = [];
		schedule();
		setTimeout(() => {
			const { rows, inner } = size();
			for (const session of sessions) {
				try {
					session.child.resize(inner, Math.max(2, rows - 1));
					setTimeout(() => { try { session.child.resize(inner, rows); } catch { /* saiu */ } }, 80);
				} catch { /* saiu */ }
			}
		}, 700);
	};
	const act = (action) => {
		const current = sessions[active];
		const index = Number(action.split(":")[1]);
		if (action === "new") return openPicker();
		if (action.startsWith("lang:")) return chooseLang(action.slice(5));
		if (action.startsWith("select:")) {
			picker = undefined;
			return select(index);
		}
		if (action.startsWith("pin:") && sessions[index]) {
			togglePin(sessions, index);
			saveOpen();
			return schedule();
		}
		if (action.startsWith("close:") && sessions[index]) {
			const target = sessions[index];
			const close = () => { target.dismissed = true; quitGently(target); }; // × vale mesmo se o filho sair com erro
			return target.working ? ask(t(`Encerrar "${sessionLabel(target.title, index, folder).name}"? Ela está trabalhando.`, `¿Cerrar "${sessionLabel(target.title, index, folder).name}"? Está trabajando.`, `Close "${sessionLabel(target.title, index, folder).name}"? It is working.`), close) : close();
		}
		if (action === "quit") {
			const all = () => {
				quittingAll = true;
				[...sessions].forEach(quitGently);
			};
			if (sessions.length > 1) return ask(t(`Sair do Pink com ${sessions.length} sessões abertas?`, `¿Salir de Pink con ${sessions.length} sesiones abiertas?`, `Quit Pink with ${sessions.length} sessions open?`), all);
			return current?.working ? ask(t("Sair do Pink? A sessão está trabalhando.", "¿Salir de Pink? La sesión está trabajando.", "Quit Pink? The session is working."), all) : all();
		}
	};

	const openPicker = () => {
		const saved = listSessions(sessionsDir());
		picker = { folders: recentFolders(saved, process.cwd()), saved, input: "", scroll: 0, error: "" };
		cache = [];
		schedule();
	};
	const closePicker = () => {
		picker = undefined;
		cache = [];
		schedule();
	};
	const startIn = (cwd, extra = [], file = undefined) => {
		const back = picker;
		picker = undefined;
		cache = [];
		try {
			open([...laterArgs(argv), ...extra], cwd, file);
		} catch {
			picker = { ...back, error: t("A sessão não abriu nesta pasta.", "La sesión no se abrió en esta carpeta.", "The session did not open in this folder.") }; // as abertas seguem
		}
		schedule();
	};
	const pickerAct = (action) => {
		const index = Number(action.split(":")[1]);
		const item = picker.saved.filter((other) => !isOpen(other))[index]; // a mesma lista da tela: sem as abertas
		if (action === "cancel") return closePicker();
		const asked = picker.asking;
		picker.asking = undefined; // qualquer outro clique desiste da exclusão
		if (action.startsWith("no:")) return schedule();
		if (action.startsWith("yes:") && item && item.file === asked && !isOpen(item)) return removeSaved(item);
		if (action.startsWith("folder:")) return startIn(picker.folders[index]);
		if (action.startsWith("resume:") && item) {
			if (isOpen(item)) {
				// shortcut: com duas sessões abertas na mesma pasta, mostra a primeira delas
				const shown = sessions.findIndex((session) => (session.file && samePath(session.file, item.file)) || samePath(session.cwd, item.cwd));
				picker = undefined;
				return select(shown);
			}
			if (!existsSync(item.cwd)) {
				picker.error = t(`A pasta desta sessão não existe mais: ${oneLine(item.cwd)}`, `La carpeta de esta sesión ya no existe: ${oneLine(item.cwd)}`, `The folder of this session no longer exists: ${oneLine(item.cwd)}`);
				return schedule();
			}
			return startIn(item.cwd, ["--session", item.file], item.file);
		}
		if (action.startsWith("delete:") && item && !isOpen(item)) picker.asking = item.file;
		schedule();
	};
	const removeSaved = (item) => {
		const shown = picker;
		shown.saved = shown.saved.filter((other) => other !== item); // some da lista já; volta se a lixeira falhar
		shown.hits = []; // os cliques antigos apontariam para o item seguinte até o próximo desenho
		shown.error = "";
		schedule();
		trashFile(item.file, sessionsDir()).then((ok) => {
			if (ok) return;
			shown.saved = [item, ...shown.saved].sort((a, b) => b.mtime - a.mtime);
			shown.error = t("Não deu para mandar a sessão para a lixeira.", "No se pudo enviar la sesión a la papelera.", "Could not move the session to the trash.");
			cache = [];
			schedule();
		});
	};
	const submitPicker = () => {
		// pasta arrastada para o terminal: aspas duplas (Windows), simples (Linux) ou espaços com \ (Mac)
		let raw = picker.input.trim().replace(/^(["'])(.*)\1$/, "$2");
		if (process.platform !== "win32") raw = raw.replace(/\\ /g, " ");
		if (!raw) return schedule();
		const target = path.resolve(process.cwd(), raw.replace(/^~(?=$|[\\/])/, homedir()));
		let folderOk = false;
		try {
			folderOk = statSync(target).isDirectory();
		} catch { /* não existe */ }
		if (!folderOk) {
			picker.error = t(`Pasta não encontrada: ${oneLine(target)}`, `Carpeta no encontrada: ${oneLine(target)}`, `Folder not found: ${oneLine(target)}`);
			return schedule();
		}
		return startIn(target);
	};
	const typeIntoPicker = (text) => {
		if (picker.asking) {
			const item = picker.saved.find((other) => other.file === picker.asking);
			picker.asking = undefined;
			if (/^[sSyY]$/.test(text) && item && !isOpen(item)) return removeSaved(item);
			return schedule();
		}
		if (text === "\x1b") return closePicker();
		const clean = text.replace(/\x1b\[20[01]~/g, "").replace(/\x1b(?:\[[0-9;?]*[A-Za-z~]|O.)/g, "");
		picker.error = "";
		for (const ch of clean) {
			if (ch === "\r" || ch === "\n") return submitPicker();
			if (ch === "\x7f" || ch === "\b") picker.input = [...picker.input].slice(0, -1).join("");
			else if (!/[\u0000-\u001f\u007f-\u009f]|\p{Cf}/u.test(ch)) picker.input += ch; // sem códigos de controle (C1 incluso) no campo
		}
		schedule();
	};

	// a primeira sessão abre antes da tela alternativa: se o terminal virtual falhar aqui (binário sem permissão, sistema sem
	// suporte), a pessoa recebe o Pink de sempre em vez de uma tela que fecha muda
	// "pink" sem sessão nem mensagem: reabre as sessões que ficaram abertas da última vez, cada uma na pasta dela
	for (const item of plainStart ? restore.sessions : []) {
		try {
			// mux reaberto depois de cair (owner 2026-11-29: "parou de novo"): cada sessão retoma o pedido que a queda cortou
			open([...argv, "--session", item.file], item.cwd, item.file, process.env.PINK_MUX_CRASHED === "1" ? { PINK_CRASH_REOPEN: "1" } : undefined);
			const agent = openAgentSignal(`pink-open-agent=${item.agent ?? ""}`); // a marca volta ao grupo de agentes (a sessão já está ligada)
			if (Number.isFinite(item.pin)) sessions[sessions.length - 1].pin = item.pin;
			if (agent) Object.assign(sessions[sessions.length - 1], { agent, ownerFile: typeof item.owner === "string" ? item.owner : undefined });
		} catch { /* esta não abriu: segue com as outras */ }
	}
	// a dona volta pelo arquivo, depois que todas reabriram
	for (const session of sessions) if (session.ownerFile) session.owner = sessions.find((other) => other.file && samePath(other.file, session.ownerFile));
	// a pasta atual sempre tem uma sessão (pink numa pasta nova começa ali); se uma reaberta já é dela, fica nessa (não a de um agente)
	const here = sessions.findIndex((session) => !session.agent && samePath(session.cwd, process.cwd()));
	if (here >= 0) select(here);
	else {
		try {
			open(argv);
		} catch {
			if (!sessions.length) { cleanThemeDir(); return runPlain(); }
		}
	}
	// sem autowrap: uma linha mais larga que a tela é cortada em vez de rolar o resto
	out.write(`\x1b[?1049h\x1b[?7l\x1b[2J\x1b[?25l${MOUSE_ON}${FOCUS_ON}`);
	watchMux();
	// o que escreve ou rola o terminal por fora do render não passa pelo cache: redesenha tudo de tempos em tempos
	setInterval(() => { if (!finished) { cache = []; schedule(); } }, 2000).unref();
	process.on("exit", () => finished || out.write(`${MOUSE_OFF}${FOCUS_OFF}\x1b[?2004l\x1b[?1l\x1b[?25h\x1b[?7h\x1b[?1049l\x1b]0;\x07`)); // finish já restaurou e pode ter escrito o erro
	process.on("SIGTERM", () => { quittingAll = true; finish(143); });
	process.on("SIGHUP", () => { quittingAll = true; finish(129); }); // janela do terminal fechada: guarda as abertas como "sair do Pink"
	process.stdin.setRawMode(true);
	process.stdin.setEncoding("utf8");
	const leftPress = (mouse) => mouse.press && mouse.button === 0;
	// um clique ou um marcador de colagem partido entre duas leituras espera o resto (até 30 ms) em vez de virar texto
	let carry = "";
	let carryTimer;
	let dragged; // sessão do card apertado na lateral: soltar sobre outro reordena
	const onInput = (chunk) => {
		if (tabDone) { tabDone = false; schedule(); }
		clearTimeout(carryTimer);
		let data = carry + chunk;
		carry = "";
		const partial = /\x1b\[[<0-9;]*$/.exec(data);
		if (partial) {
			carry = partial[0];
			data = data.slice(0, partial.index);
			carryTimer = setTimeout(() => { const rest = carry; carry = ""; if (!picker) sessions[active]?.child.write(rest); }, 30);
			if (!data) return;
		}
		handle(data);
	};
	const handle = (data) => {
		if (data.includes(FOCUS_IN) || data.includes(FOCUS_OUT)) { // foco da janela: não é tecla, vai só como foco para a sessão ativa
			outerFocus = data.lastIndexOf(FOCUS_IN) > data.lastIndexOf(FOCUS_OUT);
			data = data.split(FOCUS_IN).join("").split(FOCUS_OUT).join("");
			if (sessions[active]) sendFocus(sessions[active], outerFocus);
			if (outerFocus) { cache = []; schedule(); } // voltou à janela: redesenha na hora
			if (!data) return;
		}
		const parts = parseKeys(data, keys);
		if (confirm) {
			const mice = parts.filter((part) => part.mouse);
			const mouse = mice.find((part) => leftPress(part.mouse))?.mouse;
			if (mice.length && !mouse && mice.length === parts.length) return; // só soltar o botão, roda ou movimento
			// clique: sim/não da lateral (fora da lateral desiste); tecla: só s/y isolado confirma (Enter por hábito não fecha tudo)
			const choice = mouse ? (mouse.x <= size().side ? hitAt(layout, mouse.x - 1, mouse.y - 1) : "no") : /^[sSyY]$/.test(data) ? "yes" : "no";
			if (choice !== "yes" && choice !== "no") return; // clique na lateral fora dos botões
			const { yes } = confirm;
			confirm = undefined;
			cache = [];
			if (choice === "yes") yes();
			return schedule();
		}
		const { side } = size();
		for (const part of parts) {
			const current = sessions[active];
			if (dragged && part.mouse && !part.mouse.press && part.mouse.button === 0) {
				const from = dragged;
				dragged = undefined;
				const over = part.mouse.x <= side ? hitAt(layout, part.mouse.x - 1, part.mouse.y - 1) : undefined;
				const to = /^(select|pin|close):/.test(over) ? sessions[Number(over.split(":")[1])] : undefined;
				if (sessions.includes(from) && dropPin(sessions, from, to)) { saveOpen(); schedule(); }
				if (part.mouse.x <= side) continue;
			}
			if (picker && part.forward) typeIntoPicker(part.forward);
			else if (part.forward) current?.child.write(part.forward);
			else if (picker && part.mouse.x > side + 1) {
				// seletor aberto: clique escolhe, roda rola a lista; nada vai para a sessão
				if (part.mouse.button === 64 || part.mouse.button === 65) {
					picker.scroll += part.mouse.button === 64 ? -3 : 3;
					schedule();
				} else if (leftPress(part.mouse)) {
					const action = hitAt(picker.hits ?? [], part.mouse.x - side - 2, part.mouse.y - 1);
					if (action) pickerAct(action);
				}
			} else if (part.mouse.x <= side && (part.mouse.button === 64 || part.mouse.button === 65)) {
				sideScroll += part.mouse.button === 64 ? -1 : 1;
				schedule();
			} else if (part.mouse.x <= side) {
				const action = leftPress(part.mouse) && hitAt(layout, part.mouse.x - 1, part.mouse.y - 1);
				if (action && action.startsWith("select:")) dragged = sessions[Number(action.slice(7))];
				if (action) act(action);
			} else if (part.mouse.x > side + 1 && current && (ALWAYS_FORWARD_MOUSE || current.term.modes.mouseTrackingMode !== "none")) {
				// shortcut: repassa sempre em SGR; um filho que pedir outro formato de mouse não entende (o Pink não usa mouse)
				current.child.write(`\x1b[<${part.mouse.button};${part.mouse.x - side - 1};${part.mouse.y}${part.mouse.press ? "M" : "m"}`);
			}
		}
	};
	process.stdin.on("data", onInput);
	out.on("resize", () => {
		const { rows, inner } = size();
		for (const session of sessions) {
			session.term.resize(inner, rows);
			try { session.child.resize(inner, rows); } catch { /* o processo saiu e o aviso de saída ainda não chegou */ }
		}
		cache = [];
		out.write("\x1b[2J");
		schedule();
	});
}

// só roda quando é o programa chamado (o teste importa as funções sem abrir nada)
const invoked = (() => {
	try {
		return realpathSync(process.argv[1] ?? "") === realpathSync(fileURLToPath(import.meta.url)); // no Linux/Mac o bin do npm é um link
	} catch {
		return false;
	}
})();
// PINK_NODE aponta outro node.exe (ex.: o 24 LTS, porque o 26 quebra nativamente no Windows): o Pink reabre nele
// o Windows Terminal aberto antes da variável não a repassa às abas novas: lê do registro (HKCU\Environment) quando falta
export function registryEnv(name, platform = process.platform, run = spawnSync) {
	if (platform !== "win32") return undefined;
	try {
		const out = run("reg", ["query", "HKCU\\Environment", "/v", name], { encoding: "utf8", windowsHide: true, timeout: 3000 }).stdout ?? "";
		const match = new RegExp(`^\\s*${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+?)\\s*$`, "mi").exec(out);
		return match ? match[1].replace(/%([^%]+)%/g, (all, key) => process.env[key] ?? all) : undefined;
	} catch {
		return undefined;
	}
}
export function otherNode(env = process.env, current = process.execPath, fromRegistry = registryEnv) {
	const wanted = env.PINK_NODE || fromRegistry("PINK_NODE");
	if (!wanted || !existsSync(wanted)) return undefined;
	try {
		return realpathSync(wanted).toLowerCase() === realpathSync(current).toLowerCase() ? undefined : wanted;
	} catch {
		return undefined;
	}
}
// o mux que cai (queda nativa) é reaberto por um processo leve acima dele, com a lista de sessões salva, até 3 vezes em 10 min
// (owner 2026-11-29: "consigo usar o resto normalmente"; seja node-pty, V8 ou hardware, o trabalho não fecha)
export function supervise(argv, run, log = () => {}, now = Date.now) {
	let crashes = [];
	let args = argv;
	let crashed = false;
	for (;;) {
		const status = run(args, crashed);
		const next = crashRestarts(status, undefined, crashes, now());
		if (!next) return status;
		crashes = next;
		log(`mux caiu (código ${exitCodeText(status)}) e foi reaberto · ${next.length}/3 em 10 min`);
		crashed = true;
		args = laterArgs(argv); // reabre as sessões salvas sem repetir a mensagem inicial nem o --session
	}
}
const relaunch = invoked && otherNode();
const supervised = invoked && process.env.PINK_MUX_SUPERVISED !== "1" && wantsMux(process.argv.slice(2), process.env, Boolean(process.stdin.isTTY && process.stdout.isTTY));
if (relaunch || supervised) {
	// PINK_NODE vai junto: o filho já está no node certo e não consulta o registro de novo
	const env = { ...process.env, ...(relaunch ? { PINK_NODE: relaunch } : {}), ...(supervised ? { PINK_MUX_SUPERVISED: "1" } : {}) };
	// erro fatal do V8 (memória esgotada, 0x80000003) deixa o relatório do Node na pasta do agente; o mux repassa os mesmos
	// argumentos às sessões, então elas também deixam
	const reportDir = process.env.PINK_CODING_AGENT_DIR || path.join(homedir(), ".pink", "agent");
	const has = (flag) => process.execArgv.some((arg) => arg.startsWith(flag));
	const report = has("--report-on-fatalerror") ? [] : ["--report-on-fatalerror", ...(has("--report-directory") ? [] : [`--report-directory=${reportDir}`])];
	// 2026-12-11: 'Fatal error in , line 0 / unreachable code' (V8, Node 24) derrubava sessoes abertas por `pink` (sem o pink24);
	// o mux liga --no-maglev e --max-opt=1 sozinho, em qualquer launcher (PINK_V8_GUARD=0 desliga)
	const guard = process.env.PINK_V8_GUARD === "0" || Number(process.versions.node.split(".")[0]) < 22 ? [] : ["--no-maglev", "--max-opt=1"].filter((flag) => !has(flag.split("=")[0]));
	const run = (args, crashed = false) => spawnSync(relaunch || process.execPath, [...process.execArgv, ...guard, ...report, process.argv[1], ...args], { stdio: "inherit", env: crashed ? { ...env, PINK_MUX_CRASHED: "1" } : env }).status ?? 1;
	process.on("SIGINT", () => {}); // o Ctrl+C é do mux, não deste processo
	const status = supervised ? supervise(process.argv.slice(2), run, (text) => logMux(text, process.env)) : run(process.argv.slice(2));
	if (supervised && status) process.stdout.write("\x1b[?7h"); // o mux morreu sem restaurar: religa o autowrap
	process.exit(status);
} else if (invoked) await main();
