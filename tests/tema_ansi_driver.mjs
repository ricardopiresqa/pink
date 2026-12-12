// Paleta no ANSI cru (1.0.98): sidebar() e pickerView() com a palette da sessão ativa; DONE_BG e vermelhos fixos;
// LIGHT vira light; markSeen sem seenState; A3: sendTheme não manda nada quando o ctx ficou velho. Sem PTY.
// Uso: node tema_ansi_driver.mjs <raiz do Pink>. Saída: uma linha JSON.
import { pathToFileURL } from "node:url";
import path from "node:path";

const [root, modo] = process.argv.slice(2);
const controle = modo === "controle";
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const out = {};

const temaVerde = mux.themeSignal("pink-theme=22aa44,888888,333333,101820,ff0000,dark");
const temaAzul = mux.themeSignal("pink-theme=3366ff,888888,333333,101820,ff0000,dark");
const palVerde = mux.sidebarPalette(temaVerde);
const palAzul = mux.sidebarPalette(temaAzul);
const palPadrao = mux.sidebarPalette(undefined);
const sess = (n, extra = {}) => ({ title: `pink - sessao${n} - pasta${n}`, started: Date.parse("2026-12-11T10:00:00"), cwd: `C:\\proj\\pasta${n}`, ...extra });
const lista = () => [sess(1), sess(2, { attention: true, surfaced: 1 }), sess(3)];
const ansi = (palette, extra = {}) => mux.sidebar({ sessions: lista(), active: 0, width: 60, rows: 40, blink: true, ...(palette ? { palette } : {}), ...extra }).lines.join("\n");

// 1) sem tema: a rosa de sempre; com tema: a cor do tema; o ▌ da sessão ativa usa a cor e o fundo dela
const padrao = ansi(undefined);
const verde = ansi(palVerde);
out.semTemaRosa = padrao.includes("38;2;255;110;180") && padrao.includes("48;2;73;36;61");
out.temaVerdeCor = verde.includes("38;2;34;170;68") && verde.includes("48;2;21;68;43") && verde.includes("48;2;33;40;48");
out.temaSemRosa = !verde.includes("38;2;255;110;180") && !verde.includes("48;2;73;36;61") && !verde.includes("48;2;32;30;38");
out.barraAtivaComTema = verde.includes("\x1b[48;2;21;68;43;38;2;34;170;68m▌");
out.novaSessaoComTema = verde.includes("\x1b[1;38;2;34;170;68m") && verde.includes("nova sess");

// 2) trocar a sessão ativa troca a palette: o mesmo sidebar com outra palette pinta com a outra cor
const azul = ansi(palAzul);
out.trocaPaleta = azul.includes("38;2;51;102;255") && !azul.includes("38;2;34;170;68");

// 3) DONE_BG (sessão que terminou, piscando) e vermelhos ficam fixos com qualquer tema
out.doneFixo = verde.includes("48;2;92;66;24") && padrao.includes("48;2;92;66;24");
const texto = (view) => view.lines.join("\n"); // pickerView devolve {lines, hits, caret, scroll, room}
const erro = mux.pickerView({ folders: [], saved: [], width: 60, rows: 20, error: "pasta não existe", palette: palVerde });
out.errosFixos = texto(erro).includes("38;2;255;120;120");

// 4) pergunta da lateral (confirmação) pinta com a cor do tema da sessão ativa
const pergunta = ansi(palVerde, { confirm: "Fechar a sessão?" });
out.confirmacaoComTema = pergunta.includes("1;38;2;34;170;68m") && pergunta.includes("Fechar a sessão?");

// 5) seletor de pasta (pickerView): cor do tema e rosa sem tema
const seletorTema = texto(mux.pickerView({ folders: [], saved: [], width: 60, rows: 20, palette: palVerde }));
const seletorPadrao = texto(mux.pickerView({ folders: [], saved: [], width: 60, rows: 20 }));
out.seletorTema = seletorTema.includes("38;2;34;170;68") && !seletorTema.includes("38;2;255;110;180");
out.seletorPadrao = seletorPadrao.includes("38;2;255;110;180");

// 6) B7: appearance LIGHT vira light (a base da mistura é preta, não branca)
const light = mux.themeSignal("pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,LIGHT");
out.lightMinusculo = light?.appearance === "light";
out.lightCardBg = mux.sidebarPalette(light).cardBg === "48;2;30;28;35";
out.darkCardBg = mux.sidebarPalette(mux.themeSignal("pink-theme=ff6eb4,a8a8b8,4a4a5c,201e26,ff7878,dark")).cardBg === "48;2;48;46;53";

// 7) seenState removido: markSeen só tira o destaque
const visto = { attention: true, surfaced: 7 };
mux.markSeen(visto);
out.semSeenState = !("seenState" in visto) && visto.attention === false && visto.surfaced === 7;

// 8) A3: sendTheme com o ctx velho (ui lança) não manda cor nenhuma; o aviso de tema volta quando o ctx serve de novo
process.env.PINK_MUX_CHILD = "1";
const capturado = [];
const escrever = process.stdout.write;
const tty = process.stdout.isTTY;
process.stdout.write = (texto) => (capturado.push(String(texto)), true);
Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
let velho = false;
const theme = { appearance: "dark", getFgAnsi: () => "\x1b[38;2;34;170;68m", getBgAnsi: () => "" };
const ctxUi = new Proxy({}, { get(t, p) { if (velho) throw new Error("ctx is stale"); return p === "theme" ? theme : () => undefined; } });
const ctx = { cwd: process.cwd(), hasUI: false, ui: ctxUi };
const handlers = {};
const fakePink = new Proxy({ on: (ev, fn) => ((handlers[ev] ??= []).push(fn)), exec: () => Promise.resolve({ stdout: "" }) }, { get: (t, p) => (p in t ? t[p] : () => undefined) });
try {
	ui.install(fakePink, ctx, { CustomEditor: class {}, SessionManager: class {}, version: "t" });
	velho = !controle; // o ctx da instalação ficou velho antes do primeiro envio (com "controle", ele segue vivo e tem de enviar)
	for (const fn of handlers.session_start ?? []) Promise.resolve().then(() => fn({}, ctx)).catch(() => undefined);
	await new Promise((resolve) => setTimeout(resolve, 400));
} catch (error) {
	out.installErro = String(error?.message ?? error).slice(0, 120);
}
const temaEnviado = (texto) => /\x1b\]9;pink-theme=/.test(texto);
if (controle) out.controleEnvia = capturado.filter(temaEnviado).length > 0; // controle: sem o ctx velho, o tema sai (o teste não passa por vazio)
else out.ctxVelhoNaoEnvia = capturado.filter(temaEnviado).length === 0;
process.stdout.write = escrever;
Object.defineProperty(process.stdout, "isTTY", { value: tty, configurable: true });
delete process.env.PINK_MUX_CHILD;

console.log(JSON.stringify(out));
