// Driver PTY das abas (critérios 6 e 7) num Pink de verdade: mux e filho do pacote de out\ (extraido numa pasta temporaria).
// argv: [2] pasta dist do pacote (contem mux/pink.mjs), [3] largura, [4] pasta de dados isolada (vazia ou nova).
// Imprime uma linha JSON com os fatos; quem confere e tests/test_pink_abas_pty.py.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const [, , DIST, W_ARG, DATA] = process.argv;
const W = Number(W_ARG), H = 30;
const pkgRoot = path.resolve(DIST, "..");
const require = createRequire(path.join(pkgRoot, "package.json"));
const pty = require("node-pty");
const { Terminal } = require("@xterm/headless");
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const agentDir = path.join(DATA, "agente");
const trab = path.join(DATA, "trab");
const listFile = path.join(agentDir, "sessions", "abertas.json");
const NOMES = ["alfa", "beta", "gama", "delta", "epsilon", "zeta", "eta", "teta", "iota", "kappa"];
const fatos = { largura: W };

function prepara(nomes) {
	mkdirSync(path.join(agentDir, "sessions"), { recursive: true });
	mkdirSync(trab, { recursive: true });
	const sessions = nomes.map((nome, i) => {
		const file = path.join(agentDir, "sessions", `s${String(i).padStart(2, "0")}.jsonl`);
		if (!existsSync(file)) writeFileSync(file, "");
		const cwd = path.join(trab, nome);
		mkdirSync(cwd, { recursive: true });
		return { file, cwd };
	});
	writeFileSync(listFile, JSON.stringify({ sessions }));
}

