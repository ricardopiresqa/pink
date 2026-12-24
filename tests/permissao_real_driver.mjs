// driver REAL do test_pink_permissao_mantido.py (1.0.80): claude haiku e codex de verdade, barato e sem janela.
// Uso: node permissao_real_driver.mjs <pacote construído> <aprova|nega|segundoplano|codex>
// O pipe de permissão é um telaBridge do pink-agente.ts com __pinkExternalAsk que aprova ou nega. Imprime um JSON.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const pacote = process.argv[2];
const modo = process.argv[3];
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "permissao-real-"));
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
const achaPrograma = (nome) => {
  const dir = path.join(process.env.APPDATA ?? "", "npm");
  for (const ext2 of [".cmd", ".exe"]) if (fs.existsSync(path.join(dir, nome + ext2))) return path.join(dir, nome + ext2);
  return nome;
};
const claudeExe = process.env.LOCALAPPDATA ? path.join(process.env.USERPROFILE, ".local", "bin", "claude.exe") : "claude";

const aprovar = modo !== "nega";
globalThis.__pinkExternalAsk = async (titulo, corpo) => (globalThis.__pinkUltimo = { titulo, corpo }, aprovar);
// janela do Pink para o AskUserQuestion: registra as opções e escolhe "Verde" (ou a primeira, se não houver)
const perguntas = [];
const ctxJanela = { hasUI: true, ui: { select: async (titulo, lista) => (perguntas.push({ titulo, lista }), lista.find((l) => l === "Verde") ?? lista[0]), input: async () => "" } };
const pink = agenteTs.telaBridge(() => ctxJanela);
const vazio = () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } });
const texto = (r) => (r.messages ?? []).flatMap((m) => (m.content ?? []).map((p) => p.text ?? "")).join(" ");
const out = { modo, pipe: pink.pipe };

const claude = (model, extra = {}) => ({
  name: "Haiku", command: claudeExe, model, args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", fallback: [], source: "builtin", filePath: "h.md", description: "",
  extras: { mcp: { pink: { command: process.execPath, args: [mcpFile, "--tela", pink.pipe, pink.key] } }, instructions: "Responda curto, em português." },
  ...extra,
});

try {
  if (modo === "aprova" || modo === "nega") {
    const resume = { keep: true };
    const r = vazio();
    const t0 = Date.now();
    await ext.runExternal(claude("haiku"), "Crie o arquivo teste-perm.txt com o texto ok nesta pasta. Depois responda só: feito.", trabalho, undefined, r, () => {}, start, () => undefined, resume);
    out.stop = r.stopReason ?? null;
    out.erro = String(r.errorMessage ?? "").slice(0, 160);
    out.segundos = Math.round((Date.now() - t0) / 1000);
    out.arquivoCriado = fs.existsSync(path.join(trabalho, "teste-perm.txt"));
    out.resposta = texto(r).slice(0, 160);
    out.pergunta = globalThis.__pinkUltimo ?? null;
    if (resume.live) ext.closeKept(resume, true);
  }
  if (modo === "segundoplano") {
    const resume = { keep: true };
    let entregue = null;
    resume.late = { fresh: () => vazio(), deliver: (r) => (entregue = r), quietMs: 1000, idleMs: 180000 };
    const r = vazio();
    await ext.runExternal(claude("haiku"), "Rode em segundo plano (run_in_background) o comando: sleep 12 && echo fimbg . Depois responda só: lancei.", trabalho, undefined, r, () => {}, start, () => undefined, resume);
    out.turnoStop = r.stopReason ?? null;
    out.turnoTexto = texto(r).slice(0, 160);
    out.vivoDepoisDoTurno = Boolean(resume.live && resume.live.child.exitCode == null);
    const t0 = Date.now();
    while (!entregue && Date.now() - t0 < 150000) await new Promise((ok) => setTimeout(ok, 1000));
    out.lateEntregue = Boolean(entregue);
    out.lateTexto = entregue ? texto(entregue).slice(0, 200) : null;
    if (resume.live) ext.closeKept(resume, true);
  }
  if (modo === "codex") {
    const codex = (model) => ({ name: "Codex", command: achaPrograma("codex"), model, args: ["app-server", "--listen", "stdio://"], external: "codex", systemPrompt: "", fallback: [], source: "builtin", filePath: "c.md", description: "" });
    const resume = { keep: true };
    const r1 = vazio();
    await ext.runExternal(codex("gpt-6-luna"), "Responda só: ok", trabalho, undefined, r1, () => {}, start, () => undefined, resume);
    const pid1 = resume.live?.child?.pid ?? null;
    const r2 = vazio();
    await ext.runExternal(codex("gpt-6.1-terra"), "Responda só: ok", trabalho, undefined, r2, () => {}, start, () => undefined, resume);
    out.luna = { stop: r1.stopReason ?? null, texto: texto(r1).slice(0, 80), erro: String(r1.errorMessage ?? "").slice(0, 160) };
    out.terra = { stop: r2.stopReason ?? null, texto: texto(r2).slice(0, 80), erro: String(r2.errorMessage ?? "").slice(0, 120) };
    out.mesmoPid = pid1 != null && resume.live?.child?.pid === pid1;
    out.pid = pid1;
    if (resume.live) ext.closeKept(resume, true);
  }
} finally {
  out.pids = pids;
  pink.close();
  delete globalThis.__pinkExternalAsk;
}
console.log(JSON.stringify(out));
