// Driver PTY do mux para o filtro de C1 (item 6) e a marca de saida (item 5), com um filho falso no lugar do Pink.
// argv: [2] pasta dist (contem mux/pink.mjs), [3] pasta de dados nova, [4] modo: "c1" ou "sair",
//       [5] caminho da marca para PINK_SAIR_MARCA ("-" = nao define), [6] caminho do filho falso.
// Imprime uma linha JSON com os fatos; quem confere e tests/test_pink_saida_pty_1124.py.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const [, , DIST, DATA, MODO, MARCA, FILHO] = process.argv;
const W = 100, H = 30;
const require = createRequire(path.join(path.resolve(DIST, ".."), "package.json"));
const pty = require("node-pty");
const { Terminal } = require("@xterm/headless");
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const agentDir = path.join(DATA, "agente");
const trab = path.join(DATA, "trab");
const fatos = { modo: MODO };

mkdirSync(path.join(agentDir, "sessions"), { recursive: true });
mkdirSync(trab, { recursive: true });
const file = path.join(agentDir, "sessions", "s00.jsonl");
writeFileSync(file, "");
writeFileSync(path.join(agentDir, "sessions", "abertas.json"), JSON.stringify({ sessions: [{ file, cwd: trab }] }));

const term = new Terminal({ cols: W, rows: H, allowProposedApi: true, scrollback: 0 });
const env = { ...process.env, PINK_CODING_AGENT_DIR: agentDir, PINK_LANG: "pt", PINK_LOCAL_AI: "0", LANG: "pt_BR.UTF-8", PINK_MUX_CLI: FILHO };
for (const k of ["PINK_MUX_CHILD", "PINK_MUX_SUPERVISED", "PINK_SAIR_MARCA", "NO_COLOR", "FORCE_COLOR"]) delete env[k];
// PINK_NODE igual ao node em uso: sem relançamento (o registro do Windows traz outro node e o mux se relança, perdendo PINK_SAIR_MARCA)
env.PINK_NODE = process.execPath;
// com TTY o mux se relança como supervisor, que troca a marca pela dele; PINK_MUX_SUPERVISED=1 faz o mux ler a marca do ambiente
if (MARCA !== "-") { env.PINK_SAIR_MARCA = MARCA; env.PINK_MUX_SUPERVISED = "1"; }
const proc = pty.spawn(process.execPath, [path.join(DIST, "mux", "pink.mjs")], { name: "xterm-256color", cols: W, rows: H, cwd: trab, env });
let exited;
proc.onData((d) => term.write(d));
proc.onExit(({ exitCode }) => { exited = exitCode; });
const linhas = () => Array.from({ length: H }, (_, y) => term.buffer.active.getLine(y)?.translateToString(true) ?? "");
const tela = () => linhas().join("\n");
const until = async (pred, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return true; await sleep(150); } return pred(); };
const matou = () => { try { execFileSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} };

try {
	fatos.filhoApareceu = await until(() => tela().includes("acentos"), 25000);
	fatos.acentosIguais = linhas().some((l) => l.includes("acentos ação ✱ 📦 ┌─┐ fim"));
	if (MODO === "c1") {
		await sleep(2500);
		fatos.perguntaSair = tela().includes("Sair do Pink?");
		fatos.textoVisivel = tela().includes("pink-quit-all"); // o C1 aparece como texto se o filtro nao o tirar
	} else {
		await sleep(2000); // o mux precisa terminar de montar a tela antes do comando
		proc.write("/sair-do-pink\r");
		fatos.pediu = await until(() => tela().includes("Sair do Pink?"), 15000);
		fatos.telaAntesS = linhas().filter((l) => l.trim()).slice(-4);
		proc.write("s");
		fatos.saiu = await until(() => exited !== undefined, 15000);
		fatos.telaFinal = linhas().filter((l) => l.trim()).slice(-6);
		fatos.codigoSaida = exited ?? null;
		const sessoes = path.join(agentDir, "sessions");
		fatos.marcasNaPasta = readdirSync(sessoes).filter((n) => n.startsWith("sair-pedido-"));
		fatos.marcaPassada = env.PINK_SAIR_MARCA ?? null;
	}
} finally {
	matou();
}
process.stdout.write(JSON.stringify(fatos) + "\n");
process.exit(0); // o pty segura o event loop depois do kill
