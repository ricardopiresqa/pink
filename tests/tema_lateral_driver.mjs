// tema da lateral (1.0.98): themeSignal, sidebarPalette, sidebar() com palette e o OSC 9;pink-theme que pink-ui.ts emite.
// Sem PTY: o "terminal" é um stdout falso com isTTY, só para capturar o que o install() escreve. Uso: node tema_lateral_driver.mjs <raiz do Pink>
import { pathToFileURL } from "node:url";
import path from "node:path";

const [root] = process.argv.slice(2);
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const out = {};

// 1) themeSignal: válido e lixo
const bom = "pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,dark";
out.valido = mux.themeSignal(bom);
out.lixo = ["", "x", "pink-theme=", "pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878", "pink-theme=fff,a8a8b8,4a4a5c,201e26,ff7878,dark", "pink-theme=ff6eb,a8a8b8,4a4a5c,201e26,ff7878,dark", "pink-theme=#ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,dark", "pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,neon", "pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,dark,extra", "pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff787g,dark", "pink-session=/x/y.jsonl"].map((text) => mux.themeSignal(text) === undefined);
out.indefinido = mux.themeSignal(undefined) === undefined;

// 2) sidebarPalette: sem tema = constantes; com tema = as cores do tema em ANSI truecolor
out.paletaSemTema = mux.sidebarPalette(undefined);
const tema = mux.themeSignal("pink-theme=22aa44,888888,333333,101820,ff0000,dark");
out.paletaTema = mux.sidebarPalette(tema);

// 3) sidebar() com e sem palette: sem palette = igual ao padrão; com palette = cores do tema; DONE_BG fixo
const sessoes = (ps) => [
	{ title: "pink - sessao1 - pasta1", started: Date.parse("2026-12-11T10:00:00"), cwd: "C:\\proj\\pasta1" },
	{ title: "pink - sessao2 - pasta2", started: Date.parse("2026-12-11T10:00:00"), cwd: "C:\\proj\\pasta2", attention: true, surfaced: 1 },
	{ title: "pink - sessao3 - pasta3", started: Date.parse("2026-12-11T10:00:00"), cwd: "C:\\proj\\pasta3" },
];
const raw = (palette) => mux.tabBand({ sessions: sessoes(), active: 0, width: 60, rows: 60, blink: true, ...(palette ? { palette } : {}) }).lines.join("\n");
const semPalette = raw(undefined);
const comPaletteDefault = raw(mux.sidebarPalette(undefined));
const comTema = raw(mux.sidebarPalette(tema));
out.padraoIgual = semPalette === comPaletteDefault;
out.padraoTemConstantes = semPalette.includes("38;2;255;110;180") && semPalette.includes("48;2;73;36;61");
out.temaTemCores = comTema.includes("38;2;34;170;68") && comTema.includes("48;2;21;68;43");  // a faixa nao tem cartao: so cor da aba e do ativo
out.temaSemConstantes = !comTema.includes("38;2;255;110;180") && !comTema.includes("48;2;73;36;61");  // o cartao padrao saiu da faixa: nao se mede mais
out.doneFixo = comTema.includes("48;2;92;66;24") && semPalette.includes("48;2;92;66;24");
out.textoIgual = strip(semPalette) === strip(comTema); // só a cor muda; o texto e a ordem não

// 4) o que pink-ui.ts emite (install + session_start + 150 ms) entra no themeSignal e vira a palette certa
const fake = { write: (text) => (captured.push(String(text)), true), isTTY: true };
const captured = [];
const realWrite = process.stdout.write;
const realTTY = process.stdout.isTTY;
process.env.PINK_MUX_CHILD = "1";
process.stdout.write = fake.write;
Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const cores = { accent: "\x1b[38;2;34;170;68m", muted: "\x1b[38;2;136;136;136m", borderMuted: "\x1b[38;2;51;51;51m", error: "\x1b[38;2;255;0;0m" };
const fundos = { userMessageBg: "\x1b[48;2;16;24;32m" };
const theme = { appearance: "dark", getFgAnsi: (name) => cores[name] ?? "", getBgAnsi: (name) => fundos[name] ?? "" };
const handlers = {};
const fakePink = new Proxy({ on: (ev, fn) => ((handlers[ev] ??= []).push(fn)), exec: () => Promise.resolve({ stdout: "" }) }, { get: (t, p) => (p in t ? t[p] : () => undefined) });
try {
	const ctxUi = new Proxy({ theme }, { get: (t, p) => (p in t ? t[p] : () => undefined) }); // o resto da interface é falso: só o tema importa aqui
	const ctx = { cwd: process.cwd(), hasUI: false, ui: ctxUi };
	ui.install(fakePink, ctx, { CustomEditor: class {}, SessionManager: class {}, version: "t" });
	for (const fn of handlers.session_start ?? []) Promise.resolve().then(() => fn({}, ctx)).catch(() => undefined);
} catch (e) {
	out.installErro = String(e?.message ?? e).slice(0, 120);
}
await new Promise((resolve) => setTimeout(resolve, 400));
process.stdout.write = realWrite;
Object.defineProperty(process.stdout, "isTTY", { value: realTTY, configurable: true });
delete process.env.PINK_MUX_CHILD;
const osc = captured.map((text) => /\x1b\]9;(pink-theme=[^\x07]*)\x07/.exec(text)?.[1]).find(Boolean);
out.emitido = osc ?? null;
const lido = osc ? mux.themeSignal(osc) : undefined; // o handler do mux recebe o payload com o prefixo pink-theme=
out.emitidoLido = lido ?? null;
out.emitidoPaleta = lido ? mux.sidebarPalette(lido).pink : null;

console.log(JSON.stringify(out));
