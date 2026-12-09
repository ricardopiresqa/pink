// driver do test_pink_mux_tela.py: screenTail com @xterm/headless de verdade (scrollback 0, como o mux) e logChildExit com write falso
// argv: [2] URL do mux/pink.mjs, [3] URL do xterm-headless.js, [4] pasta temporária do agente (só para mkdir; o write é falso)
const m = await import(process.argv[2]);
const xterm = (await import(process.argv[3])).default;
const tmp = process.argv[4];
const out = {};

const term = (rows) => new xterm.Terminal({ cols: 80, rows, allowProposedApi: true, scrollback: 0 });
const escreve = (t, texto) => new Promise((ok) => t.write(texto, ok));

// 1) terminal real com mais de 15 linhas: pega as 15 últimas com texto, de baixo para cima, sem as vazias
const t1 = term(40);
let texto = "";
for (let i = 1; i <= 30; i++) texto += `linha ${i}\r\n${i % 5 === 0 ? "\r\n" : ""}`;
await escreve(t1, texto);
out.muitas = m.screenTail(t1.buffer.active);
out.dois = m.screenTail(t1.buffer.active, 2);

// 2) poucas linhas, nenhuma linha, controles ANSI e OSC (o título não entra na tela)
const t2 = term(40);
await escreve(t2, "a\r\nb\r\n");
out.poucas = m.screenTail(t2.buffer.active);
out.vazio = m.screenTail(term(40).buffer.active);
const t3 = term(10);
await escreve(t3, "\x1b[31mvermelho\x1b[0m\r\n\x1b]0;titulo\x07oi\r\n");
out.ansi = m.screenTail(t3.buffer.active);

// 3) terminal menor que a saída (scrollback 0): só o que ainda está na tela
const t4 = term(24);
let longo = "";
for (let i = 1; i <= 30; i++) longo += `linha ${i}\r\n`;
await escreve(t4, longo);
out.rolou = m.screenTail(t4.buffer.active, 50);

// 4) buffer falso: controles são removidos, linhas vazias e indefinidas são puladas
out.controles = m.screenTail({ length: 4, getLine: (y) => ({ translateToString: () => ["\x1b\x07ola\u0085 mundo\x7f  ", "", "   ", "\u0000"][y] }) });
out.indefinida = m.screenTail({ length: 3, getLine: (y) => (y === 1 ? undefined : { translateToString: () => "x" + y }) });

// 5) buffer que lança erro no meio: devolve o que já pegou (de baixo para cima)
out.erro = m.screenTail({ length: 5, getLine: (y) => { if (y <= 2) throw new Error("buffer descartado"); return { translateToString: () => "L" + y }; } });

// 6) logChildExit: formato com e sem tela, e falha do write não lança
const sess = { cwd: "C:/Projetos/app", started: Date.now() - 5000 };
const env = { PINK_CODING_AGENT_DIR: tmp };
const arquivos = [];
const grava = (f, t) => { arquivos.push(f.replace(/\\/g, "/")); return t; };
const capt = [];
m.logChildExit(sess, 1, undefined, env, (f, t) => capt.push(grava(f, t)), ["linha 1", "linha 2"]);
m.logChildExit(sess, 1, undefined, env, (f, t) => capt.push(grava(f, t)));
m.logChildExit(sess, 1, undefined, env, (f, t) => capt.push(grava(f, t)), []);
m.logChildExit(sess, 1, "SIGKILL", env, (f, t) => capt.push(grava(f, t)), ["fim"]);
out.comTela = capt[0];
out.semTela = capt[1];
out.tailVazio = capt[2];
out.comSinal = capt[3];
out.arquivo = arquivos[0];
let lancou = false;
try { m.logChildExit(sess, 1, undefined, env, () => { throw new Error("disco cheio"); }, ["x"]); } catch { lancou = true; }
out.lancou = lancou;

console.log(JSON.stringify(out));
for (const t of [t1, t2, t3, t4]) t.dispose();
