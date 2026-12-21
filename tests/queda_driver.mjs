// Retomada depois de queda (Pink, card 1dfwh7kh4bu): PINK_CRASH_REOPEN=1 no session_start, interruptedAsk, interruptedNative
// e resumeText(texto, true). Fontes do repositório com hooks de dependência; agente, ctx e ui falsos; pasta temporária.
// Uso: node queda_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "queda-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const stubFile = path.join(scratch, "external.mjs");
fs.writeFileSync(stubFile, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
register(new URL("./saida_hooks.mjs", import.meta.url), { data: { stub: stubFile } });
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const fsx = fs;
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const out = {};
const agents = [{ name: "claude" }, { name: "codex" }];
const models = async (agent) => (agent.name === "codex" ? [{ id: "gpt-5", label: "GPT-5" }] : [{ id: "opus", label: "opus" }]);
const lastFile = mod.lastFile(process.env.PINK_CODING_AGENT_DIR);

// um Pink novo; `last` diz qual agente o Pink reabre sozinho (arquivo agent-ultimo.json); `entries` é a sessão
function boot({ last, entries = [], crashed = false }) {
  fsx.rmSync(lastFile, { force: true });
  if (last) fsx.mkdirSync(path.dirname(lastFile), { recursive: true }), fsx.writeFileSync(lastFile, JSON.stringify(last));
  const handlers = {}, runs = [], sent = [], notes = [], users = [];
  const pi = { registerCommand: () => {}, on: (e, f) => (handlers[e] = f), sendMessage() {}, sendUserMessage: (t) => users.push(t), registerMessageRenderer() {} };
  const ui = { notify: (text, level) => notes.push({ text, level }), setStatus() {}, setWidget() {}, select: async () => undefined, confirm: async () => true };
  const run = async (agent, text, cwd, signal, result, emit, start, ask, resume) => {
    runs.push({ agent: agent.name, text, resumeId: resume?.id ?? null });
    resume.id = resume.id ?? "sess-nova";
    result.messages.push({ content: [{ type: "text", text: "ok" }] });
    result.stopReason = "stop";
    emit();
  };
  mod.default(pi, () => agents, run, models, () => ({}), () => Promise.reject(new Error("sem tui")), () => ({ pipe: "x", key: "k", close() {} }), undefined);
  const ctx = { hasUI: true, mode: "tui", cwd: "C:\\proj", ui, sessionManager: { getBranch: () => entries } };
  if (crashed) process.env.PINK_CRASH_REOPEN = "1";
  else delete process.env.PINK_CRASH_REOPEN;
  return { handlers, runs, notes, users, ctx };
}
const start = async (b) => {
  await b.handlers.session_start({ reason: "startup" }, b.ctx);
  await tick();
};
const pedido = (agent, text) => ({ type: "custom_message", customType: "pink-agente-pedido", details: { agent, text } });
const resposta = (agent) => ({ type: "custom_message", customType: "pink-agente", details: { agent } });
const user = (text) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
const assistant = (stopReason) => ({ type: "message", message: { role: "assistant", stopReason, content: [] } });
const toolResult = () => ({ type: "message", message: { role: "toolResult", content: [] } });
const codex = { agent: "codex", model: "gpt-5" };
const claude = { agent: "claude", model: "opus" };

// ---- funções puras
out.askCut = mod.interruptedAsk([pedido("codex", "faça X")], "codex");
out.askDone = mod.interruptedAsk([pedido("codex", "faça X"), resposta("codex")], "codex");
out.askOtherAgent = mod.interruptedAsk([pedido("codex", "faça X")], "claude");
out.askEmpty = mod.interruptedAsk(undefined, "codex") ?? null;
out.nativeCut = mod.interruptedNative([user("faça Y")]);
out.nativeTool = mod.interruptedNative([user("faça Y"), toolResult()]);
out.nativeToolUse = mod.interruptedNative([user("faça Y"), assistant("toolUse")]);
out.nativeDone = mod.interruptedNative([user("faça Y"), assistant("stop")]) ?? null;
out.nativeAborted = mod.interruptedNative([user("faça Y"), assistant("aborted")]) ?? null;
out.resumeCrashed = mod.resumeText("faça X", true);
out.resumePlain = mod.resumeText("faça X");

// ---- session_start: positivos
{
  const b = boot({ last: codex, entries: [pedido("codex", "faça X")], crashed: true });
  await start(b);
  out.posAgent = { runs: b.runs.length, notice: b.notes.some((n) => n.text.includes("caiu no meio de um pedido")), envLeft: process.env.PINK_CRASH_REOPEN ?? null };
}
{
  const b = boot({ entries: [user("faça Y")], crashed: true });
  await start(b);
  out.posNative = { users: b.users, notice: b.notes.some((n) => n.text.includes("caiu no meio de um pedido")) };
}

// ---- session_start: negativos
{
  const b = boot({ last: codex, entries: [pedido("codex", "faça X"), resposta("codex")], crashed: true });
  await start(b);
  out.negConcluded = { runs: b.runs.length };
}
{
  const b = boot({ entries: [user("faça Y"), assistant("aborted")], crashed: true });
  await start(b);
  out.negAborted = { users: b.users.length, runs: b.runs.length };
}
{
  const b = boot({ last: claude, entries: [pedido("codex", "faça X")], crashed: true });
  await start(b);
  out.negOtherAgent = { runs: b.runs.length };
}
{
  const b = boot({ last: codex, entries: [pedido("codex", "faça X")], crashed: false });
  await start(b);
  out.negNoEnv = { runs: b.runs.length };
}

// ---- a env não vaza: a abertura seguinte, sem env, não repete o pedido
{
  const b = boot({ last: codex, entries: [pedido("codex", "faça X")], crashed: true });
  await start(b);
  const leftAfterFirst = process.env.PINK_CRASH_REOPEN ?? null;
  const next = boot({ last: codex, entries: [pedido("codex", "faça X")], crashed: false });
  await start(next);
  out.noLeak = { leftAfterFirst, nextRuns: next.runs.length };
}

// ---- fim: nenhum arquivo fora da pasta temporária
out.envDir = process.env.PINK_CODING_AGENT_DIR;
out.scratch = scratch;
delete process.env.PINK_CRASH_REOPEN;
process.stdout.write(JSON.stringify(out) + "\n");
