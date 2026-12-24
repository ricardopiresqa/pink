// Tema único (1.0.100, rodada de refazer 2026-12-11): o driver NÃO declara nenhuma variável do mux (lastTheme, themeDir,
// themeState, themeTimer…). Os trechos de main() do mux (estado do tema, OSC, lateral e a abertura da sessão) são lidos do
// próprio arquivo e montados numa única função em modo estrito: um identificador que o mux não declarou dá ReferenceError.
// Sem PTY, sem node-pty, sem mux real em execução. fs, relógio e Date.now são injetados.
// Uso: node tema_unico_driver.mjs <raiz do Pink> <pasta temporária>. Saída: uma linha JSON.
import { execFileSync } from "node:child_process";
import { register } from "node:module";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

delete process.env.PINK_SUBAGENT;
delete process.env.PINK_MUX_CHILD;
register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root, scratch] = process.argv.slice(2);
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const pinkui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const muxText = fs.readFileSync(path.join(root, "mux", "pink.mjs"), "utf8");
const out = {};

// trecho do mux entre dois marcadores (o texto que roda é o do arquivo)
const trecho = (inicio, fim) => {
	const a = muxText.indexOf(inicio);
	const b = muxText.indexOf(fim, a);
	if (a < 0 || b < 0) throw new Error(`marcador não achado: ${inicio}`);
	return muxText.slice(a, b);
};
const TRECHO_ESTADO = trecho("// tema único (1.0.100): o mux guarda", "// fechamentos de um mux que morreu");
const TRECHO_OSC = trecho("const choice = themeChoiceSignal(data);", 'if (String(data).startsWith("pink-theme="))');
const TRECHO_LATERAL = (() => {
	const a = muxText.indexOf("if (sessions[active]?.theme) lastTheme");
	const fim = "const palette = sidebarPalette(sessions[active]?.theme ?? lastTheme);";
	const b = muxText.indexOf(fim);
	if (a < 0 || b < 0) throw new Error("trecho da lateral não achado");
	return muxText.slice(a, b + fim.length);
})();
const TRECHO_ABRIR = trecho("const here = sessions.findIndex", "out.write(`\\x1b[?1049h");

// fábrica: o corpo é o do mux (estado + OSC + lateral + abertura); só as dependências vêm de fora
const fabricaSrc = (estado) => `"use strict";
const { mkdtempSync, writeFileSync, renameSync, unlinkSync, rmSync, utimesSync, randomBytes, logMux, setTimeout, clearTimeout, themeRunBase, themeChoiceSignal, nextThemeState, recolherTemasAntigos, restringirAcl, quitSignal, path, sidebarPalette, sessions, samePath, select, open, runPlain, argv, existsSync } = deps;
${estado}
const oscHandler = (data) => {
${TRECHO_OSC}
return false;
};
const render = (sessions, active) => {
${TRECHO_LATERAL}
return palette;
};
const abrir = () => {
${TRECHO_ABRIR}
return "CONTINUA";
};
return {
	estado: () => ({ revision: themeState.revision, theme: themeState.theme }),
	get dir() { return themeDir; },
	get file() { return themeStateFile; },
	applyThemeChoice, publishTheme, cleanThemeDir, oscHandler, render, abrir,
};`;
const fabrica = (estado = TRECHO_ESTADO) => new Function("deps", fabricaSrc(estado));

// relógio falso (por mux): timers em fila, disparados por proximo()
let agora = Date.now(); // relógio real na partida (o recolhimento compara com mtime de pastas reais)
Date.now = () => agora;
const novoRelogio = () => {
	const fila = [];
	return {
		set: (fn, ms) => { const h = { fn, due: agora + ms, unref() { return this; } }; fila.push(h); return h; },
		clear: (h) => { const i = fila.indexOf(h); if (i >= 0) fila.splice(i, 1); },
		pendentes: () => fila.length,
		proximo: () => { if (!fila.length) return false; fila.sort((x, y) => x.due - y.due); const h = fila.shift(); agora = Math.max(agora, h.due); h.fn(); return true; },
	};
};

const local = path.join(scratch, "local");
fs.mkdirSync(local, { recursive: true });
process.env.LOCALAPPDATA = local; // themeRunBase no Windows: %LOCALAPPDATA%\Pink\run

