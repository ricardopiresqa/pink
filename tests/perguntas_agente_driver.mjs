// driver do test_pink_perguntas_agente.py (1.0.82): permission() com AskUserQuestion, askQuestions, e o requestUserInput do codex
// (app-server falso, JSON-RPC). Roda contra o pacote construído (argv[2]).
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "perguntas-agente-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const agenteTs = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const ext = await import(pathToFileURL(path.join(root, "examples", "extensions", "subagent", "external.ts")).href);
const out = {};
const parse = (r) => JSON.parse(r.content[0].text);
const pergunta = (questions) => ({ tool_name: "AskUserQuestion", input: { questions } });
const cor = (multiSelect = false) => [{ header: "Cor", question: "Qual cor?", multiSelect, options: [{ label: "Azul", description: "céu" }, { label: "Verde", description: "mato" }, { label: "Vermelho", description: "fogo" }] }];

// select que escolhe pelo rótulo (ou pelo texto "Outra resposta"); registra o que mostrou
const janela = (escolhas, typed) => {
  const vistos = [];
  let i = 0;
  return {
    vistos,
    ui: {
      select: async (titulo, lista) => {
        vistos.push({ titulo, lista });
        const e = escolhas[i++];
        if (e === "$outra") return lista.find((l) => /Outra|Otra|Other/.test(l));
        if (e === "$concluir") return lista.find((l) => /Concluir|Terminar|Done/.test(l));
        if (e === "$fecha") return undefined;
        return e;
      },
      input: async () => typed,
    },
    hasUI: true,
  };
};

// 1) permission() com AskUserQuestion
out.escolheu = parse(await agenteTs.permission(pergunta(cor()), janela(["Verde"])));
out.outra = parse(await agenteTs.permission(pergunta(cor()), janela(["$outra"], "Roxo")));
out.multi = parse(await agenteTs.permission(pergunta(cor(true)), janela(["Azul", "Verde", "$concluir"])));
const sem = { tool_name: "AskUserQuestion", input: { questions: [{ header: "Dica", question: "Algo mais?", options: [] }] } };
out.semOpcoes = parse(await agenteTs.permission(sem, janela([], "tudo certo")));
out.fechou = parse(await agenteTs.permission(pergunta(cor()), janela(["$fecha"])));
out.semJanela = parse(await agenteTs.permission(pergunta(cor()), { hasUI: false }));
out.semSelect = parse(await agenteTs.permission(pergunta(cor()), { hasUI: true, ui: {} }));
// titulo da janela: o cabeçalho com a pergunta
const j = janela(["Azul"]);
await agenteTs.permission(pergunta(cor()), j);
out.titulo = j.vistos[0].titulo;

// 3) codex: item/tool/requestUserInput com mapeamento por id; sem janela → {answers:{}}
const fakeCodex = path.join(scratch, "codex-perg.mjs");
fs.writeFileSync(fakeCodex, `
const rl = (await import("node:readline")).createInterface({ input: process.stdin });
const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.method === "initialize") return say({ id: m.id, result: { userAgent: "fake" } });
  if (m.method === "initialized") return;
  if (m.method === "thread/start") return say({ id: m.id, result: { thread: { id: "th1" }, model: "gpt-fake", cwd: m.params.cwd } });
  if (m.method === "turn/start") {
    say({ id: m.id, result: { turn: { id: "t1" } } });
    return say({ id: 77, method: "item/tool/requestUserInput", params: { threadId: "th1", turnId: "t1", itemId: "i1", questions: [
      { id: "cor", header: "Cor", question: "Qual cor?", options: [{ label: "Azul", description: "céu" }, { label: "Verde", description: "mato" }] },
      { id: "dica", header: "Dica", question: "Algo mais?", options: [] }] } });
  }
  if (m.id === 77) {
    const txt = JSON.stringify(m.result);
    say({ method: "turn/completed", params: { turn: { id: "t1", status: "completed", items: [{ type: "agentMessage", id: "m", text: txt }] } } });
  }
});
`);
const codexAgent = { name: "Codex", command: "codex", model: "gpt-fake", args: [], external: "codex", systemPrompt: "", fallback: [], source: "builtin", filePath: "c.md", description: "" };
const { spawn } = await import("node:child_process");
const startFake = (command, args, opts) => spawn(process.execPath, [fakeCodex], opts);
const vazio = () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } });
const textoDe = (r) => (r.messages ?? []).flatMap((m) => (m.content ?? []).map((p) => p.text ?? "")).join(" ");

// janela: escolhe Verde e digita para a pergunta aberta
globalThis.__pinkAskQuestions = (input) => agenteTs.askQuestions({ hasUI: true, ui: { select: async (t2, lista) => (lista.includes("Verde") ? "Verde" : lista[0]), input: async () => "pouco" } }, input);
const r1 = vazio();
await ext.runExternal(codexAgent, "pergunte", scratch, undefined, r1, () => {}, startFake, () => undefined, { keep: false });
out.codexJanela = textoDe(r1);
// sem janela
globalThis.__pinkAskQuestions = undefined;
const r2 = vazio();
await ext.runExternal(codexAgent, "pergunte", scratch, undefined, r2, () => {}, startFake, () => undefined, { keep: false });
out.codexSemJanela = textoDe(r2);
delete globalThis.__pinkAskQuestions;

console.log(JSON.stringify(out));
