// driver do test_pink_pergunta_permissao.py (Pink 1.0.82): AskUserQuestion pelo permission() e requestUserInput do Codex.
// Sem agente de verdade: a janela (ctx.ui) e o processo do Codex são falsos. Uso: node pergunta_permissao_driver.mjs <pacote>
// Imprime um JSON com os casos.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { EventEmitter } from "node:events";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const pacote = process.argv[2];
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "pergunta-permissao-"));
process.env.PINK_CODING_AGENT_DIR = path.join(pasta, "agent");
const ext = await import(pathToFileURL(path.join(pacote, "examples", "extensions", "subagent", "external.ts")).href);
const agenteTs = await import(pathToFileURL(path.join(pacote, "extensions", "pink-agente.ts")).href);
const out = {};
const parse = (r) => JSON.parse(r.content[0].text);
const pergunta = (question, options, extra = {}) => ({ question, header: "Cor", options: options.map((label) => ({ label, description: "" })), ...extra });
const input = (questions) => ({ questions, toolUseId: "t1" });
// janela falsa: `escolhas` é a fila de respostas do select; cada chamada guarda o que a janela mostrou
const janela = (escolhas, typed = "") => {
  const mostrou = [];
  const ctx = { hasUI: true, ui: { select: async (titulo, lista) => (mostrou.push({ titulo, lista: [...lista] }), escolhas.shift()), input: async () => typed } };
  return { ctx, mostrou };
};

// 1) permission() com AskUserQuestion
{ // select escolhe uma opção: allow com as respostas e o input original
  const { ctx, mostrou } = janela(["Azul"]);
  const entrada = input([pergunta("Qual cor?", ["Azul", "Verde"])]);
  out.select = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: entrada }, ctx));
  out.selectMostrou = mostrou[0]?.lista ?? null;
}
{ // "Outra resposta (escrever)" abre o texto livre
  const { ctx, mostrou } = janela(["Outra resposta (escrever)"], "Roxo");
  out.outra = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([pergunta("Qual cor?", ["Azul"])]) }, ctx));
  out.outraLista = mostrou[0]?.lista ?? null;
}
{ // multiSelect: escolhe Azul e Verde, depois "Concluir"; a opção escolhida sai da lista
  const { ctx, mostrou } = janela(["Azul", "Verde", "Concluir"]);
  out.multi = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([pergunta("Quais cores?", ["Azul", "Verde", "Branco"], { multiSelect: true })]) }, ctx));
  out.multiListaDepois = mostrou[1]?.lista ?? null;
}
{ // pergunta sem opções: a pessoa escreve a resposta
  const { ctx } = janela([], "pouco");
  out.semOpcoes = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([{ question: "Quanto tempo?", header: "Tempo" }]) }, ctx));
}
{ // janela fechada (select devolve nada): deny
  const { ctx } = janela([undefined]);
  out.fechada = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([pergunta("Qual cor?", ["Azul"])]) }, ctx));
}
{ // sem janela e com janela sem select: deny explicando
  out.semJanela = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([pergunta("Qual cor?", ["Azul"])]) }, undefined));
  out.semSelect = parse(await agenteTs.permission({ tool_name: "AskUserQuestion", input: input([pergunta("Qual cor?", ["Azul"])]) }, { hasUI: true, ui: {} }));
}

// 3) Codex: item/tool/requestUserInput, resposta mapeada pelo id da pergunta
function fakeCodex(perguntas, registro) {
  const child = new EventEmitter();
  child.pid = undefined;
  child.exitCode = null;
  child.killed = false;
  child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  child.stderr = new EventEmitter();
  const envia = (obj) => setImmediate(() => child.stdout.emit("data", JSON.stringify(obj) + "\n"));
  child.stdin = { on() {}, write(texto) {
    for (const linha of String(texto).split("\n")) {
      if (!linha.trim()) continue;
      const m = JSON.parse(linha);
      if (m.method === "initialize") envia({ jsonrpc: "2.0", id: m.id, result: {} });
      else if (m.method === "thread/start") envia({ jsonrpc: "2.0", id: m.id, result: { thread: { id: "T1" }, model: "gpt-x" } });
      else if (m.method === "turn/start") {
        envia({ jsonrpc: "2.0", id: m.id, result: { turn: { id: "U1" } } });
        envia({ jsonrpc: "2.0", id: 77, method: "item/tool/requestUserInput", params: { threadId: "T1", turnId: "U1", itemId: "i1", questions: perguntas } });
      } else if (m.id === 77) {
        registro.resposta = m.result;
        envia({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: "T1", turn: { status: "completed", items: [{ type: "agentMessage", text: "ok" }] } } });
      }
    }
    return true;
  } };
  child.kill = () => { child.killed = true; child.exitCode = 0; child.emit("close", 0); };
  return child;
}
const codexAgente = { name: "Codex", command: "codex", model: "gpt-x", args: ["app-server", "--listen", "stdio://"], external: "codex", systemPrompt: "", fallback: [], source: "builtin", filePath: "c.md", description: "" };
const perguntasCodex = [
  { id: "cor", header: "Cor", question: "Qual cor?", isOther: false, isSecret: false, options: [{ label: "Azul", description: "céu" }, { label: "Verde", description: "mato" }] },
  { id: "tempo", header: "Tempo", question: "Quanto tempo?", isOther: false, isSecret: false, options: null },
];
async function rodaCodex(mostrar) {
  globalThis.__pinkAskQuestions = mostrar;
  const registro = {};
  const result = { messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } };
  const t0 = Date.now();
  await Promise.race([
    ext.runExternal(codexAgente, "Pergunte e siga.", pasta, undefined, result, () => {}, () => fakeCodex(perguntasCodex, registro), () => undefined, undefined),
    new Promise((ok) => setTimeout(ok, 20000)),
  ]);
  delete globalThis.__pinkAskQuestions;
  return { resposta: registro.resposta ?? null, stop: result.stopReason ?? null, segundos: Math.round((Date.now() - t0) / 1000) };
}
{ // janela escolhe Azul para a primeira e escreve "pouco" para a aberta
  const { ctx } = janela(["Verde"], "pouco");
  out.codexMapeado = await rodaCodex((entrada) => agenteTs.askQuestions(ctx, entrada));
}
{ // sem janela: {answers:{}}
  out.codexSemJanela = await rodaCodex((entrada) => agenteTs.askQuestions(undefined, entrada));
}
{ // sem a função de perguntas instalada: {answers:{}}
  out.codexSemFuncao = await rodaCodex(undefined);
}

console.log(JSON.stringify(out));