const samePath = (a, b) => path.resolve(String(a)) === path.resolve(String(b));
const todosLogs = []; // todo log de todo mux criado: um ReferenceError dentro do try do mux vira log, e aqui aparece
const criaMux = (opt = {}) => {
	const relogio = novoRelogio();
	const logs = [];
	const ren = { falhas: 0, tipo: "EPERM", chamadas: 0, publicados: [] };
	const rm = { falhas: 0, chamadas: 0 };
	const renameFake = (a, b) => {
		ren.chamadas++;
		if (ren.falhas > 0) { ren.falhas--; throw Object.assign(new Error("arquivo ocupado"), { code: ren.tipo }); }
		const conteudo = JSON.parse(fs.readFileSync(a, "utf8"));
		fs.renameSync(a, b);
		ren.publicados.push(conteudo);
	};
	const rmFake = (p, o) => { rm.chamadas++; if (rm.falhas > 0) { rm.falhas--; throw new Error("pasta em uso"); } return fs.rmSync(p, o); };
	const m = fabrica(opt.estado ?? TRECHO_ESTADO)({
		mkdtempSync: fs.mkdtempSync, writeFileSync: fs.writeFileSync, renameSync: renameFake, unlinkSync: fs.unlinkSync, rmSync: rmFake, utimesSync: fs.utimesSync,
		randomBytes: opt.aleatorio ?? randomBytes, logMux: (t) => { logs.push(t); todosLogs.push(t); }, setTimeout: relogio.set, clearTimeout: relogio.clear,
		themeRunBase: mux.themeRunBase, themeChoiceSignal: mux.themeChoiceSignal, nextThemeState: mux.nextThemeState,
		recolherTemasAntigos: mux.recolherTemasAntigos, restringirAcl: mux.restringirAcl, quitSignal: mux.quitSignal, path,
		sidebarPalette: opt.sidebar ?? ((t) => ({ tema: t })), sessions: opt.sessions ?? [], samePath, select: () => {},
		open: opt.open ?? (() => {}), runPlain: opt.runPlain ?? (() => "PLAIN"), argv: [], existsSync: fs.existsSync,
	});
	return Object.assign(m, { relogio, logs, ren, rm });
};
const lerArquivo = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const deuErro = (fn) => { try { fn(); return null; } catch (e) { return e.name; } };

// 1) lateral com o escopo real: primeira renderização sem tema, com tema, e sessão ativa sem tema depois de uma com tema
{
	const m = criaMux();
	out.render = {
		semTema: m.render([{}], 0).tema ?? null,
		comTema: m.render([{ theme: "Dark" }], 0).tema ?? null,
		depoisSemTema: m.render([{}], 0).tema ?? null,
		erro: deuErro(() => m.render([{}], 0)),
	};
	m.cleanThemeDir();
}
// 1b) controle: sem a declaração de lastTheme no mux, a lateral dá ReferenceError (o driver detecta o P0)
{
	const m = criaMux({ estado: TRECHO_ESTADO.replace("let lastTheme;", "") });
	out.semDeclaracaoLastTheme = { erro: deuErro(() => m.render([{}], 0)) };
	m.cleanThemeDir();
}

// 2) escolha repetida de "system": cada escolha explícita gera revisão nova e as sessões reaplicam
{
	const m = criaMux();
	const ticksA = []; const ticksB = []; const aA = []; const aB = [];
	const obs = (ticks, aplicou) => pinkui.startThemeSync({
		file: m.file, ctxOf: () => ({}), apply: (c, name) => (aplicou.push(name), true), schedule: () => {},
		watch: () => ({ on() {} }), timer: (fn) => { ticks.push(fn); return { unref() {} }; }, clear: () => {},
	});
	const paraA = obs(ticksA, aA); const paraB = obs(ticksB, aB);
	const revisoes = [];
	m.applyThemeChoice("system"); revisoes.push(m.estado().revision); ticksA[0](); ticksB[0]();
	m.applyThemeChoice("system"); revisoes.push(m.estado().revision); ticksA[0](); ticksB[0]();
	out.systemRepetido = { revisoes, aplicouA: aA, aplicouB: aB, revisaoNoArquivo: lerArquivo(m.file).revision, temaNoArquivo: lerArquivo(m.file).theme };
	paraA(); paraB(); m.cleanThemeDir();
}

