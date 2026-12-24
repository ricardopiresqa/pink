// Driver das abas no topo (card 1dfwh7knhd3, tarefa pink-abas-no-topo). Sem PTY: usa as funcoes puras de mux/pink.mjs
// (tabBand, tabOrder, moveTab, readOpenList). Imprime JSON; quem confere e tests/test_pink_abas.py.
// Uso: node abas_driver.mjs <raiz do Pink> <pasta temporaria de dados>
import { pathToFileURL } from "node:url";
import path from "node:path";
import { mkdtempSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
const [root, dataDir] = process.argv.slice(2);
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const out = {};

const sess = (title, extra = {}) => ({ title, cwd: path.join(dataDir, "proj"), started: Date.parse("2026-12-22T10:00:00"), ...extra });
const band = (sessions, active, width, extra = {}) => mux.tabBand({ sessions, active, width, rows: 2, ...extra });

// 1) faixa no topo: uma linha de abas com "+ nova sessão" e uma fina; nenhuma coluna
const tres = [sess("pink - alfa - proj"), sess("pink - beta - proj"), sess("pink - gama - proj")];
const b1 = band(tres, 0, 100);
out.c1_linhas = b1.lines.length;
out.c1_linha_abas = strip(b1.lines[0]);
out.c1_largura = b1.lines.map((l) => strip(l).length);
out.c1_tem_nova = out.c1_linha_abas.includes("nova sess");

// 2) cada aba: nome e icone de estado; o x so na aberta
out.c2_nomes = ["alfa", "beta", "gama"].map((n) => out.c1_linha_abas.includes(n));
out.c2_x = (out.c1_linha_abas.match(/×/g) || []).length;
const hitsX = b1.hits.filter((h) => h.action.startsWith("close:")).map((h) => h.action);
out.c2_hits_close = hitsX;
out.c2_icones = (out.c1_linha_abas.match(/ · /g) || []).length; // idle: "·" antes do nome
out.c2_icone_bloqueado = strip(band([sess("pink - x - proj", { program: { state: "blocked" } })], 0, 60).lines[0]).includes(" ? ");

// 3) favoritos sumiram; lista antiga (com pin e favorite) reabre sem erro
const dir = dataDir;
mkdirSync(dir, { recursive: true });
const arq = path.join(dir, "abertas-antiga.json");
const sf = path.join(dir, "sessao.jsonl");
const cwd = path.join(dir, "proj");
mkdirSync(cwd, { recursive: true });
writeFileSync(sf, "");
writeFileSync(arq, JSON.stringify({ pid: 999999, sessions: [
  { file: sf, cwd, title: "pink - antiga", favorite: true, pin: 2 },
] }));
try {
  const lido = mux.readOpenList(arq, existsSync, () => false);
  out.c3_lista_antiga = { ok: true, n: lido.sessions.length, ordem: lido.sessions.map((s) => s.order ?? null) };
} catch (erro) {
  out.c3_lista_antiga = { ok: false, erro: String(erro) };
}
out.c3_favorito_na_faixa = [b1.lines.join("\n")].some((t) => /[☆★]/.test(strip(t)));

// 4) ordem fixa de abertura; arrastar reordena; a ordem fica gravada e volta ao reabrir
const ord = [sess("pink - um", { order: 0 }), sess("pink - dois", { order: 1 }), sess("pink - tres", { order: 2 })];
const antes = mux.tabOrder(ord, 0).ids.map((i) => ord[i].title);
mux.moveTab(ord, ord[2], ord[0]);
const depois = mux.tabOrder(ord, 0).ids.map((i) => ord[i].title);
out.c4_antes = antes;
out.c4_depois = depois;
out.c4_arrasto_ok = JSON.stringify(depois) === JSON.stringify(["pink - tres", "pink - um", "pink - dois"]);
// reabrir: a ordem gravada volta
const arq2 = path.join(dir, "abertas-nova.json");
const sf2 = path.join(dir, "sessao2.jsonl");
writeFileSync(sf2, "");
const gravadas = ord.map((s, i) => ({ file: [sf, sf2, sf, sf2][i] === sf ? sf : sf2, cwd, title: s.title, order: s.order }));
// os tres arquivos precisam existir e ser distintos: usa tres
const sf3 = path.join(dir, "sessao3.jsonl");
writeFileSync(sf3, "");
const arquivos = [sf, sf2, sf3];
writeFileSync(arq2, JSON.stringify({ pid: 999999, sessions: ord.map((s, i) => ({ file: arquivos[i], cwd, title: s.title, order: s.order })) }));
const reaberto = mux.readOpenList(arq2, existsSync, () => false).sessions;
out.c4_reaberto = reaberto.map((s) => s.title);
const reord = mux.tabOrder(reaberto.map((s) => ({ ...sess(s.title), order: s.order })), 0).ids.map((i) => reaberto[i].title);
out.c4_reaberto_ordenado = reord;
out.c4_gravadas = gravadas.length;

// 5) muitas abas para a largura: a aberta sempre aparece e as outras sao alcancaveis
const muitas = Array.from({ length: 14 }, (_, i) => sess(`pink - sessao ${i} - proj`));
const estreita = band(muitas, 9, 40);
out.c5_linha = strip(estreita.lines[0]);
out.c5_aberta_visivel = out.c5_linha.includes("sessao 9");
out.c5_setas = /‹|›/.test(out.c5_linha);
out.c5_hits_tabs = estreita.hits.filter((h) => h.action.startsWith("tabs:")).map((h) => h.action);
out.c5_larguras = estreita.lines.map((l) => strip(l).length);

// 6 (parcial, sem PTY): janela muito estreita nao estoura a largura
const minima = band(muitas, 9, 12);
out.c5_minima_largura = minima.lines.map((l) => strip(l).length);

// 8) sessoes de agente: so aparecem com a principal delas
const principal = sess("pink - principal");
const agente = sess("pink - agente", { agent: true, owner: principal });
const outra = sess("pink - outra");
out.c8_com_dona_ativa = mux.tabOrder([principal, agente, outra], 0).ids;
out.c8_sem_dona_ativa = mux.tabOrder([principal, agente, outra], 2).ids;
out.c8_agente_sem_dono = mux.tabOrder([principal, sess("pink - orfa", { agent: true, owner: sess("x") })], 0).ids;

// 7 (parcial): sinal de sair e so o da sessao ativa
out.c7_sinal = mux.quitSignal("pink-quit-all");

console.log(JSON.stringify(out));
