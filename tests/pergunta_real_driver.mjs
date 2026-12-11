// driver REAL do test_pink_pergunta_permissao.py (Pink 1.0.82): claude haiku de verdade pede AskUserQuestion pelo pipe
// (--permission-prompt-tool mcp__pink__pink_permissao). A janela é falsa: escolhe "Verde" (ou a primeira opção, se não houver).
// Uso: node pergunta_real_driver.mjs <pacote construído>. Imprime um JSON.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const pacote = process.argv[2];
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "pergunta-real-"));
process.env.PINK_CODING_AGENT_DIR = path.join(pasta, "agent");
const ext = await import(pathToFileURL(path.join(pacote, "examples", "extensions", "subagent", "external.ts")).href);
const agenteTs = await import(pathToFileURL(path.join(pacote, "extensions", "pink-agente.ts")).href);
const mcpFile = path.join(pacote, "extensions", "pink-mcp-server.mjs");
const trabalho = path.join(pasta, "trabalho");
fs.mkdirSync(trabalho, { recursive: true });
const pids = [];
const start = (cmd, args, opts) => {
  const c = spawn(cmd, args, opts);
  if (c.pid) pids.push(c.pid);
  return c;
};
const claudeExe = process.env.USERPROFILE ? path.join(process.env.USERPROFILE, ".local", "bin", "claude.exe") : "claude";

// a janela do Pink: registra o que mostrou e escolhe "Verde" (ou a primeira)
// PERGUNTA_ESCOLHA escolhe a opção (padrão "Verde"); "Azul" prova que a resposta é a escolhida e não a padrão do modelo
const escolha = process.env.PERGUNTA_ESCOLHA ?? "Verde";
const mostrou = [];
const ctxJanela = { hasUI: true, ui: { select: async (titulo, lista) => (mostrou.push({ titulo, lista: [...lista] }), lista.find((l) => l === escolha) ?? lista[0]), input: async () => "" } };
const pink = agenteTs.telaBridge(() => ctxJanela);
const vazio = () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } });
const texto = (r) => (r.messages ?? []).flatMap((m) => (m.content ?? []).map((p) => p.text ?? "")).join(" ");
const out = { pipe: pink.pipe };
const claude = {
  name: "Haiku", command: claudeExe, model: "haiku", args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", fallback: [], source: "builtin", filePath: "h.md", description: "",
  extras: { mcp: { pink: { command: process.execPath, args: [mcpFile, "--tela", pink.pipe, pink.key] } }, instructions: "Responda curto, em português." },
};

try {
  const resume = { keep: true };
  const r = vazio();
  const t0 = Date.now();
  await ext.runExternal(claude, "Use a ferramenta AskUserQuestion para me perguntar uma única vez qual cor eu prefiro, com as opções 'Azul' e 'Verde'. Depois que eu responder, diga só a cor que eu escolhi, em uma palavra.", trabalho, undefined, r, () => {}, start, () => undefined, resume);
  out.stop = r.stopReason ?? null;
  out.erro = String(r.errorMessage ?? "").slice(0, 160);
  out.segundos = Math.round((Date.now() - t0) / 1000);
  out.resposta = texto(r).slice(0, 300);
  out.janela = mostrou;
  out.escolha = escolha;
  if (resume.live) ext.closeKept(resume, true);
} finally {
  out.pids = pids;
  pink.close();
}
console.log(JSON.stringify(out));