// 3) retry do rename: não sobe a revisão e só o estado atual é publicado
{
	const m = criaMux();
	const antes = m.ren.publicados.length;
	m.ren.falhas = 3;
	const cham0 = m.ren.chamadas;
	m.applyThemeChoice("Dark");
	const revAposFalha = m.estado().revision;
	const pendAntes = m.relogio.pendentes();
	let guarda = 0;
	while (m.relogio.pendentes() && guarda++ < 20) m.relogio.proximo();
	out.retry = {
		revAposFalha, pendAntes,
		revisaoFinal: m.estado().revision,
		tentativasDaEscolha: m.ren.chamadas - cham0,
		publicados: m.ren.publicados.slice(antes).map((p) => ({ revision: p.revision, theme: p.theme })),
		pendentesFim: m.relogio.pendentes(),
	};
	m.cleanThemeDir();
}
// 3b) só o último estado: a escolha anterior falha, a nova chega antes do retry e é a única publicada
{
	const m = criaMux();
	const antes = m.ren.publicados.length;
	m.ren.falhas = 1;
	m.applyThemeChoice("A");
	const pendA = m.relogio.pendentes();
	m.applyThemeChoice("B");
	out.ultimoEstado = {
		pendenteDepoisDeA: pendA,
		revisao: m.estado().revision, tema: m.estado().theme,
		publicados: m.ren.publicados.slice(antes).map((p) => ({ revision: p.revision, theme: p.theme })),
		pendentesDepoisDeB: m.relogio.pendentes(),
	};
	m.cleanThemeDir();
}

// 4) diretório sob %LOCALAPPDATA%\Pink\run; sem a variável ou sem poder criar a pasta, cai no tmpdir
{
	const base = path.join(local, "Pink", "run");
	const m = criaMux();
	out.dirLocal = { dentroDeLocal: m.dir.startsWith(base + path.sep), prefixo: path.basename(m.dir).startsWith("pink-theme-"), existe: fs.existsSync(m.dir), arquivoNoDir: path.dirname(m.file) === m.dir, arquivoExiste: fs.existsSync(m.file) };
	m.cleanThemeDir();
	// sem a variável (ou sem poder criar a pasta) o produto não usa o tmpdir: sem diretório, sem tema compartilhado, com uma linha de log
	const pinkThemeNoTmp = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("pink-theme-")).sort();
	delete process.env.LOCALAPPDATA;
	const antesSem = pinkThemeNoTmp();
	const semVar = criaMux();
	out.dirSemVariavel = { semDiretorio: semVar.dir === undefined, linhaDeLog: semVar.logs.some((t) => t.includes("sem pasta local")), naoCriouNoTmp: JSON.stringify(pinkThemeNoTmp()) === JSON.stringify(antesSem) };
	const arquivo = path.join(scratch, "nao-e-pasta.txt");
	fs.writeFileSync(arquivo, "x");
	process.env.LOCALAPPDATA = arquivo;
	const antesMk = pinkThemeNoTmp();
	const semPasta = criaMux();
	out.dirMkdirFalha = { semDiretorio: semPasta.dir === undefined, naoCriouNoTmp: JSON.stringify(pinkThemeNoTmp()) === JSON.stringify(antesMk) };
	process.env.LOCALAPPDATA = local;
}

// 5) POSIX: XDG_RUNTIME_DIR; sem ele, tmpdir
{
	const original = Object.getOwnPropertyDescriptor(process, "platform");
	try {
		Object.defineProperty(process, "platform", { value: "linux" });
		const xdg = path.join(scratch, "xdg");
		fs.mkdirSync(xdg, { recursive: true });
		process.env.XDG_RUNTIME_DIR = xdg;
		const com = criaMux();
		out.xdg = { usaXdg: com.dir.startsWith(xdg + path.sep) };
		com.cleanThemeDir();
		delete process.env.XDG_RUNTIME_DIR;
		const sem = criaMux();
		out.xdgAusente = { emTmp: sem.dir.startsWith(os.tmpdir() + path.sep) };
		sem.cleanThemeDir();
	} catch (e) {
		out.xdg = { erro: String(e?.message ?? e) };
	} finally {
		Object.defineProperty(process, "platform", original);
		delete process.env.XDG_RUNTIME_DIR;
	}
}