class Mux {
	constructor() {
		this.term = new Terminal({ cols: W, rows: H, allowProposedApi: true, scrollback: 0 });
		const env = { ...process.env, PINK_CODING_AGENT_DIR: agentDir, PINK_LANG: "pt", PINK_LOCAL_AI: "0", LANG: "pt_BR.UTF-8" };
		for (const k of ["PINK_MUX_CHILD", "PINK_MUX_SUPERVISED", "PINK_OPEN_AGENT", "PINK_MUX_CLI", "NO_COLOR", "FORCE_COLOR"]) delete env[k];
		this.proc = pty.spawn(process.execPath, [path.join(DIST, "mux", "pink.mjs")], { name: "xterm-256color", cols: W, rows: H, cwd: trab, env });
		this.exited = undefined;
		this.proc.onData((d) => this.term.write(d));
		this.proc.onExit(({ exitCode }) => { this.exited = exitCode; });
	}
	write(s) { this.proc.write(s); }
	line(y) { return this.term.buffer.active.getLine(y)?.translateToString(true) ?? ""; }
	band() { return this.line(0); }
	rows() { return Array.from({ length: H }, (_, y) => this.line(y)); }
	async until(pred, ms = 20000) {
		const t0 = Date.now();
		while (Date.now() - t0 < ms) { if (pred()) return true; await sleep(150); }
		return pred();
	}
	kill() { try { execFileSync("taskkill", ["/pid", String(this.proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
}

const press = (x, y, b = 0) => `\x1b[<${b};${x};${y}M`;
const release = (x, y, b = 0) => `\x1b[<${b};${x};${y}m`;
const colOf = (text, needle) => { const i = text.indexOf(needle); return i < 0 ? -1 : i + 1; };
// cada aba tem o rotulo "Sessão N": a coluna da k-esima aba (base 0) e o clique nela
const colAba = (text, k) => { const achados = [...text.matchAll(/Sessão \d/g)]; return achados[k] ? achados[k].index + 1 : -1; };
const abas = (text) => [...text.matchAll(/Sessão \d/g)].length;
const nomesNaFaixa = (band) => NOMES.filter((n) => band.includes(n));
const ordemNaFaixa = (band) => nomesNaFaixa(band).sort((a, b) => band.indexOf(a) - band.indexOf(b));

// ---- cenario principal: 4 sessoes; faixa, ordem, cursor, clique, arrastar, alt+x, /sair-do-pink e reabrir
prepara(NOMES.slice(0, 4));
let m = new Mux();
fatos.abriu = await m.until(() => m.band().includes("Sessão"));
await sleep(6000); // o filho do Pink leva alguns segundos para ouvir o teclado
fatos.faixa = m.band();
fatos.semColuna = !m.rows().slice(1).some((l) => /^ ?[·✳]? ?(alfa|beta)\s{2,}/.test(l) && l.trim().length < 30);
fatos.xNaAberta = (fatos.faixa.match(/×/g) || []).length;
fatos.abasInicio = abas(fatos.faixa);

// 6a) cursor: texto digitado aparece na conversa (fora da faixa)
m.write("ola mux");
await m.until(() => m.rows().slice(1).some((l) => l.includes("ola mux")));
fatos.digitado = m.rows().slice(1).some((l) => l.includes("ola mux"));
m.write("\x15"); // apaga a linha
await sleep(300);

// 6b) clique numa aba (beta) troca a sessao ativa; a conversa segue na largura toda
const colBeta = colAba(m.band(), 1);
if (colBeta > 0) { m.write(press(colBeta, 1) + release(colBeta, 1)); await sleep(800); }
fatos.apósClique = m.band();
fatos.cliqueMudouAtiva = fatos.apósClique !== fatos.faixa;

// 6c) roda na faixa troca de aba sem estourar
m.write(`\x1b[<65;${Math.floor(W / 2)};1M`);
await sleep(400);
fatos.rodaFaixaOk = m.band().length > 0 && !m.band().includes("undefined");

// 6d) botao "+ nova sessao" abre o seletor; clique numa aba com o seletor aberto fecha o seletor
const colMais = colOf(m.band(), "+ nova") > 0 ? colOf(m.band(), "+ nova") : colOf(m.band(), "+");
if (colMais > 0) { m.write(press(colMais, 1) + release(colMais, 1)); await sleep(900); }
fatos.seletorAberto = m.rows().slice(1, 8).join("\n").length > 0 && m.band() !== fatos.apósClique;
fatos.bandaSeletor = m.band();
const colAba0 = colAba(m.band(), 0);
if (colAba0 > 0) { m.write(press(colAba0, 1) + release(colAba0, 1)); await sleep(800); }
fatos.depoisClickAba = m.band();
fatos.seletorFechado = m.band() !== fatos.bandaSeletor;

// 4) arrastar: pega "gama" e solta sobre "alfa"; a ordem muda e a lista grava
const colGama = colAba(m.band(), 2);
const colPrimeira = colAba(m.band(), 0);
if (colGama > 0 && colPrimeira > 0) {
	m.write(press(colGama, 1) + `\x1b[<32;${colGama + 1};1M` + `\x1b[<32;${colPrimeira};1M` + release(colPrimeira, 1));
	await sleep(900);
}
fatos.ordemDepoisArrasto = m.band();
await sleep(600);
const gravada = JSON.parse(readFileSync(listFile, "utf8")).sessions.map((s) => path.basename(s.cwd));
fatos.gravadaDepoisArrasto = gravada;
// 4b) arrastar com o botao preso e soltar fora da faixa (na conversa): a ordem nao muda
const antesFora = m.band();
const colSeg = colAba(antesFora, 1);
if (colSeg > 0) {
	m.write(press(colSeg, 1) + `\x1b[<32;${colSeg + 1};1M` + `\x1b[<32;${colSeg + 1};15M` + release(colSeg + 1, 15));
	await sleep(900);
}
fatos.ordemSoltaForaDaFaixa = colSeg > 0 && ordemNaFaixa(antesFora).join("|") === ordemNaFaixa(m.band()).join("|");

// 7a) alt+x: confirmacao; "n" cancela e o mux segue
m.write("\x1bx");
await m.until(() => /sim|sí/.test(m.band()));
fatos.altXPede = await m.until(() => /sim|sí|yes/.test(m.band()), 15000);
m.write("n");
await sleep(800);
fatos.naoSaiComN = m.exited === undefined && !/sim|sí/.test(m.band());

// 7b) /sair-do-pink digitado na conversa: pede a confirmacao (sessao ativa)
m.write("/sair-do-pink\r");
const pediu = await m.until(() => /sim|sí|yes/.test(m.band()), 15000);
fatos.comandoPede = pediu;
m.write("s");
fatos.saiComS = await m.until(() => m.exited !== undefined, 15000);
fatos.faixaAntesDeSair = fatos.faixaAntesDeSair ?? "";
m.kill();

// 7c) reabre na proxima vez com as mesmas abas e a ordem gravada
const ordemGravadaCheca = JSON.parse(readFileSync(listFile, "utf8")).sessions.map((s) => path.basename(s.cwd));
fatos.listaAposSair = ordemGravadaCheca;
m = new Mux();
fatos.reabriu = await m.until(() => m.band().includes("Sessão"), 20000);
await sleep(6000);
fatos.faixaReaberta = m.band();
m.kill();

console.log(JSON.stringify(fatos));
process.exit(0);