// 6) limpeza antes do runPlain quando open(argv) falha sem sessões; com sessão aberta, não apaga
{
	let plain = 0;
	const m = criaMux({ open: () => { throw new Error("abrir falhou"); }, runPlain: () => { plain++; return "PLAIN"; } });
	const dir = m.dir;
	const r = m.abrir();
	out.limpezaPlain = { retorno: r, runPlain: plain, dirRemovido: !fs.existsSync(dir) };
	const com = criaMux({ sessions: [{ cwd: path.join(scratch, "outra") }], open: () => { throw new Error("abrir falhou"); } });
	const r2 = com.abrir();
	out.limpezaComSessao = { retorno: r2, dirMantido: fs.existsSync(com.dir) };
	com.cleanThemeDir();
}

// 7) rmSync: uma falha e nova tentativa que dá certo (sem log); duas falhas: uma linha de log
{
	const m1 = criaMux(); m1.rm.falhas = 1; const d1 = m1.dir;
	m1.cleanThemeDir();
	out.rmUmaFalha = { removido: !fs.existsSync(d1), chamadas: m1.rm.chamadas, logs: m1.logs.length };
	const m2 = criaMux(); m2.rm.falhas = 2; const d2 = m2.dir;
	m2.cleanThemeDir();
	out.rmDuasFalhas = { chamadas: m2.rm.chamadas, logs: m2.logs.length, linha: m2.logs[0] ?? "", aindaExiste: fs.existsSync(d2) };
	m2.rm.falhas = 0; m2.cleanThemeDir();
	out.rmDuasFalhas.depoisLimpo = !fs.existsSync(d2);
}

// 8) .tmp com criação exclusiva: um arquivo alheio no caminho do tmp não é seguido nem gravado
{
	const fora = path.join(scratch, "fora.txt");
	fs.writeFileSync(fora, "FORA");
	const NOME = `${"ab".repeat(8)}.tmp`;
	const m = criaMux({ aleatorio: () => Buffer.alloc(8, 0xab) });
	fs.linkSync(fora, path.join(m.dir, NOME));
	const antes = m.ren.publicados.length;
	m.applyThemeChoice("X");
	out.wxSemLink = {
		alvoIntacto: fs.readFileSync(fora, "utf8") === "FORA",
		naoPublicou: m.ren.publicados.length === antes,
		revisaoNaoSobeSo: m.estado().revision === 1,
		alheioSobreviveu: fs.existsSync(path.join(m.dir, NOME)),
	};
	m.cleanThemeDir();
}

// 9) nomes: Café aceito; ESC, BEL, quebra de linha e 65 caracteres rejeitados (no OSC e na escolha)
{
	const m = criaMux();
	m.applyThemeChoice("Café");
	out.cafe = { revisao: m.estado().revision, tema: m.estado().theme, noArquivo: lerArquivo(m.file).theme };
	out.osc = {
		cafe: m.oscHandler("pink-theme-choice=Café"),
		limite64: mux.themeChoiceSignal(`pink-theme-choice=${"a".repeat(64)}`) === "a".repeat(64),
		limite65Recusado: mux.themeChoiceSignal(`pink-theme-choice=${"a".repeat(65)}`) === null,
		escRecusado: mux.themeChoiceSignal("pink-theme-choice=Da\x1bk") === null,
		belRecusado: mux.themeChoiceSignal("pink-theme-choice=Dark\x07") === null,
		lfRecusado: mux.themeChoiceSignal("pink-theme-choice=Dark\nX") === null,
		tabRecusado: mux.themeChoiceSignal("pink-theme-choice=Dark\tX") === null,
		escolhaRuimNaoSobe: (() => { const antes = m.estado().revision; m.applyThemeChoice("Da\x1bk"); const ok = m.oscHandler("pink-theme-choice=Da\x1bk") === false; return ok && m.estado().revision === antes; })(),
	};
	m.cleanThemeDir();
}

// 10) sem laço: escolha publicada não gera escrita extra; falha contínua tem um timer por vez e 1 tentativa por disparo
{
	const m = criaMux();
	const r0 = m.ren.chamadas;
	m.applyThemeChoice("Dark");
	m.publishTheme(); m.publishTheme();
	out.semLaco = { pendentesAposSucesso: m.relogio.pendentes(), escritasExtras: m.ren.chamadas - r0 - 1 };
	m.cleanThemeDir();
	const f = criaMux();
	f.ren.falhas = 1000;
	f.applyThemeChoice("Dark");
	let pendenteMax = 0;
	for (let i = 0; i < 20; i++) { pendenteMax = Math.max(pendenteMax, f.relogio.pendentes()); if (!f.relogio.proximo()) break; }
	out.falhaContinua = { pendenteMax, tentativas: f.ren.chamadas, logs: f.logs.length };
	f.cleanThemeDir();
}

// 11) observador (pink-ui.ts): aviso de estado inválido e de tema que não carrega são independentes; ctx velho não registra a revisão
{
	const file = path.join(scratch, "obs-estado.json");
	fs.writeFileSync(file, "{ruim");
	const avisos = []; const aplicados = []; let ctxOk = false; const ticks = [];
	const para = pinkui.startThemeSync({
		file, ctxOf: () => { if (!ctxOk) throw new Error("ctx velho"); return {}; },
		apply: (c, name) => (aplicados.push(name), name !== "Ghost"), schedule: () => {}, warn: (t) => avisos.push(t),
		watch: () => ({ on() {} }), timer: (fn) => { ticks.push(fn); return { unref() {} }; }, clear: () => {},
	});
	const tick = () => ticks[0]();
	tick(); tick(); // JSON inválido duas leituras seguidas: um aviso
	const avisosEstado = avisos.length;
	fs.writeFileSync(file, JSON.stringify({ version: 1, revision: 1, theme: "Dark" }));
	tick(); // ctx velho: não aplica, não registra
	const aplicouComCtxVelho = aplicados.length;
	ctxOk = true;
	tick(); tick();
	const aplicouDepois = aplicados.slice();
	fs.writeFileSync(file, JSON.stringify({ version: 1, revision: 2, theme: "Ghost" }));
	tick(); tick(); tick();
	out.observador = { avisosEstado, aplicouComCtxVelho, aplicouDepois, avisosTotal: avisos.length, ghostTentativas: aplicados.filter((n) => n === "Ghost").length };
	fs.unlinkSync(file);
	tick(); // arquivo sumido: sem erro
	out.observador.arquivoSumidoSemErro = true;
	para();
}

// 12) o observador some sem o PINK_THEME_STATE (filho antigo): só leitura, a ativação fica em install (ver teste)
out.filhoAntigo = { envVarNaoSetada: process.env.PINK_THEME_STATE === undefined };

// 15) pastas pink-theme-* com mais de um dia são recolhidas (as outras não); a pasta nova recebe ACL só do usuário
{
	const base = path.join(local, "Pink", "run");
	fs.mkdirSync(base, { recursive: true });
	const velho = path.join(base, "pink-theme-velho");
	const novo = path.join(base, "pink-theme-novo");
	const outra = path.join(base, "nao-e-do-mux");
	fs.mkdirSync(velho); fs.mkdirSync(novo); fs.mkdirSync(outra);
	const doisDias = new Date(agora - 2 * 86400000);
	fs.utimesSync(velho, doisDias, doisDias);
	const m = criaMux();
	out.recolhe = { velhoRemovido: !fs.existsSync(velho), novoMantido: fs.existsSync(novo), outraMantida: fs.existsSync(outra) };
	if (process.platform === "win32" && m.dir) {
		const acl = execFileSync("icacls", [m.dir], { encoding: "utf8" });
		out.acl = { usuarioNaAcl: acl.includes(process.env.USERNAME ?? "\u0000"), herancaRemovida: !acl.includes("(I)") };
	} else out.acl = { naoAplicavel: true };
	m.cleanThemeDir();
	for (const p of [novo, outra]) fs.rmSync(p, { recursive: true, force: true });
}

// 16) renovação: publicar renova a data do diretório; o recolhimento de outro mux não leva o que foi renovado
{
	const m1 = criaMux();
	const antigo = new Date(agora - 2 * 86400000);
	fs.utimesSync(m1.dir, antigo, antigo);
	m1.applyThemeChoice("Renovada");
	const mtime = fs.statSync(m1.dir).mtimeMs;
	const m2 = criaMux();
	// o relógio falso (agora) já avançou com os timers: a renovação real se compara com o relógio do sistema (new Date não é sobrescrito)
	out.renovacao = { renovadaNaPublicacao: mtime > new Date().getTime() - 60000, mantidoPeloRecolhimento: fs.existsSync(m1.dir) };
	m1.cleanThemeDir();
	m2.cleanThemeDir();
}

// erro de referência dentro do mux (um identificador não declarado) aparece como log: nenhum pode existir
out.logsDeReferencia = todosLogs.filter((t) => /is not defined/.test(t)).length;

process.stdout.write(`${JSON.stringify(out)}\n`);
