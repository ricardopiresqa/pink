# ruff: noqa: E501
"""Cards 1dfwh7kgf8g (Claude), 1dfwh7kgf8h (Codex) e 1dfwh7kgf8j (ACP): agentes instalados como subagentes do Pink.

Um driver de node importa o external.ts do pacote construído e roda o runExternal contra processos falsos (scripts de
node que falam stream-json, o JSON-RPC do codex app-server e o ACP), com as mensagens no formato real. Confere a
tradução para mensagens do subagente, os pedidos de aprovação virando pergunta e as mensagens de erro. Também confere
que os patches entraram no pacote. Não roda nenhum agente de verdade.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, cli, package_dir  # noqa: E402, F401 - fixtures do pacote construido (cli: instalado com as dependências)

ESC_COLOR = re.compile(r"\x1b\[[0-9;]*m")  # o brilho da etapa atual pinta letra por letra (shimmer): confere o texto sem as cores

def KEEP(code: str) -> str:
    # remoteDb usa filho unref: o snippet precisa de um timer ativo até o fim, senão a consulta some
    return 'const __keep = setInterval(() => {}, 1000);\n' + code + '\nclearInterval(__keep);\n'


FAKE_CLAUDE = r"""
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  say({ type: "system", subtype: "hook_started" });
  say({ type: "system", subtype: "init", model: "claude-fake", session_id: "claude-sess" });
  say({ type: "assistant", message: { content: [{ type: "text", text: "Vou ler." }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }] } });
  if (input.includes("sem login")) return say({ type: "result", is_error: true, num_turns: 0, result: "Invalid API key · Please run /login", usage: {} });
  say({ type: "result", subtype: "success", is_error: false, num_turns: 2, result: "eco: " + input + " args=" + process.argv.slice(2).join(" "), usage: { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 4 } });
});
"""

FAKE_CODEX = r"""
const rl = (await import("node:readline")).createInterface({ input: process.stdin });
const fs = await import("node:fs");
const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
let task = "";
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ agent: "codex", ...m }) + "\n");
  if (m.method === "initialize") return say({ id: m.id, result: { userAgent: "fake" } });
  if (m.method === "initialized") return;
  if (m.method === "model/list") return say({ id: m.id, result: { data: [{ id: "a", model: "gpt-5", displayName: "GPT-5", isDefault: true, hidden: false }, { id: "h", model: "oculto", displayName: "x", hidden: true }, { id: "m", model: "gpt-mini", displayName: "GPT mini", hidden: false }], nextCursor: null } });
  if (m.method === "thread/start") return say({ id: m.id, result: { thread: { id: "th1" }, model: m.params.model ?? "gpt-fake", cwd: m.params.cwd, approvalPolicy: m.params.approvalPolicy, sandbox: m.params.sandbox } });
  if (m.method === "thread/resume") return say({ id: m.id, result: { thread: { id: m.params.threadId }, model: "gpt-retomado" } });
  if (m.method === "turn/start") {
    task = m.params.input[0].text;
    say({ id: m.id, result: { turn: { id: "t1" } } });
    if (task.startsWith("mcp:")) return say({ id: 98, method: "mcpServer/elicitation/request", params: { threadId: "th1", turnId: "t1", serverName: task.slice(4), mode: "form", message: "Permitir a ferramenta?", requestedSchema: {} } });
    if (task.includes("sem login")) return say({ method: "turn/completed", params: { turn: { id: "t1", status: "failed", items: [], error: { message: "401 Unauthorized: please sign in" } } } });
    return say({ id: 99, method: "item/commandExecution/requestApproval", params: { command: "rm -rf build", cwd: "C:\\proj", reason: "limpar" } });
  }
  if (m.id === 98) return say({ method: "turn/completed", params: { turn: { id: "t1", status: "completed", items: [{ type: "agentMessage", id: "e", text: `mcp ${m.result.action}` }] } } });
  if (m.id === 99) {
    say({ method: "item/started", params: { item: { type: "commandExecution", id: "c1", command: "rm -rf build" } } });
    say({ method: "item/completed", params: { item: { type: "commandExecution", id: "c1", command: "rm -rf build" } } });
    say({ method: "item/completed", params: { item: { type: "fileChange", id: "f1", changes: [{ path: "src/a.ts", kind: { type: "update" } }, { path: "src/novo.ts", kind: { type: "add" } }] } } });
    const text = `decisão ${m.result.decision} para: ${task}`;
    say({ method: "item/completed", params: { item: { type: "agentMessage", id: "m1", text } } });
    say({ method: "thread/tokenUsage/updated", params: { tokenUsage: { total: { totalTokens: 130, inputTokens: 120, cachedInputTokens: 100, outputTokens: 10 }, last: { totalTokens: 130 } } } });
    say({ method: "turn/completed", params: { turn: { id: "t1", status: "completed", items: [{ type: "agentMessage", id: "m1", text }] } } });
  }
});
"""

FAKE_ACP = r"""
const rl = (await import("node:readline")).createInterface({ input: process.stdin });
const fs = await import("node:fs");
const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
let promptId;
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ agent: "acp", ...m }) + "\n");
  if (m.method === "initialize") return say({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  if (m.method === "session/load") {
    say({ jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "HISTORICO" } } } });
    return say({ jsonrpc: "2.0", id: m.id, result: {} });
  }
  if (m.method === "session/new") return say({ jsonrpc: "2.0", id: m.id, result: { sessionId: "s-" + require_cwd(m.params.cwd), configOptions: [{ id: "modelo", category: "model", type: "select", currentValue: "a/1", options: [{ group: "g", name: "G", options: [{ value: "a/1", name: "A 1" }, { value: "b/2", name: "B 2" }] }] }] } });
  if (m.method === "session/set_config_option") return say(m.params.value === "ruim" || m.params.configId !== "modelo" ? { jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "modelo desconhecido" } } : { jsonrpc: "2.0", id: m.id, result: {} });
  if (m.method === "session/prompt") {
    promptId = m.id;
    const up = (u) => say({ jsonrpc: "2.0", method: "session/update", params: { sessionId: m.params.sessionId, update: u } });
    if (m.params.prompt.at(-1).text === "tarde") { // subagente em segundo plano: o turno acaba e a resposta vem depois
      up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "aguardando o subagente" } });
      say({ jsonrpc: "2.0", id: m.id, result: { stopReason: "end_turn" } });
      setTimeout(() => up({ sessionUpdate: "tool_call", toolCallId: "t1", title: "ls", kind: "execute" }), 100); // fora do turno, e silêncio maior que quietMs depois
      return setTimeout(() => { up({ sessionUpdate: "usage_update" }); up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "BANANA " } }); say({ jsonrpc: "2.0", id: 8, method: "session/request_permission", params: { toolCall: { title: "tarde" }, options: [{ optionId: "sim", kind: "allow_once" }, { optionId: "nao", kind: "reject_once" }] } }); }, 800);
    }
    up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Vou editar. " } });
    up({ sessionUpdate: "tool_call", toolCallId: "k1", title: "Editar src/b.ts", kind: "edit", locations: [{ path: "src/b.ts" }] });
    return say({ jsonrpc: "2.0", id: 7, method: "session/request_permission", params: { sessionId: m.params.sessionId, toolCall: { toolCallId: "k1", title: "Editar src/b.ts" }, options: [{ optionId: "sim", kind: "allow_once", name: "Permitir" }, { optionId: "nao", kind: "reject_once", name: "Recusar" }] } });
  }
  if (m.id === 8 && !m.method) return say({ jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "permissao " + m.result.outcome.optionId } } } });
  if (m.id === 7) {
    say({ jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Escolha: " + m.result.outcome.optionId } } } });
    say({ jsonrpc: "2.0", id: promptId, result: { stopReason: "end_turn", usage: { inputTokens: 50, outputTokens: 7, cachedReadTokens: 5 } } });
  }
});
function require_cwd(cwd) { return cwd ? "ok" : "sem-cwd"; }
"""

DRIVER = r"""
const [url, root, claudeJs, codexJs, acpJs] = process.argv.slice(1);
const ext = await import(url);
const path = await import("node:path");
const { spawn } = await import("node:child_process");
const out = {};

// descoberta: o .exe antes do .cmd do npm; cada agente com o seu modo
const bin = path.join(root, "bin");
const files = new Set(["claude.exe", "codex.cmd", "codex.exe", "opencode.cmd", "cline.cmd"].map((f) => path.join(bin, f)));
const found = ext.externalAgents({ PATH: ["C:\\nada", bin].join(path.delimiter) }, (f) => files.has(f), "win32");
out.found = found.map((a) => [a.name, a.external, path.basename(a.command), a.args.join(" ")]);
out.missing = ext.externalAgents({ PATH: "C:\\nada" }, (f) => files.has(f), "win32");

const fresh = () => ({ messages: [], stderr: "", exitCode: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 } });
const parts = (r) => r.messages.map((m) => m.content.map((p) => (p.type === "text" ? `text:${p.text}` : p.type === "thinking" ? `thinking:${p.thinking}` : `${p.name}:${p.arguments.path ?? p.arguments.command ?? p.arguments.file_path ?? p.arguments.title ?? ""}`)));
const fake = (script) => (cmd, args, opts) => { out.spawned = (out.spawned ?? []).concat([{ cmd, args, shell: opts.shell, cwd: opts.cwd }]); return spawn(process.execPath, [script, ...args], { ...opts, shell: false }); };
const agent = (name, kind, args, command = `C:\\bin\\${name}.exe`) => ({ name, external: kind, args, command });
const asked = [];
const say = (answer) => () => async (title, body) => (asked.push({ title, body }), answer);
const summary = (r, emits) => ({ stop: r.stopReason, error: r.errorMessage ?? null, model: r.model, usage: r.usage, parts: parts(r), exit: r.exitCode, emits });

let emits = 0;
let r = await ext.runExternal(agent("claude", "claude", ["-p", "--output-format", "stream-json", "--verbose"]), "-faça algo", root, undefined, fresh(), () => emits++, fake(claudeJs));
out.claude = summary(r, emits);
r = await ext.runExternal(agent("claude", "claude", []), "sem login", root, undefined, fresh(), () => {}, fake(claudeJs));
out.claudeLogin = summary(r, 0);

r = await ext.runExternal(agent("codex", "codex", ["app-server", "--listen", "stdio://"], "C:\\npm\\codex.cmd"), "arrumar build", root, undefined, fresh(), () => {}, fake(codexJs), say(true));
out.codexYes = summary(r, 0);
r = await ext.runExternal(agent("codex", "codex", []), "arrumar build", root, undefined, fresh(), () => {}, fake(codexJs), say(false));
out.codexNo = r.messages.at(-1).content[0].text;
r = await ext.runExternal(agent("codex", "codex", []), "arrumar build", root, undefined, fresh(), () => {}, fake(codexJs), () => undefined);
out.codexHeadless = r.messages.at(-1).content[0].text;
r = await ext.runExternal(agent("codex", "codex", []), "sem login", root, undefined, fresh(), () => {}, fake(codexJs), say(true));
out.codexLogin = summary(r, 0);

r = await ext.runExternal(agent("opencode", "acp", ["acp"], "C:\\npm\\opencode.cmd"), "editar b", root, undefined, fresh(), () => {}, fake(acpJs), say(true));
out.acpYes = summary(r, 0);
r = await ext.runExternal(agent("opencode", "acp", ["acp"]), "editar b", root, undefined, fresh(), () => {}, fake(acpJs), say(false));
out.acpNo = r.messages.at(-1).content[0].text;

// agente que some no meio: erro claro, sem travar
r = await ext.runExternal(agent("codex", "codex", []), "x", root, undefined, fresh(), () => {}, () => spawn(process.execPath, ["-e", "process.exit(3)"], { stdio: ["pipe", "pipe", "pipe"] }), say(true));
out.dies = { stop: r.stopReason, error: r.errorMessage };
// cancelar mata o processo e avisa como os subagentes do Pink
const ac = new AbortController();
const slow = ext.runExternal(agent("claude", "claude", []), "x", root, ac.signal, fresh(), () => {}, () => spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: ["pipe", "pipe", "pipe"] }));
setTimeout(() => ac.abort(), 300);
out.aborted = await slow.then(() => "terminou", (e) => e.message);
out.asked = [...asked];

// sessão inteira: a conversa continua entre chamadas
const keep = {};
await ext.runExternal(agent("claude", "claude", ["-p"]), "um", root, undefined, fresh(), () => {}, fake(claudeJs), undefined, keep);
r = await ext.runExternal(agent("claude", "claude", ["-p"]), "dois", root, undefined, fresh(), () => {}, fake(claudeJs), undefined, keep);
out.claudeResume = { id: keep.id, last: r.messages.at(-1).content[0].text };
const cx = {};
await ext.runExternal(agent("codex", "codex", []), "a", root, undefined, fresh(), () => {}, fake(codexJs), say(true), cx);
r = await ext.runExternal(agent("codex", "codex", []), "b", root, undefined, fresh(), () => {}, fake(codexJs), say(true), cx);
out.codexResume = { id: cx.id, model: r.model };
const ac2 = { id: "s-antiga" };
r = await ext.runExternal(agent("opencode", "acp", ["acp"]), "c", root, undefined, fresh(), () => {}, fake(acpJs), say(true), ac2);
out.acpResume = { id: ac2.id, parts: parts(r) };
// /agente: o processo ACP fica aberto entre as mensagens (keep) e fecha no closeKept; cancelar fecha e a próxima reabre
const before = out.spawned.length, kept = { keep: true };
await ext.runExternal(agent("opencode", "acp", ["acp"]), "um", root, undefined, fresh(), () => {}, fake(acpJs), say(true), kept);
r = await ext.runExternal(agent("opencode", "acp", ["acp"]), "dois", root, undefined, fresh(), () => {}, fake(acpJs), say(true), kept);
const keptChild = kept.live.child;
const keptAc = new AbortController();
keptAc.abort();
const cancelled = await ext.runExternal(agent("opencode", "acp", ["acp"]), "tres", root, keptAc.signal, fresh(), () => {}, fake(acpJs), say(true), kept).then(() => "terminou", (e) => e.message);
out.kept = { spawns: out.spawned.length - before, id: kept.id, last: r.messages.at(-1).content[0].text, model: r.model, stop: r.stopReason, cancelled, closed: kept.live === undefined, killed: keptChild.killed };
await ext.runExternal(agent("opencode", "acp", ["acp"]), "quatro", root, undefined, fresh(), () => {}, fake(acpJs), say(true), kept);
out.kept.reopened = [out.spawned.length - before, kept.id];
ext.closeKept(kept);

// resposta que chega depois do fim do turno: entregue à parte, com a permissão ainda perguntada
const delivered = [], lateKept = { keep: true };
lateKept.late = { fresh, quietMs: 300, ask: say(true), deliver: (late) => delivered.push({ parts: parts(late), stop: late.stopReason }) };
r = await ext.runExternal(agent("opencode", "acp", ["acp"]), "tarde", root, undefined, fresh(), () => {}, fake(acpJs), say(true), lateKept);
const turnParts = parts(r);
await new Promise((resolve) => setTimeout(resolve, 1500));
out.late = { turn: turnParts, delivered };
ext.closeKept(lateKept);

// modelo escolhido no /agente
r = await ext.runExternal({ ...agent("claude", "claude", ["-p"]), model: "opus" }, "m", root, undefined, fresh(), () => {}, fake(claudeJs));
out.claudeModel = r.messages.at(-1).content[0].text;
r = await ext.runExternal({ ...agent("claude", "claude", ["-p"]), model: "opus", effort: "high" }, "m", root, undefined, fresh(), () => {}, fake(claudeJs));
out.claudeEffort = r.messages.at(-1).content[0].text;
r = await ext.runExternal({ ...agent("codex", "codex", []), model: "gpt-mini" }, "arrumar build", root, undefined, fresh(), () => {}, fake(codexJs), say(true));
out.codexModel = r.model;
r = await ext.runExternal({ ...agent("opencode", "acp", ["acp"]), model: "b/2" }, "editar b", root, undefined, fresh(), () => {}, fake(acpJs), say(true));
out.acpModel = [r.stopReason, r.model];
// sem aprovação da pessoa: o modelo ruim não passa, fica o erro (pergunta uma vez e recusa)
r = await ext.runExternal({ ...agent("opencode", "acp", ["acp"]), model: "ruim" }, "editar b", root, undefined, fresh(), () => {}, fake(acpJs), say(false));
out.acpBadModel = [r.stopReason, r.errorMessage];
// aprovada a sugestão (primeiro modelo da lista que não foi tentado): roda de novo nele e responde
r = await ext.runExternal({ ...agent("opencode", "acp", ["acp"]), model: "ruim" }, "editar b", root, undefined, fresh(), () => {}, fake(acpJs), say(true));
out.acpSuggest = [r.stopReason, r.model];
out.listCodex = await ext.listModels(agent("codex", "codex", []), root, fake(codexJs));
out.listAcp = await ext.listModels(agent("opencode", "acp", ["acp"]), root, fake(acpJs));
out.listClaude = (await ext.listModels(agent("claude", "claude", []), root)).map((m) => m.id);
out.listSilent = await ext.listModels(agent("codex", "codex", []), root, () => spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { stdio: ["pipe", "pipe", "pipe"] }), 300).then(() => "ok", (e) => e.message);
// opencode: o comando e o arquivo chegam no tool_call_update; o pensamento vira "+ Pensou"
const live = fresh(), st = { text: "" };
const up = (u) => ext.applyAcpUpdate(u, live, st, () => {});
up({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "pensando" } });
up({ sessionUpdate: "tool_call", toolCallId: "x1", title: "shell", kind: "execute", rawInput: {} });
up({ sessionUpdate: "tool_call_update", toolCallId: "x1", title: "echo ola", rawInput: { command: "echo ola", workdir: "C:\\p" } });
up({ sessionUpdate: "tool_call", toolCallId: "x2", title: "read", kind: "read", rawInput: {}, locations: [{ path: "C:\\p\\a.txt" }] });
up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "pronto" } });
out.acpLive = { parts: parts(live), text: st.text };
out.acpOld = ext.acpModels({ models: { currentModelId: "x", availableModels: [{ modelId: "x", name: "X" }, { modelId: "y" }] } });

// o Pink junto: MCPs (sem os thoth*), regras, skills e o próprio Pink como MCP
const extras = ext.pinkExtras({
  mcp: { thoth: { type: "http", url: "https://x", headers: { Authorization: "segredo" }, exposure: "direct" }, "thoth-board": { command: "py" }, playwright: { command: "node", args: ["pw.js"], timeout: 5 }, web: { type: "http", url: "https://w", headers: { K: "v" } } },
  rules: "Responda em português.",
  skills: [{ name: "deploy", description: "Publica\no site", path: "C:\\skills\\deploy\\SKILL.md" }],
  server: { command: "node", args: ["pink-mcp-server.mjs"] },
});
out.extras = { names: Object.keys(extras.mcp), playwright: extras.mcp.playwright, instructions: extras.instructions };
out.codexConfig = ext.codexMcpConfig(extras.mcp, ["PATH", "THOTH_TOKEN"]);
const elicit = async (server, ask) => (await ext.runExternal(agent("codex", "codex", []), `mcp:${server}`, root, undefined, fresh(), () => {}, fake(codexJs), ask)).messages.at(-1).content[0].text;
out.elicit = [await elicit("pink", () => undefined), await elicit("outro", () => undefined), await elicit("outro", say(true))];
out.acpServers = [ext.acpMcpServers(extras.mcp, true), ext.acpMcpServers(extras.mcp, false).map((s) => s.name)];
const never = () => new Promise(() => {});
const hold = setInterval(() => {}, 1000); // o prazo usa unref (não segura o Pink aberto): aqui algo tem de manter o node vivo
out.acpStep = [
	(await ext.acpStep({ exited: never() }, "opencode", "session/new", never(), 50)).error.message,
	(await ext.acpStep({ exited: Promise.resolve(3) }, "opencode", "initialize", never(), 5000)).error.message,
	(await ext.acpStep({ exited: never() }, "opencode", "initialize", Promise.resolve({ result: "ok" }), 5000)).result,
];
clearInterval(hold);
// Esc num agente preso: no Windows, mata a árvore (o kill do cmd do npm deixava o opencode.exe vivo)
const killed = [], liveFake = () => ({ live: { child: { pid: 4321, stdin: { end() {} }, kill() {} } } });
ext.closeKept(liveFake(), true, (cmd, args) => (killed.push([cmd, ...args]), { on() {} }));
ext.closeKept(liveFake(), false, (cmd, args) => (killed.push([cmd, ...args]), { on() {} }));
out.forceKill = killed;
const fsx = await import("node:fs");
process.env.FAKE_LOG = path.join(root, "log.jsonl");
r = await ext.runExternal({ ...agent("claude", "claude", ["-p"]), extras }, "x", root, undefined, fresh(), () => {}, fake(claudeJs));
const echoed = r.messages.at(-1).content[0].text.split("args=")[1].split(" ");
const mcpFile = echoed[echoed.indexOf("--mcp-config") + 1];
out.claudeExtras = { flags: echoed.filter((a) => a.startsWith("--")), mcpGone: !fsx.existsSync(mcpFile) };
await ext.runExternal({ ...agent("codex", "codex", []), extras, effort: "high" }, "arrumar build", root, undefined, fresh(), () => {}, fake(codexJs), say(true));
const k1 = {};
await ext.runExternal({ ...agent("opencode", "acp", ["acp"]), extras }, "primeira", root, undefined, fresh(), () => {}, fake(acpJs), say(true), k1);
const log = fsx.readFileSync(process.env.FAKE_LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const ts = log.find((m) => m.method === "thread/start").params;
out.codexExtras = { dev: ts.developerInstructions === extras.instructions, config: Object.keys(ts.config ?? {}) };
out.codexEffort = log.find((m) => m.method === "turn/start" && m.params?.effort)?.params.effort ?? null;
const sn = log.find((m) => m.method === "session/new").params;
const sp = log.find((m) => m.method === "session/prompt").params;
out.acpExtras = { servers: sn.mcpServers.map((s) => s.name), first: sp.prompt.map((b) => b.text.slice(0, 6)) };
delete process.env.FAKE_LOG;
console.log(JSON.stringify(out));
"""

SESSION_DRIVER = r"""
const [url, tuiUrl, codingUrl] = process.argv.slice(1);
const mod = await import(url);
const sent = [], notes = [], status = [], commands = {}, handlers = {}, runs = [], widgets = [], renderers = {};
const pi = { registerCommand: (name, spec) => (commands[name] = spec), on: (event, fn) => (handlers[event] = fn), sendMessage: (m) => sent.push(m), registerMessageRenderer: (type, fn) => (renderers[type] = fn) };
const agents = [{ name: "claude", external: "claude" }, { name: "codex", external: "codex" }];
let release, devagarSignal;
const run = async (agent, text, cwd, signal, result, emit, start, ask, resume) => {
  out.extrasSeen = agent.extras?.instructions ?? null;
  runs.push({ agent: agent.name, model: agent.model ?? null, effort: agent.effort ?? null, text, cwd, sameResume: runs.length ? resume === runs[0].resume : true, resume, resumeId: resume?.id ?? null });
  resume.id = resume.id ?? "sess-1";
  if (text === "falha") throw new Error("falha de teste");
  if (text === "bg") { globalThis.__lastResume = resume; result.subagents = { ...(result.subagents ?? {}), b1: { agent: "tifa", task: "Gherkin", started: Date.now(), state: "running", background: true } }; }
  if (text === "after" || text === "ok2" || text === "ok3") subsSeen.push(Object.keys(result.subagents ?? {}));
  if (text === "devagar") { devagarSignal = signal; await new Promise((r) => (release = r)); }
  result.messages.push({ content: [{ type: "toolCall", name: "bash", arguments: { command: "ls -la" } }] }, { content: [{ type: "text", text: `resposta a ${text}` }] });
  result.stopReason = "stop";
  emit();
};
const menus = [];
const subsSeen = [];
const models = async (agent) => (agent.name === "codex" ? [{ id: "gpt-5", label: "GPT-5", current: true }, { id: "gpt-mini", label: "GPT mini", efforts: ["low", "high"], effort: "low" }] : [{ id: "opus", label: "opus" }]);
mod.default(pi, () => agents, run, models, () => ({ mcp: {}, instructions: "regras do pink" }), () => Promise.all([import(tuiUrl), import(codingUrl)]));
const answers = [];
const plain = { fg: (c, s) => s, bold: (s) => s, bg: (c, s) => s };
const shown = (v) => (typeof v === "function" ? v({ requestRender() {} }, plain).render(80) : v).join("|").trim();
const factories = {};
const notifications = [];
const ui = { notify: (text, level) => (notifications.push({ text, level }), notes.push(level)), setStatus: (k, v) => status.push(v ?? null), setWidget: (k, v, o) => (factories[k] = v, widgets.push([k, v ? shown(v) : null, o?.placement ?? null])), select: async (title, options) => (menus.push([title, options]), answers.shift()), confirm: async () => true };
answers.push("Padrão do claude");
const ctx = { hasUI: true, cwd: "C:\\proj", ui };
const input = (text, c = ctx) => handlers.input({ text, source: "interactive" }, c);
const out = {};
out.before = (await input("oi")).action;
await commands.agente.handler("nao-existe", ctx);
out.unknown = notes.at(-1);
await commands.agente.handler("claude", ctx);
out.slash = (await input("/model")).action;
out.first = (await input("primeira")).action;
await new Promise((r) => setTimeout(r, 20));
out.second = (await input("segunda")).action;
await new Promise((r) => setTimeout(r, 20));
out.sent = sent.map((m) => [m.customType, m.content]);
out.runs = runs.map((r) => [r.agent, r.text, r.cwd, r.sameResume]);
input("devagar");
await new Promise((r) => setTimeout(r, 20));
const notesBefore = notes.length;
out.busy = [(await input("outra")).action, notes.length - notesBefore, (await input("e mais")).action];
out.queueShown = shown(factories["pink-agente-trabalhando"]); // a fila desenhada agora, dentro do "Trabalhando"
out.sendNowIdle = globalThis.__pinkAgentBusy;
out.working = widgets.filter((w) => w[0] === "pink-agente-trabalhando" && w[1]).at(-1);
release();
await new Promise((r) => setTimeout(r, 20));
out.workingEnd = widgets.filter((w) => w[0] === "pink-agente-trabalhando").at(-1);
out.queueEnd = globalThis.__pinkAgentBusy;
out.queued = runs.slice(-2).map((r) => r.text); // a fila saiu depois do "devagar", numa mensagem só
out.status = status.filter(Boolean).slice(0, 3);
input("devagar");
await new Promise((r) => setTimeout(r, 20));
await input("fila antes");
out.abortAfterEnter = devagarSignal.aborted; // Enter: só enfileira
out.sendNow =globalThis.__pinkAgentSendNow("agora"); // ctrl+enter: envia na hora (sem claude aberto: interrompe e manda em seguida)
out.abortAfterSendNow = devagarSignal.aborted;
release(); // o run falso ignora o sinal; solta o "devagar" como o abort faria
await new Promise((r) => setTimeout(r, 20));
out.afterSendNow = runs.slice(-2).map((r) => r.text);
input("devagar");
await new Promise((r) => setTimeout(r, 20));
out.interruptBusy = globalThis.__pinkAgentInterrupt(); // Esc: aborta
out.abortAfterEsc = devagarSignal.aborted;
release();
await new Promise((r) => setTimeout(r, 20));
out.interruptIdle = globalThis.__pinkAgentInterrupt();
out.sendNowFree = globalThis.__pinkAgentSendNow("livre"); // agente livre: false, e o Pink manda pelo Enter
answers.push("codex", "GPT mini — gpt-mini", "high");
await commands.agente.handler("", ctx);
out.picked = runs.length && (await input("pelo menu"), await new Promise((r) => setTimeout(r, 20)), [runs.at(-1).agent, runs.at(-1).model, runs.at(-1).effort]);
await commands.agente.handler("claude opus", ctx);
await input("direto");
await new Promise((r) => setTimeout(r, 20));
out.direct = [runs.at(-1).agent, runs.at(-1).model, status.at(-1)];
await commands.agente.handler("codex x;rm", ctx);
out.badModel = [notes.at(-1), runs.length];
answers.push(undefined);
await commands.agente.handler("codex", ctx);
out.cancelKeeps = (await input("ainda claude"), await new Promise((r) => setTimeout(r, 20)), runs.at(-1).agent);
out.menus = menus;
answers.push("Voltar ao Pink (desliga o claude)");
await commands.agente.handler("", ctx);
out.back = [(await input("pro pink")).action, menus.at(-1)[1][0]];
const theme = { fg: (c, s) => s, bold: (s) => s, bg: (c, s) => s };
await new Promise((r) => setTimeout(r, 300));
(await import(codingUrl)).initTheme?.(); // o Pink inicia o tema ao abrir; aqui o driver faz isso
const draw = (type, message) => renderers[type]?.(message, { outputPad: 1, expanded: false }, theme)?.render(60).join("\n").replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+$/gm, "") ?? null;
out.renderers = Object.keys(renderers).sort();
out.drawAsk = draw("pink-agente-pedido", { content: "› claude: oi", details: { agent: "claude", text: "oi" } });
const answerSteps = [{ kind: "thinking", ms: 400, text: "vou listar" }, { kind: "tool", line: "Rodou: echo ola" }, { kind: "text", text: "**olá**" }];
const strip = (rows) => rows.join("\n").replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+$/gm, "");
const answer = renderers["pink-agente"]?.({ content: "**olá**", details: { agent: "opencode", model: "opencode/big-pickle", steps: answerSteps, ms: 7200, output: 49 } }, { outputPad: 1, expanded: false }, theme);
const clickRow = (text) => { const rows = answer.render(60).map((r) => r.replace(/\x1b\[[0-9;]*m/g, "")); const y = rows.findIndex((r) => r.includes(text)); return answer.handleMouse({ type: "click", button: "left", x: 2, y, width: 60, height: rows.length, screenX: 2, screenY: y }); };
out.clickGroup = [clickRow("1 comando"), strip(answer.render(60))];
clickRow("Pensou");
out.clickThought = strip(answer.render(60));
globalThis.__pinkThinkingShown = true;
out.ctrlT = strip(renderers["pink-agente"]({ content: "x", details: { agent: "opencode", steps: answerSteps } }, { outputPad: 1 }, theme).render(60));
globalThis.__pinkThinkingShown = undefined;
out.drawAnswer = draw("pink-agente", { content: "**olá**", details: { agent: "opencode", model: "opencode/big-pickle", steps: answerSteps, ms: 7200, output: 49 } });
out.tools = [mod.pinkTool({ name: "Read", arguments: { file_path: "C:\\proj\\src\\a.ts" } }, "C:\\proj"), mod.pinkTool({ name: "Glob", arguments: { pattern: "*.ts" } }), mod.pinkTool({ name: "tool", arguments: { title: "Algo" } }), mod.pinkTool({ name: "tool", arguments: { title: "execute", code: 'return await tools.pink.pink_tela({ action: "list_windows" });' } }), mod.pinkTool({ name: "mcp__pink__pink_tela", arguments: { action: "click", args: { pid: 1, x: 120, y: 340 } } }), mod.pinkTool({ name: "mcp__pink__pink_tela", arguments: { action: "type_text", args: { pid: 1, text: "RTX 5070 Ti" } } })];
const tl = (line) => ({ kind: "tool", line });
out.compact = mod.compact([tl("tela · list_windows"), tl("tela · get_window_state"), tl("tela · click 1, 2"), tl("tela · get_window_state"), { kind: "text", text: "ok" }, tl("Leu a.ts"), tl("Leu a.ts"), tl("tela · hotkey ctrl+t")]).map((step) => step.line ?? step.text);
// o menu com busca do /agente: digitar filtra, Enter escolhe, Esc cancela (como o /model)
const press = (keys) => mod.pick({ mode: "tui", ui: { custom: (factory) => new Promise((resolve) => { const box = factory({ requestRender() {} }, theme, {}, resolve); for (const key of keys) box.handleInput(key); out.pickDrawn ??= box.render(60).join("\n").replace(/\x1b\[[0-9;]*m/g, ""); }) } }, "Modelo do codex", ["Padrão do codex", "gpt-5.5", "gpt-5.4-mini", "o3"], () => Promise.all([import(tuiUrl), import(codingUrl)]));
out.pick = [await press(["m", "i", "n", "i", "\r"]), await press(["\x1b[B", "\r"]), await press(["\x1b"]), await press(["o", "3", "\x7f", "\x7f", "\r"])];
const complete = (p) => commands.agente.getArgumentCompletions(p);
out.completeOff = (await complete(""))?.map((i) => i.value) ?? null;
await commands.agente.handler("claude opus", ctx);
out.completeEffort = [(await complete("codex gpt-mini "))?.map((i) => [i.value, i.description ?? null]), await complete("codex gpt-5 ")];
await commands.agente.handler("codex gpt-mini high", ctx);
out.directEffort = status.at(-1);
await commands.agente.handler("codex gpt-mini HIGH;x", ctx);
out.badEffort = notes.at(-1);
await commands.agente.handler("claude opus", ctx);
out.complete = [(await complete(""))?.map((i) => i.value), (await complete("co"))?.map((i) => i.value), (await complete("codex "))?.map((i) => i.value), (await complete("codex gpt-m"))?.map((i) => i.label), await complete("zzz"), await complete("zzz x")];
await commands.agente.handler("off", ctx);
out.after = (await input("de volta")).action;
out.headless = await (async () => {
  await commands.agente.handler("claude", { ...ctx, hasUI: false });
  const n = sent.length;
  await input("sem tela", { ...ctx, hasUI: false });
  return sent.length - n; // pink -p: a resposta já saiu quando o input volta
})();
// retomar (owner 2026-11-24): a sessão do Pink reaberta tem as respostas gravadas; o mesmo agente continua a conversa dele
const branch = [
  { type: "custom_message", customType: "pink-agente", details: { agent: "claude", session: "s-antiga" } },
  { type: "custom_message", customType: "pink-agente", details: { agent: "codex", session: "t-codex" } },
  { type: "custom_message", customType: "pink-agente", details: { agent: "claude", session: "s-ultima" } },
];
const reopened = { ...ctx, hasUI: false, sessionManager: { getBranch: () => branch } };
await commands.agente.handler("claude", reopened);
await input("continua", reopened);
out.resumed = [runs.at(-1).resumeId, sent.filter((m) => m.customType === "pink-agente").at(-1).details.session ?? null];
await commands.agente.handler("claude", { ...ctx, hasUI: false, sessionManager: { getBranch: () => [] } });
await input("do zero", { ...ctx, hasUI: false });
out.fresh = runs.at(-1).resumeId;
out.lastSession = [mod.lastAgentSession(branch, "codex"), mod.lastAgentSession(branch, "opencode") ?? null, mod.lastAgentSession(undefined, "claude") ?? null];
// ao vivo (card 1dfwh7kgz1a): passos já feitos e o que ainda chega, uma linha cada, sem códigos de controle
const doing = { messages: [{ content: [{ type: "thinking", thinking: "x", ms: 1500 }, { type: "toolCall", id: "c1", name: "bash", arguments: { command: "git status" } }] }], partial: { kind: "thinking", text: "olhando o\x1b[2J repo" } };
out.liveNow = mod.liveLines(doing, 80);
const turn = (agent, session, input, files = []) => ({ type: "custom_message", customType: "pink-agente", details: { agent, session, model: `${agent}-m`, usage: { input, output: 1 }, changes: files } });
const turns = [turn("codex", "a", 100), turn("codex", "a", 250), turn("codex", "b", 10), turn("claude", "c", 5), turn("claude", "c", 7)];
const editing = { model: "claude-m", usage: { input: 3, output: 0 }, messages: [{ content: [{ type: "toolCall", name: "Edit", arguments: { file_path: "novo.txt" } }, { type: "toolCall", name: "read", arguments: { path: "lido.txt" } }] }] };
out.panels = [mod.agentPanel(turns, "codex"), mod.agentPanel(turns, "claude", "", editing, "c")];
out.liveText = mod.liveLines({ messages: [], partial: { kind: "text", text: "um\ndois\ntres\nquatro " + "z".repeat(200) } }, 40);
out.liveMany = mod.liveLines({ messages: [{ content: Array.from({ length: 9 }, (_, i) => ({ type: "toolCall", id: `m${i}`, name: "bash", arguments: { command: `passo ${i}` } })) }] }, 80);
// /esforco atua sobre o agente atual, sem reabrir ou trocar a sessão.
await commands.agente.handler("codex gpt-mini low", reopened);
await input("antes do esforço", reopened);
const beforeEffort = runs.at(-1);
const nativeEffort = { model: "pink-native", thinkingLevel: "minimal" };
Object.assign(reopened, { model: nativeEffort.model, getThinkingLevel: () => nativeEffort.thinkingLevel, setThinkingLevel: (level) => (nativeEffort.thinkingLevel = level) });
answers.push("high");
if (commands.esforco) await commands.esforco.handler("", reopened);
else if (typeof globalThis.__pinkExternalEffort === "function") await globalThis.__pinkExternalEffort("", reopened);
await input("depois do esforço", reopened);
const afterEffort = runs.at(-1);
out.activeEffort = { available: Boolean(commands.esforco || globalThis.__pinkExternalEffort), before: [beforeEffort.agent, beforeEffort.model, beforeEffort.effort, beforeEffort.resumeId], after: [afterEffort.agent, afterEffort.model, afterEffort.effort, afterEffort.resumeId], sameSession: beforeEffort.resume === afterEffort.resume, native: nativeEffort };
await commands.agente.handler("claude opus", reopened);
await input("antes indisponivel", reopened);
const beforeUnavailable = runs.at(-1);
const noticeStart = notifications.length;
if (commands.esforco) await commands.esforco.handler("", reopened);
else if (typeof globalThis.__pinkExternalEffort === "function") await globalThis.__pinkExternalEffort("", reopened);
await input("depois indisponivel", reopened);
const afterUnavailable = runs.at(-1);
out.unavailableEffort = { notices: notifications.slice(noticeStart), before: [beforeUnavailable.agent, beforeUnavailable.model, beforeUnavailable.effort, beforeUnavailable.resumeId], after: [afterUnavailable.agent, afterUnavailable.model, afterUnavailable.effort, afterUnavailable.resumeId], sameSession: beforeUnavailable.resume === afterUnavailable.resume };
// subagentes em segundo plano e o fim da mensagem (owner 2026-12-11)
{
	const delay = (ms) => new Promise((r) => setTimeout(r, ms));
	const side = () => (globalThis.__pinkAgentChildren ?? []).map((i) => [i.agent, i.running === true, i.mark ?? null]);
	const rejections = [];
	process.on("unhandledRejection", (e) => rejections.push(String(e?.message ?? e)));
	const programEvents = [];
	globalThis.__pinkProgramStatus = { handleEvent: (event) => programEvents.push([event.type, event.message?.stopReason ?? null]) };
	await commands.agente.handler("claude sonnet", ctx); // modelo novo = conversa nova, com tela (a anterior veio sem)
	// 1. subagente em segundo plano: depois do fim da mensagem ele segue na lateral, rodando
	await input("bg", ctx);
	await delay(2100);
	out.bgRunning = side();
	// 2. a resposta tardia entrega o fim: o encerrado sai, e a mensagem seguinte não o recebe de novo
	const late = globalThis.__lastResume.late.fresh();
	late.subagents.b1.end = Date.now();
	late.subagents.b1.state = "done";
	// a bolinha da lateral: o 1º sinal da resposta tardia liga e a entrega desliga
	const lateWork = [];
	pi.events = { emit: (name, data) => name === "pink:late_work" && lateWork.push(data.working) };
	globalThis.__lastResume.late.touch();
	globalThis.__lastResume.late.touch();
	globalThis.__lastResume.late.deliver(late);
	out.lateWork = lateWork.slice();
	delete pi.events;
	await input("after", ctx);
	await delay(20);
	out.afterSeen = subsSeen.at(-1);
	// 3. prazo de inatividade (PINK_SUBAGENT_IDLE_MIN): o pendente sem nenhum sinal encerra como falha
	process.env.PINK_SUBAGENT_IDLE_MIN = "0.001";
	await input("bg", ctx);
	await delay(2100);
	out.expiredSide = side();
	delete process.env.PINK_SUBAGENT_IDLE_MIN;
	// 4. o processo do agente saiu: os pendentes encerram na hora
	await input("bg", ctx);
	await delay(20);
	globalThis.__lastResume.late.end();
	await delay(2100);
	out.endedSide = side();
	// 5. erro do agente e exceção no meio da rodada: o motor sempre recebe o fim (agent_settled)
	programEvents.length = 0;
	await input("falha", ctx);
	await delay(20);
	await input("ok2", ctx);
	await delay(20);
	out.errThenOk = programEvents.map((e) => (e[1] ? `${e[0]}:${e[1]}` : e[0]));
	const realSend = pi.sendMessage;
	pi.sendMessage = (m) => {
		if (globalThis.__boomNext && m.customType === "pink-agente") {
			globalThis.__boomNext = false;
			throw new Error("boom de teste");
		}
		return realSend(m);
	};
	programEvents.length = 0;
	globalThis.__boomNext = true;
	try {
		await input("ok3", ctx);
	} catch {
		/* o erro do envio sai como rejeição não tratada, contada abaixo */
	}
	await delay(20);
	out.boomEvents = programEvents.map((e) => (e[1] ? `${e[0]}:${e[1]}` : e[0]));
	out.boomRejected = rejections.length;
	pi.sendMessage = realSend;
	// 6. __pinkAgentSendNow com texto vazio não esvazia a caixa: devolve false
	await input("devagar", ctx);
	await delay(20);
	out.sendNowEmpty = globalThis.__pinkAgentSendNow("   ");
	out.sendNowText = globalThis.__pinkAgentSendNow("depois");
	release();
	await delay(20);
	globalThis.__pinkProgramStatus = undefined;
}console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def ext(package_dir: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    root = tmp_path_factory.mktemp("ext")
    scripts = []
    for name, body in (("claude.mjs", FAKE_CLAUDE), ("codex.mjs", FAKE_CODEX), ("acp.mjs", FAKE_ACP)):
        (root / name).write_text(body, encoding="utf-8")
        scripts.append(str(root / name))
    url = (package_dir / "examples" / "extensions" / "subagent" / "external.ts").as_uri()
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(DRIVER), url, str(root), *scripts], capture_output=True, text=True, encoding="utf-8", timeout=180, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_acp_answers_that_arrive_after_the_turn_are_delivered(ext: dict) -> None:
    late = ext["late"]  # owner 2026-11-28: subagente em segundo plano no /agente opencode "sumia"
    assert late["turn"] == [["text:aguardando o subagente"]]
    assert len(late["delivered"]) == 1  # um bloco só, apesar do silêncio entre o comando e a resposta
    assert late["delivered"][0]["stop"] == "stop" and late["delivered"][0]["parts"][-1] == ["text:BANANA permissao sim"] and len(late["delivered"][0]["parts"]) == 2


def test_installed_agents_are_found_exe_before_the_npm_shim(ext: dict) -> None:
    assert ext["found"] == [
        ["claude", "claude", "claude.exe", "-p --output-format stream-json --verbose"],
        ["codex", "codex", "codex.exe", "app-server --listen stdio://"],
        ["opencode", "acp", "opencode.cmd", "acp"],
        ["cline", "acp", "cline.cmd", "--acp"],
    ]
    assert ext["missing"] == []


def test_the_task_never_goes_on_the_command_line_and_npm_shims_run_through_the_shell(ext: dict) -> None:
    spawned = ext["spawned"]
    assert all("faça algo" not in " ".join(s["args"]) and "arrumar" not in " ".join(s["args"]) for s in spawned)
    assert spawned[0]["shell"] is False and spawned[2] == {"cmd": '"C:\\npm\\codex.cmd"', "args": ["app-server", "--listen", "stdio://"], "shell": True, "cwd": spawned[2]["cwd"]}


def test_claude_stream_json_becomes_subagent_messages(ext: dict) -> None:
    c = ext["claude"]
    assert c["stop"] == "stop" and c["model"] == "claude-fake" and c["exit"] == 0 and c["error"] is None
    assert c["parts"][0] == ["text:Vou ler.", "Read:a.ts"]
    assert c["parts"][1] == ["text:eco: -faça algo args=-p --output-format stream-json --verbose --include-partial-messages --thinking-display summarized"]  # a tarefa entrou pela entrada padrão
    codex = [s["args"] for s in ext["spawned"] if "codex" in s["cmd"]]  # flags do claude não vão no codex
    assert codex and not any(f in args for args in codex for f in ("--include-partial-messages", "--thinking-display"))
    assert c["usage"] == {"input": 12, "output": 4, "cacheRead": 100, "cacheWrite": 0, "cost": 0, "contextTokens": 0, "turns": 2}
    assert c["emits"] == 2
    assert ext["claudeLogin"]["stop"] == "error" and "faça login" in ext["claudeLogin"]["error"]


def test_codex_runs_a_turn_and_its_approvals_become_questions(ext: dict) -> None:
    c = ext["codexYes"]
    assert c["stop"] == "stop" and c["model"] == "gpt-fake" and c["exit"] == 0
    assert c["parts"] == [["bash:rm -rf build"], ["edit:src/a.ts", "write:src/novo.ts"], ["text:decisão accept para: arrumar build"]]
    assert c["usage"] == {"input": 20, "output": 10, "cacheRead": 100, "cacheWrite": 0, "cost": 0, "contextTokens": 130, "turns": 1}
    assert ext["codexNo"] == "decisão decline para: arrumar build"
    assert ext["codexHeadless"] == "decisão decline para: arrumar build"  # sem tela para perguntar: recusa
    assert ext["codexLogin"]["stop"] == "error" and ext["codexLogin"]["error"].startswith("401 Unauthorized") and "faça login" in ext["codexLogin"]["error"]


def test_acp_setup_steps_time_out_and_notice_the_agent_died(ext: dict) -> None:
    # owner 2026-11-24: opencode "Trabalhando" sem parar no outro PC; a partida travada agora vira erro (e o Esc solta)
    late, died, ok = ext["acpStep"]
    assert late.startswith("o opencode não respondeu session/new em 0 s") and "MCP" in late
    assert died == "o opencode saiu (código 3) durante initialize"
    assert ok == "ok"


@pytest.mark.skipif(sys.platform != "win32", reason="a árvore de processos só é morta com taskkill no Windows")
def test_esc_kills_the_whole_agent_tree_on_windows(ext: dict) -> None:
    # owner 2026-11-26: Esc várias vezes e o opencode (preso num subagente) não parava; fechar normal não força
    assert ext["forceKill"] == [["taskkill", "/PID", "4321", "/T", "/F"]]


def test_acp_agents_run_a_prompt_and_permissions_become_questions(ext: dict) -> None:
    a = ext["acpYes"]
    assert a["stop"] == "stop" and a["exit"] == 0
    assert a["parts"] == [["text:Vou editar. "], ["edit:src/b.ts"], ["text:Escolha: sim"]]
    assert a["usage"]["input"] == 50 and a["usage"]["output"] == 7 and a["usage"]["cacheRead"] == 5
    assert ext["acpNo"] == "Escolha: nao"
    assert a["model"] == "a/1"  # o modelo que o agente usa (currentValue), não o nome dele
    live = ext["acpLive"]
    assert live["parts"] == [["thinking:pensando"], ["bash:echo ola"], ["read:C:\\p\\a.txt"]] and live["text"] == "pronto"


def test_questions_name_the_agent_and_the_action(ext: dict) -> None:
    titles = [q["title"] for q in ext["asked"]]
    # owner 2026-11-29: o codex falhou depois das permissões; com reserva esgotada, a sugestão de modelo é perguntada (1 vez)
    assert titles == ["O Codex quer rodar um comando", "O Codex quer rodar um comando", "Os modelos de codex falharam", "O opencode pede permissão", "O opencode pede permissão"]
    assert ext["asked"][0]["body"] == "rm -rf build\nem C:\\proj\nlimpar" and ext["asked"][3]["body"] == "Editar src/b.ts\nSim vale só para esta vez."
    assert "Tentados:" in ext["asked"][2]["body"]


def test_permission_says_what_the_agent_wants_to_do(package_dir: Path) -> None:
    # owner 2026-11-25: o opencode pedia permissão só com "bash", e a pessoa permitia no escuro
    url = (package_dir / "examples" / "extensions" / "subagent" / "external.ts").as_uri()
    code = "const m = await import(process.argv[1]); console.log(JSON.stringify([m.permissionText({ title: 'bash', kind: 'execute', rawInput: { command: 'npm i left-pad', description: 'Instala a dependência' } }), m.permissionText({ title: 'edit', kind: 'edit', locations: [{ path: 'C:/p/a.ts' }] }), m.permissionText(undefined)]));"
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    bash, edit, empty = json.loads(done.stdout.strip().splitlines()[-1])
    assert bash == "Rodar um comando: bash\nComando: npm i left-pad\nMotivo: Instala a dependência\nSim vale só para esta vez."
    assert edit == "Editar arquivo: edit\nArquivo: C:/p/a.ts\nSim vale só para esta vez."
    assert empty == "Executar uma ação.\nO agente não disse mais nada sobre esta ação.\nSim vale só para esta vez."


def test_agent_name_with_space_becomes_a_claude_subagent_and_accent_is_skipped(package_dir: Path, tmp_path: Path) -> None:
    (tmp_path / "agents").mkdir()
    for file, name in (("a.md", "Red XIII"), ("b.md", "Red-XIII"), ("c.md", "Revisão")):
        (tmp_path / "agents" / file).write_text(f"---\nname: {name}\ndescription: d\n---\ncorpo\n", encoding="utf-8")
    url = (package_dir / "examples" / "extensions" / "subagent" / "external.ts").as_uri()
    code = "const m = await import(process.argv[1]); const r = m.definicoesClaude(); console.log(JSON.stringify([[...r.defs].map(([k, v]) => [k, v.prompt]), r.pulados]));"
    env = {**os.environ, "PINK_CODING_AGENT_DIR": str(tmp_path)}
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", env=env, timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    defs, skipped = json.loads(done.stdout.strip().splitlines()[-1])
    assert [k for k, _ in defs] == ["Red-XIII"]
    assert 'agente="Red XIII"' in defs[0][1]
    assert len(skipped) == 2 and skipped[0].startswith("Red-XIII (") and skipped[1].startswith("Revisão:")


def test_opencode_subagents_are_read_from_its_child_sessions(package_dir: Path, tmp_path: Path) -> None:
    # owner 2026-11-25: "ta usando subagente, mas eu não vejo"; o ACP não conta, o banco do opencode sim
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    code = r"""
const m = await import(process.argv[1]);
const { DatabaseSync } = await import("node:sqlite");
const file = process.argv[2];
const db = new DatabaseSync(file);
db.exec("create table session (id text, parent_id text, title text, agent text, time_created int, time_updated int); create table message (id text, session_id text, time_created int, data text)");
const now = 1000000000;
const ses = db.prepare("insert into session values (?, ?, ?, ?, ?, ?)");
const msg = db.prepare("insert into message values (?, ?, ?, ?)");
ses.run("a", "root", "Revisar o login (@argus subagent)", "argus", now - 12000, now - 1000);
msg.run("m1", "a", now - 2000, JSON.stringify({ role: "assistant", time: { created: now - 2000 }, finish: "tool-calls" }));
ses.run("b", "root", "Auditar senha (@vincent subagent)", "vincent", now - 40000, now - 5000);
msg.run("m2", "b", now - 6000, JSON.stringify({ role: "assistant", time: { created: now - 6000, completed: now - 5000 }, finish: "stop" }));
ses.run("c", "root", "Velho (@tifa subagent)", "tifa", now - 90000, now - 60000);
msg.run("m3", "c", now - 61000, JSON.stringify({ role: "assistant", time: { completed: now - 60000 }, finish: "stop" }));
ses.run("d", "a", "neto", "general", now - 3000, now - 500);
ses.run("e", "outra", "de outra conversa", "x", now - 3000, now - 500);
// opencode 2.x: o estado vem da própria sessão (ocupada, ociosa com o resultado, suspensa)
db.exec("create table session_v2 (id text, parent_id text, title text, agent text, time_created int, time_updated int, time_busy int, time_idle int, idle_outcome text, time_suspended int)");
const v2 = db.prepare("insert into session_v2 values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
v2.run("f", "root", "Fatia1 web Axum", "cloud", now - 20000, now - 100, now - 20000, null, null, null);
v2.run("g", "root", "VERITAS RRE", "malus", now - 30000, now - 3000, now - 30000, now - 3000, "failed", null);
v2.run("h", "root", "Executar Gherkin", "tifa", now - 500000, now - 400000, now - 500000, null, null, now - 500000);
v2.run("j", "root", "Reparar build", "yuffie", now - 8000, now - 2000, now - 8000, null, null, now - 8000);
v2.run("i", "root", "Antigo", "argus", now - 99000, now - 60000, now - 99000, now - 60000, "succeeded", null);
db.close();
console.log(JSON.stringify({ items: await m.readChildren(file, "root", now), none: await m.readChildren(file, "", now), missing: await m.readChildren(file + ".nao", "root", now), path: m.opencodeDb({ XDG_DATA_HOME: "/x" }, "/h").replace(/\\/g, "/"), home: m.opencodeDb({}, "/h").replace(/\\/g, "/") }));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url, str(tmp_path / "oc.db")], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    rows = [(i["agent"], i["task"], i.get("mark"), i.get("clock"), i["running"]) for i in out["items"]]
    # rodando (a), pronto há 5 s (b), o neto do a (d); o terminado há 1 min (c) e o de outra conversa (e) ficam fora
    assert rows == [("tifa", "Executar Gherkin", "‖", "pausado", True), ("malus", "VERITAS RRE", "✗", "27s", False), ("cloud", "Fatia1 web Axum", None, None, True), ("yuffie", "Reparar build", None, None, True),
                    ("vincent", "Auditar senha", "✓", "35s", False), ("argus", "Revisar o login", None, None, True), ("general", "neto", None, None, True)]
    assert out["none"] == [] and out["missing"] == []
    assert out["path"] == "/x/opencode/opencode.db" and out["home"] == "/h/.local/share/opencode/opencode.db"


def test_subagent_launches_show_as_a_block_with_name_and_task(package_dir: Path) -> None:
    # owner 2026-11-28: "esse formato que você mostra antes de executar é bom"
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    code = r"""
const m = await import(process.argv[1]);
const call = (id) => ({ type: "toolCall", id, name: "tool", arguments: {} });
const result = { messages: [{ content: [call("a"), call("b")] }], subagents: { a: { agent: "cloud", task: "Reparar build" }, b: { agent: "tifa", task: "Escrever testes" } } };
console.log(JSON.stringify({ live: m.liveLines(result, 80), text: m.render(result), steps: m.compact(m.steps(result)) }));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert [line.strip() for line in out["live"][-3:]] == ["● 2 subagentes lançados", "├ cloud (Reparar build)", "└ tifa (Escrever testes)"] or "subagent" in out["live"][-3]
    assert "cloud: Reparar build" in out["text"] and out["steps"] == [{"kind": "agents", "list": [{"agent": "cloud", "task": "Reparar build"}, {"agent": "tifa", "task": "Escrever testes"}]}]


def test_logged_in_models_show_the_same_launch_block(package_dir: Path) -> None:
    url = (package_dir / "extensions" / "pink-ui.ts").as_uri()
    code = r"""
const ui = await import(process.argv[1]);
const theme = { fg: (_c, s) => s, bold: (s) => s };
const args = { background: true, tasks: [{ agent: "argus", task: "Revisar o diff" }, { agent: "tifa", task: "Testar" }] };
const call = ui.compactToolRenderer("subagent", () => undefined).renderCall(args, theme, { expanded: false, isPartial: false, outputPad: 1, toolCallId: "s1" });
console.log(JSON.stringify({ lines: call.render(120), none: ui.subagentLaunch({ action: "list" }, theme, 1, 80) }));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert "2" in out["lines"][0] and "argus (Revisar o diff)" in out["lines"][1] and "tifa (Testar)" in out["lines"][2] and out["none"] == []


def test_opencode_is_found_by_name_and_model_switch_hands_off(package_dir: Path) -> None:
    # owner 2026-11-25: `external` é o transporte ("acp"), por isso os subagentes do opencode sumiam; trocar o modelo
    # no meio passa o pedido ao novo modelo
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    code = r"""
const m = await import(process.argv[1]);
console.log(JSON.stringify({
  oc: m.isOpencode({ name: "opencode", bin: "opencode", external: "acp" }),
  bin: m.isOpencode({ name: "oc", bin: "C:/x/opencode.exe" }),
  codex: m.isOpencode({ name: "codex", bin: "codex", external: "acp" }),
  none: m.isOpencode(undefined),
  text: m.handoffText("opencode", ["corrige o login", " ", "e roda os testes"]),
}));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert (out["oc"], out["bin"], out["codex"], out["none"]) == (True, True, False, False)
    assert out["text"].startswith("O opencode foi interrompido na troca de modelo.")
    assert out["text"].endswith("\n\ncorrige o login\n\ne roda os testes")


def test_the_agent_gets_what_happened_since_its_last_answer(package_dir: Path) -> None:
    # owner 2026-11-26: trocar entre o modelo logado e o /agente continua de onde o outro parou, nos dois sentidos
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    code = r"""
const m = await import(process.argv[1]);
const user = (text) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
const model = (text) => ({ type: "message", message: { role: "assistant", model: "gpt-5", content: [{ type: "thinking", thinking: "x" }, { type: "text", text }] } });
const ask = (agent, text) => ({ type: "custom_message", customType: "pink-agente-pedido", details: { agent, text } });
const answer = (agent, content) => ({ type: "custom_message", customType: "pink-agente", content, details: { agent } });
const branch = [user("primeiro"), ask("codex", "faz A"), answer("codex", "fiz A"), user("agora B"), model("fiz B no login")];
console.log(JSON.stringify({
  codex: m.contextFor(branch, "codex"),
  opencode: m.contextFor(branch, "opencode"),
  none: m.contextFor([ask("codex", "x"), answer("codex", "y")], "codex"),
  cut: m.contextFor([user("a".repeat(500))], "codex", 100).length < 400,
}));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    # o codex já viu até a resposta dele: recebe só o que veio depois, com o modelo do Pink identificado
    assert "Pessoa: agora B" in out["codex"] and "Modelo do Pink (gpt-5): fiz B no login" in out["codex"] and "faz A" not in out["codex"]
    assert out["codex"].endswith("Pedido atual:")
    # o opencode nunca falou nesta sessão: recebe a conversa toda, inclusive o que o codex fez
    assert "Pessoa: primeiro" in out["opencode"] and "Pessoa → codex: faz A" in out["opencode"] and "codex: fiz A" in out["opencode"]
    assert out["none"] == "" and out["cut"] is True


def test_ctrl_enter_works_in_the_windows_terminal(package_dir: Path) -> None:
    # owner 2026-11-26: "o ctrl+enter não funciona": sem o protocolo do kitty o Windows Terminal manda \r ou \n; o Pink
    # pergunta ao Windows se o ctrl está apertado, como já fazia com o shift
    chunk = (package_dir / "dist" / "bundle" / "chunks" / "chunk-T726RZZU.js").read_text(encoding="utf-8")
    assert 'process.platform==="win32"&&(sequence==="\\r"||sequence==="\\n")&&isNativeModifierPressed("control")){this.inputHandler("\\x1b[13;5u");return}' in chunk


def test_a_session_only_with_the_agent_is_saved_and_listed(package_dir: Path) -> None:
    # owner 2026-11-26: "a sessão fechou e não ficou salvo como sessão": o Pink só gravava o arquivo com mensagem user ou
    # assistant, e as do /agente são custom_message
    chunk = (package_dir / "dist" / "bundle" / "chunks" / "chunk-MM3LKT73.js").read_text(encoding="utf-8")
    start = chunk.index("_hasConversation(){")
    method = chunk[start:chunk.index("_persist(entry){", start)]
    code = "const has = function " + method[len("_hasConversation"):] + r"""
const msg = (role) => ({ type: "message", message: { role } });
const custom = (customType) => ({ type: "custom_message", customType });
console.log(JSON.stringify([
  has.call({ fileEntries: [custom("pink-agente-pedido")] }),
  has.call({ fileEntries: [custom("pink-agente")] }),
  has.call({ fileEntries: [custom("outra-extensao"), { type: "model_change" }] }),
  has.call({ fileEntries: [msg("user")] }),
]));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code)], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    assert json.loads(done.stdout.strip()) == [True, True, False, True]
    # o começo e o fim do turno do /agente chegam a quem reage ao modelo do Pink (mux, /undo, título, notificação, hook Stop)
    ext = package_dir / "extensions"
    agente = (ext / "pink-agente.ts").read_text(encoding="utf-8")
    assert 'pink.events?.emit?.("pink:agent_start", { ctx });' in agente and 'pink.events?.emit?.("pink:agent_settled", { ctx, aborted: cancelled, text:' in agente  # 1.0.98: Esc vira "cancelled" (o vigia com resumeAfter não conta)
    for name, channels in (("pink-ui.ts", ("pink:agent_start", "pink:agent_settled")), ("pink-notify.ts", ("pink:agent_start", "pink:agent_settled")), ("pink-hooks.ts", ("pink:agent_settled",))):
        source = (ext / name).read_text(encoding="utf-8")
        assert all(f'pink.events?.on?.("{channel}"' in source for channel in channels), name
    # a lista de sessões conta as mensagens do agente e usa o pedido como título, em vez de "(no messages)"
    assert '!firstMessage&&entry.customType==="pink-agente-pedido"&&(firstMessage=pinkText));continue}if(entry.type!=="message")continue;' in chunk


def test_background_subagents_are_marked_and_the_late_notice_closes_the_shared_line(package_dir: Path) -> None:
    # owner 2026-12-11: o subagente em segundo plano (run_in_background) segue na lateral depois do fim do turno; o aviso
    # de fim chega sozinho pela resposta tardia, que compartilha o mesmo objeto de subagentes e fecha a linha certa
    ext_url = (package_dir / "examples" / "extensions" / "subagent" / "external.ts").as_uri()
    code = r"""
const x = await import(process.argv[1]);
const fresh = () => ({ messages: [], usage: { input: 0, output: 0, cacheRead: 0, turns: 0 } });
const states = (r) => Object.values(r.subagents ?? {}).map((s) => [s.task, s.state, s.background === true]);
const emit = () => {};
const turn = fresh();
for (const [id, bg] of [["b1", true], ["b2", true], ["b3", true], ["n1", false]]) x.applyClaudeEvent({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Agent", input: { description: id, run_in_background: bg } }] } }, turn, emit);
for (const id of ["b1", "b2", "b3"]) x.applyClaudeEvent({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: "Async agent launched successfully. agentId: a" + id }] }] } }, turn, emit);
const out = { turnOpen: states(turn) };
// resposta tardia com o mesmo objeto de subagentes (como o pink-agente faz ao criar a resposta sem turno aberto)
const late = fresh();
late.subagents = turn.subagents;
x.applyClaudeEvent({ type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed" }, late, emit);
out.lateDone = states(turn);
x.applyClaudeEvent({ type: "system", subtype: "task_notification", tool_use_id: "b2", status: "failed" }, late, emit);
out.lateFailed = states(turn).map((s) => s[1]);
console.log(JSON.stringify(out));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), ext_url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    # três em segundo plano seguem rodando (o comum, n1, não é de segundo plano)
    assert out["turnOpen"] == [["b1", "running", True], ["b2", "running", True], ["b3", "running", True], ["n1", "running", False]]
    assert out["lateDone"][0] == ["b1", "done", True] and out["lateDone"][1][1] == "running"
    assert out["lateFailed"] == ["done", "failed", "running", "running"]


def test_every_agent_reports_its_subagents_while_they_run(package_dir: Path) -> None:
    # owner 2026-11-25: "tem que funcionar pra todos os subagents" (Claude, Codex e os ACP)
    ext_url = (package_dir / "examples" / "extensions" / "subagent" / "external.ts").as_uri()
    agente_url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    code = r"""
const x = await import(process.argv[1]);
const a = await import(process.argv[2]);
const fresh = () => ({ messages: [], usage: { input: 0, output: 0, cacheRead: 0, turns: 0 } });
const states = (r) => Object.values(r.subagents ?? {}).map((s) => [s.agent, s.task, s.state]);
const out = {};
let emits = 0;
const emit = () => emits++;
// Claude: tool_use Task abre; tool_result daquele id fecha (is_error = falhou)
const c = fresh();
x.applyClaudeEvent({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Task", input: { subagent_type: "code-reviewer", description: "Revisar o login", prompt: "..." } }, { type: "tool_use", id: "t2", name: "Agent", input: { description: "Auditar" } }, { type: "tool_use", id: "t3", name: "Bash", input: { command: "ls" } }] } }, c, emit);
out.claudeOpen = states(c);
x.applyClaudeEvent({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1" }, { type: "tool_result", tool_use_id: "t2", is_error: true }] } }, c, emit);
out.claudeDone = states(c);
// Claude em segundo plano: "Async agent launched" não fecha; o task_notification fecha
const b = fresh();
x.applyClaudeEvent({ type: "assistant", message: { content: [{ type: "tool_use", id: "b1", name: "Agent", input: { description: "Varrer" } }] } }, b, emit);
x.applyClaudeEvent({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "b1", content: [{ type: "text", text: "Async agent launched successfully. agentId: a1" }] }] } }, b, emit);
out.bgOpen = states(b);
x.applyClaudeEvent({ type: "system", subtype: "task_notification", task_id: "a1", tool_use_id: "b1", status: "completed" }, b, emit);
out.bgDone = states(b);
// Codex subAgentActivity (esquema do app-server 0.172)
const v = fresh();
x.applyCodexItem({ type: "subAgentActivity", id: "i0", kind: "started", agentThreadId: "th9", agentPath: "/root/revisor" }, v, emit);
x.applyCodexItem({ type: "subAgentActivity", id: "i0b", kind: "interrupted", agentThreadId: "th9", agentPath: "/root/revisor" }, v, emit);
out.activity = states(v);
// ao vivo: o pensamento e o texto que ainda chegam aparecem, e a ferramenta toma o lugar deles
const liveR = fresh(), liveSt = { text: "" };
const upd = (u) => x.applyAcpUpdate(u, liveR, liveSt, emit);
upd({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "olhando o\x1b[2J repo" } });
out.partialThinking = liveR.partial?.kind;
upd({ sessionUpdate: "tool_call", toolCallId: "c1", kind: "execute", title: "shell", rawInput: { command: "git status" } });
out.partialTool = liveR.partial ?? null;
upd({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "um\ndois\ntres\nquatro " + "z".repeat(200) } });
out.partialText = liveR.partial?.kind;
// ao vivo nos três: o Claude manda pedaços (stream_event) e o Codex mostra o comando ao começar, sem repetir no fim
const cl = fresh();
const delta = (type, value) => x.applyClaudeEvent({ type: "stream_event", event: { type: "content_block_delta", delta: { type, [type.split("_")[0]]: value } } }, cl, emit);
delta("thinking_delta", "pen"); delta("thinking_delta", "sando");
out.claudePartial = [cl.partial.kind, cl.partial.text];
x.applyClaudeEvent({ type: "stream_event", parent_tool_use_id: "sub", event: { type: "content_block_delta", delta: { type: "text_delta", text: "do subagente" } } }, cl, emit);
delta("text_delta", "resposta");
out.claudeText = [cl.partial.kind, cl.partial.text];
x.applyClaudeEvent({ type: "assistant", message: { content: [{ type: "thinking", thinking: "pensei" }, { type: "text", text: "resposta" }] } }, cl, emit);
out.claudeAfter = [cl.partial ?? null, cl.messages.at(-1).content.map((part) => part.type)];
const cx = fresh();
x.applyCodexItem({ type: "commandExecution", id: "cmd1", command: "git status" }, cx, emit);
x.applyCodexItem({ type: "commandExecution", id: "cmd1", command: "git status" }, cx, emit);
x.applyCodexItem({ type: "reasoning", id: "r1", summary: ["olhei o repo"], content: [] }, cx, emit);
out.codexLive = cx.messages.flatMap((message) => message.content.map((part) => part.type));
// Codex: spawnAgent ao nascer; agentsStates diz quem terminou
const k = fresh();
x.applyCodexItem({ type: "collabAgentToolCall", id: "i1", tool: "spawnAgent", receiverThreadIds: ["th1", "th2"], prompt: "Escrever os testes", status: "inProgress" }, k, emit);
out.codexOpen = states(k);
x.applyCodexItem({ type: "collabAgentToolCall", id: "i2", tool: "wait", receiverThreadIds: ["th1"], agentsStates: { th1: { status: "completed" }, th2: { status: "errored" } } }, k, emit);
out.codexDone = states(k);
// ACP: título "task" sem entrada; a descrição chega na atualização, e o status fecha
const p = fresh(), st = { text: "" };
x.applyAcpUpdate({ sessionUpdate: "tool_call", toolCallId: "u1", title: "task", kind: "other" }, p, st, emit);
x.applyAcpUpdate({ sessionUpdate: "tool_call_update", toolCallId: "u1", rawInput: { subagent_type: "tifa", description: "Rodar o Gherkin" } }, p, st, emit);
x.applyAcpUpdate({ sessionUpdate: "tool_call", toolCallId: "u2", title: "Ler arquivo", kind: "read", rawInput: { path: "a.ts" } }, p, st, emit);
out.acpOpen = states(p);
x.applyAcpUpdate({ sessionUpdate: "tool_call_update", toolCallId: "u1", status: "completed" }, p, st, emit);
out.acpDone = states(p);
// o que o /agente desenha: aberto sem relógio; fechado com o tempo; some 15 s depois do fim
const r = { subagents: { s1: { agent: "argus", task: "rev", started: 1000, state: "running" }, s2: { agent: "tifa", task: "t", started: 1000, end: 6000, state: "done" }, s3: { agent: "old", task: "o", started: 0, end: 1000, state: "failed" } } };
out.live = a.liveAgents(r, 17000).map((i) => [i.agent, i.mark ?? null, i.clock ?? null, i.running]);
console.log(JSON.stringify(out));
"""
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(code), ext_url, agente_url], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    # rótulo padrão do subagente sem subagent_type é "subagente" (não "general-purpose"; decisão 2026-12-11)
    assert out["claudeOpen"] == [["code-reviewer", "Revisar o login", "running"], ["subagente", "Auditar", "running"]]
    assert out["claudeDone"] == [["code-reviewer", "Revisar o login", "done"], ["subagente", "Auditar", "failed"]]
    assert out["bgOpen"] == [["subagente", "Varrer", "running"]] and out["bgDone"] == [["subagente", "Varrer", "done"]]
    assert out["activity"] == [["revisor", "", "failed"]]
    assert [out["partialThinking"], out["partialTool"], out["partialText"]] == ["thinking", None, "text"]
    assert out["claudePartial"] == ["thinking", "pensando"] and out["claudeText"] == ["text", "resposta"]
    assert out["claudeAfter"] == [None, ["thinking", "text"]]
    assert out["codexLive"] == ["toolCall", "thinking"]
    assert out["codexOpen"] == [["codex", "Escrever os testes", "running"], ["codex", "Escrever os testes", "running"]]
    assert out["codexDone"] == [["codex", "Escrever os testes", "done"], ["codex", "Escrever os testes", "failed"]]
    assert out["acpOpen"] == [["tifa", "Rodar o Gherkin", "running"]] and out["acpDone"] == [["tifa", "Rodar o Gherkin", "done"]]
    assert out["live"] == [["argus", None, None, True], ["tifa", "✓", "5s", False]]


def test_a_dying_agent_gives_a_clear_error_and_cancel_kills_it(ext: dict) -> None:
    assert ext["dies"]["stop"] == "error" and "o codex saiu (código 3)" in ext["dies"]["error"]
    assert ext["aborted"] == "Subagent was aborted"


def test_the_conversation_continues_between_calls(ext: dict) -> None:
    assert ext["claudeResume"]["id"] == "claude-sess" and ext["claudeResume"]["last"].endswith("args=-p --include-partial-messages --thinking-display summarized --resume claude-sess")
    assert ext["codexResume"] == {"id": "th1", "model": "gpt-retomado"}
    assert ext["acpResume"]["id"] == "s-antiga" and all("HISTORICO" not in str(p) for p in ext["acpResume"]["parts"])  # o histórico repetido não aparece


def test_agente_keeps_the_acp_process_open_between_messages(ext: dict) -> None:
    k = ext["kept"]
    assert k["spawns"] == 1 and k["id"] == "s-ok"  # 2 mensagens, 1 processo, a mesma sessão
    assert k["last"] == "Escolha: sim" and k["stop"] == "stop" and k["model"] == "a/1"
    assert k["cancelled"] == "Subagent was aborted" and k["closed"] and k["killed"]  # cancelar fecha o processo
    assert k["reopened"] == [2, "s-ok"]  # a próxima reabre e retoma a sessão pelo id


@pytest.fixture(scope="module")
def session(package_dir: Path, cli: Path) -> dict:
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    installed = cli.parents[2]  # <prefixo>/node_modules/@thothdev/pink: os componentes de tela vêm do pacote instalado
    tui = next(p for p in (installed / "node_modules" / "@earendil-works" / "pi-tui" / "dist" / "index.js", installed.parents[1] / "@earendil-works" / "pi-tui" / "dist" / "index.js") if p.is_file())
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(SESSION_DRIVER), url, tui.as_uri(), (installed / "dist" / "index.js").as_uri()], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_agente_sends_what_the_person_types_to_the_agent_and_keeps_the_conversation(session: dict) -> None:
    assert session["before"] == "continue" and session["unknown"] == "warning"
    assert session["slash"] == "continue"  # comandos do Pink seguem funcionando
    assert session["first"] == session["second"] == "handled"
    assert session["runs"][:2] == [["claude", "primeira", "C:\\proj", True], ["claude", "segunda", "C:\\proj", True]]
    assert session["sent"][:2] == [["pink-agente-pedido", "› claude: primeira"], ["pink-agente", "→ Rodou: ls -la\n\nresposta a primeira"]]
    assert session["status"][:2] == ["claude: buscando modelos…", "agente: claude"] and session["status"][2].startswith("claude trabalhando")


def test_agente_refuses_a_second_message_while_busy_picks_from_a_menu_and_turns_off(session: dict) -> None:
    assert session["busy"] == ["handled", 0, "handled"]  # ocupado: entra na fila, sem aviso nenhum
    # a fila aparece em cinza acima da caixa, como no Claude Code (owner 2026-11-24), e some quando é enviada
    # owner 2026-11-25: a fila fica em cima do "Trabalhando", e uma linha vazia separa da caixa
    # o rastro de etapas (animado) entra entre a fila e o "Trabalhando", como no modelo logado (owner 2026-11-28)
    rows = session["queueShown"].split("|")
    assert rows[:2] == ["> outra", "> e mais"]
    # owner 2026-11-29, como o Claude Code: embaixo da fila, como mandar já
    assert rows[2].strip() == "└ Na fila · sai quando o agente terminar", rows
    # owner 2026-11-29: a etapa atual é a única linha animada e leva o tempo e os tokens; o "Trabalhando" saiu
    assert "Interpretando solicitação" in ESC_COLOR.sub("", rows[3]) and "tokens)" in ESC_COLOR.sub("", rows[3])
    assert rows[4] == ""  # linha vazia antes da caixa
    assert session["sendNowIdle"] is True and session["queueEnd"] is False  # a caixa sabe quando o agente trabalha (dicas esc/ctrl+enter)
    assert session["queued"] == ["devagar", "outra\n\ne mais"]  # a fila sai quando ele termina, numa mensagem só
    assert session["picked"] == ["codex", "gpt-mini", "high"]
    assert session["after"] == "continue"
    assert session["headless"] == 2


def test_agente_ctrl_enter_sends_now_and_esc_still_interrupts(session: dict) -> None:
    # ctrl+enter com o agente trabalhando envia na hora (claude aberto: stdin no meio do turno; outros, como aqui:
    # interrompe e manda em seguida, junto da fila). Enter só enfileira, Esc interrompe; livre, o ctrl+enter cai no Enter
    assert session["abortAfterEnter"] is False
    assert session["sendNow"] is True and session["abortAfterSendNow"] is True
    assert session["interruptBusy"] is True and session["abortAfterEsc"] is True
    assert session["afterSendNow"] == ["devagar", "fila antes\n\nagora"]
    assert session["sendNowFree"] is False


def test_agente_esc_interrupts_the_agent_only_while_it_works(session: dict) -> None:
    # owner 2026-11-26: o Esc não parava o /agente e o duplo Esc do Pi voltava a sessão para antes do pedido
    assert session["interruptBusy"] is True and session["interruptIdle"] is False


def test_agente_resumes_the_agents_conversation_when_the_pink_session_is_reopened(session: dict) -> None:
    # owner 2026-11-24: fechar e abrir o Pink na mesma sessão e escolher o mesmo agente continua a conversa dele
    assert session["resumed"] == ["s-ultima", "s-ultima"]  # a última do claude, e a resposta grava o id de novo
    assert session["fresh"] is None  # sessão do Pink sem resposta do agente: começa do zero
    assert session["lastSession"] == ["t-codex", None, None]


def test_agente_shows_working_while_the_agent_answers_and_the_menu_goes_back_to_pink(session: dict) -> None:
    key, line, placement = session["working"]
    # o rastro de etapas vem antes do "Trabalhando" (ícone animado: confere o rótulo, o tempo e os tokens)
    assert key == "pink-agente-trabalhando" and placement == "aboveEditor" and line.endswith("|")  # o mesmo do Pink, com uma linha vazia antes da caixa
    rows = line.split("|")
    assert re.search(r"Interpretando solicitação\.\.\. \(0s · ↓ 0 tokens\)", ESC_COLOR.sub("", rows[0])) is not None
    assert "Trabalhando" not in line  # uma linha animada só (owner 2026-11-29)
    assert session["workingEnd"] == ["pink-agente-trabalhando", None, None]  # some quando a resposta chega
    assert session["back"] == ["continue", "Voltar ao Pink (desliga o claude)"]  # 1º item do menu com agente ligado
    assert session["menus"][1][1][0] == "Voltar ao Pink (desliga o claude)"


def test_agente_messages_are_drawn_like_the_conversation_not_with_the_raw_type(session: dict) -> None:
    assert session["renderers"] == ["pink-agente", "pink-agente-pedido", "pink-agente-trabalho"]
    ask = [row for row in session["drawAsk"].split("\n") if row.strip()]
    assert ask == ["▌", "▌ oi", "▌"]  # como a mensagem nativa, sem "Você →"
    assert session["drawAsk"] == "▌\n▌ oi\n▌" and session["drawAnswer"].startswith(" + 1 comando")  # a mesma altura da mensagem nativa: a barra também na folga de cima e de baixo
    rows = [row.strip() for row in session["drawAnswer"].split("\n") if row.strip()]
    # como o OpenCode (owner 2026-11-25): o trabalho antes da resposta vira uma linha que abre com clique
    assert rows == ["+ 1 comando, 1 pensamento", "● olá", "opencode · big-pickle · 7s · ↓ 49 tokens"]
    handled, opened = session["clickGroup"]
    assert handled["handled"] is True
    assert [r.strip() for r in opened.split("\n") if r.strip()] == ["− 1 comando, 1 pensamento", "+ Pensou · 0.4s", "→ Rodou: echo ola", "● olá", "opencode · big-pickle · 7s · ↓ 49 tokens"]
    thought = [r.strip() for r in session["clickThought"].split("\n") if r.strip()]
    assert thought[1:3] == ["− Pensou · 0.4s", "vou listar"]  # o clique no "+ Pensou" mostra o raciocínio
    assert "vou listar" in session["ctrlT"] and "− 1 comando" in session["ctrlT"]  # ctrl+t abre o de todas
    assert session["tools"] == ["Leu src/a.ts", "Procurou *.ts", "Algo", "tela · list_windows", "tela · click 120, 340", "tela · type_text \"RTX 5070 Ti\""]
    assert session["compact"] == ["tela · 4 ações: list_windows, get_window_state ×2, click", "ok", "Leu a.ts ×2", "tela · hotkey ctrl+t"]  # como o Claude Code: seguidas viram resumo  # nomes do Claude viram os do Pink, caminho relativo
    assert session["pick"] == ["gpt-5.4-mini", "gpt-5.5", None, "Padrão do codex"]  # busca, setas, Esc, apagar a busca volta à lista
    assert "Modelo do codex" in session["pickDrawn"] and "> mini" in session["pickDrawn"] and "→ gpt-5.4-mini" in session["pickDrawn"]


def test_agente_effort_menu_direct_choice_and_completions(session: dict) -> None:
    assert session["menus"][3] == ["Esforço do codex", ["Padrão do codex (low)", "low", "high"]]  # depois do modelo, se ele informa níveis
    assert session["completeEffort"] == [[["codex gpt-mini low", "padrão"], ["codex gpt-mini high", None]], None]  # gpt-5 não informa níveis
    assert session["directEffort"] == "agente: codex · gpt-mini · high"
    assert session["badEffort"] == "warning"


def test_the_steps_show_live_while_the_agent_works(session: dict) -> None:
    now = session["liveNow"]
    assert now[0].strip().startswith("+ ") and "git status" in now[1] and now[-2].strip().startswith("∴") and "olhando o repo" in now[-1]
    assert "\x1b" not in "".join(now)
    text = session["liveText"]
    assert len(text) == 3 and text[0].strip().startswith("●") and all(len(line) <= 40 for line in text)
    many = session["liveMany"]
    assert len(many) == 7 and "3" in many[0] and "passo 8" in many[-1] and "passo 2" not in "".join(many)


def test_the_side_panel_counts_only_the_active_agent(session: dict) -> None:
    codex, claude = session["panels"]
    assert codex["input"] == 260 and codex["models"] == ["codex-m"]  # codex informa o total da conversa: vale o último
    assert claude["input"] == 15 and claude["pending"][0]["details"]["changes"] == [{"path": "novo.txt", "status": "editado"}]


def test_esforco_changes_the_active_agents_explicit_model_without_resetting_its_session(session: dict) -> None:
    effort = session["activeEffort"]
    assert effort["available"], "/esforco não está conectado ao agente ativo"
    assert effort["before"] == ["codex", "gpt-mini", "low", "t-codex"]
    assert effort["after"] == ["codex", "gpt-mini", "high", "t-codex"]
    assert effort["sameSession"] is True
    assert effort["native"] == {"model": "pink-native", "thinkingLevel": "minimal"}


def test_esforco_reports_unavailable_without_changing_the_agent_or_session(session: dict) -> None:
    unavailable = session["unavailableEffort"]
    assert any(any(word in notice["text"].lower() for word in ("indispon", "não suport", "não informa", "não oferece")) for notice in unavailable["notices"]), unavailable["notices"]
    assert unavailable["before"] == unavailable["after"] == ["claude", "opus", None, "s-ultima"]
    assert unavailable["sameSession"] is True


def test_agente_space_lists_agents_then_models(session: dict) -> None:
    assert session["completeOff"] == ["claude", "codex"]  # sem agente ligado, sem "off"
    all_items, co, codex_models, filtered, unknown, unknown_models = session["complete"]
    assert all_items == ["off", "claude", "codex"] and co == ["codex"]
    assert codex_models == ["codex gpt-5", "codex gpt-mini"] and filtered == ["gpt-mini"]
    assert unknown is None and unknown_models is None


def test_agente_model_menu_direct_choice_and_validation(session: dict) -> None:
    assert session["runs"][0][:2] == ["claude", "primeira"]
    assert session["menus"][0] == ["Modelo do claude", ["Padrão do claude", "opus"]]  # padrão primeiro: mantém o do agente
    assert session["menus"][2] == ["Modelo do codex", ["Padrão do codex (GPT-5)", "GPT-5 — gpt-5", "GPT mini — gpt-mini"]]
    assert session["direct"] == ["claude", "opus", "agente: claude · opus"]  # com o nome, sem menu
    assert session["badModel"][0] == "warning"
    assert session["cancelKeeps"] == "claude"  # Esc no menu não troca o agente


def test_the_chosen_model_reaches_each_agent(ext: dict) -> None:
    assert ext["claudeModel"].endswith("args=-p --include-partial-messages --thinking-display summarized --model opus")
    assert ext["claudeEffort"].endswith("args=-p --include-partial-messages --thinking-display summarized --model opus --effort high")
    assert ext["codexEffort"] == "high"  # turn/start.effort: vale para este turno e os seguintes
    assert ext["codexModel"] == "gpt-mini"
    assert ext["acpModel"] == ["stop", "b/2"]
    assert ext["acpBadModel"][0] == "error" and "recusou o modelo ruim" in ext["acpBadModel"][1]
    assert ext["acpSuggest"] == ["stop", "a/1"]  # aprovada: o primeiro modelo da lista que não foi tentado (a/1)


def test_model_lists_come_from_each_agent(ext: dict) -> None:
    assert ext["listCodex"] == [{"id": "gpt-5", "label": "GPT-5", "current": True}, {"id": "gpt-mini", "label": "GPT mini", "current": False}]  # escondido fica de fora
    assert ext["listAcp"] == [{"id": "a/1", "label": "A 1", "current": True}, {"id": "b/2", "label": "B 2", "current": False}]  # grupos achatados
    assert ext["listClaude"] == ["opus", "sonnet", "haiku"]
    assert "não respondeu" in ext["listSilent"]
    assert ext["acpOld"] == [{"id": "x", "label": "X", "current": True}, {"id": "y", "label": "y", "current": False}]


def test_pink_extras_skip_thoth_servers_and_carry_rules_skills_and_the_pink_server(ext: dict) -> None:  # card 1dfwh7kgfjx
    e = ext["extras"]
    assert e["names"] == ["playwright", "web", "pink"]  # thoth* o agente já tem pelo thoth-client
    assert e["playwright"] == {"command": "node", "args": ["pw.js"]}  # timeout e exposure são do Pink
    assert "Responda em português." in e["instructions"] and "- deploy: Publica o site (C:\\skills\\deploy\\SKILL.md)" in e["instructions"] and "pink_tarefa" in e["instructions"]
    assert ext["codexConfig"]["mcp_servers.playwright"] == {"command": "node", "args": ["pw.js"], "env_vars": ["PATH", "THOTH_TOKEN"]}  # só os nomes, nunca os valores
    assert ext["codexConfig"]["mcp_servers.web"] == {"url": "https://w", "http_headers": {"K": "v"}}
    with_http, without_http = ext["acpServers"]
    assert with_http[0] == {"name": "playwright", "command": "node", "args": ["pw.js"], "env": []}
    assert with_http[1] == {"type": "http", "name": "web", "url": "https://w", "headers": [{"name": "K", "value": "v"}]}
    assert without_http == ["playwright", "pink"]  # agente sem http não recebe o servidor http


def test_each_agent_receives_the_pink_side(ext: dict, session: dict) -> None:
    assert ext["claudeExtras"] == {"flags": ["--include-partial-messages", "--thinking-display", "--mcp-config", "--allowedTools", "--append-system-prompt-file"], "mcpGone": True}  # arquivo com cabeçalhos apagado no fim
    assert ext["codexExtras"] == {"dev": True, "config": ["mcp_servers.playwright", "mcp_servers.web", "mcp_servers.pink"]}
    assert ext["acpExtras"] == {"servers": ["playwright", "pink"], "first": ["# Pink", "primei"]}  # sem http no agente; regras antes da 1ª mensagem
    assert session["extrasSeen"] == "regras do pink"  # o /agente liga o agente com o Pink junto
    assert ext["elicit"] == ["mcp accept", "mcp decline", "mcp accept"]  # só o MCP do Pink passa sem perguntar; outro pergunta, sem tela recusa


MCP_DRIVER = r"""
const [url, fakePink, agenteUrl] = process.argv.slice(1);
const { spawn } = await import("node:child_process");
const file = (await import("node:url")).fileURLToPath(url);
const talk = (env, lines, extra = []) => new Promise((resolve) => {
  const child = spawn(process.execPath, [file, ...extra], { env: { ...process.env, PINK_MCP_BIN: fakePink, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const got = [];
  child.stdout.on("data", (d) => {
    buf += d;
    for (let n = buf.indexOf("\n"); n >= 0; n = buf.indexOf("\n")) { got.push(JSON.parse(buf.slice(0, n))); buf = buf.slice(n + 1); }
    if (got.length === lines.filter((l) => l.id != null).length) { child.kill(); resolve(got); }
  });
  for (const l of lines) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...l }) + "\n");
});
const out = {};
const r = await talk({}, [
  { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/list" },
  { id: 3, method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "tire um print" } } },
  { id: 4, method: "tools/call", params: { name: "pink_tarefa", arguments: {} } },
  { id: 5, method: "tools/call", params: { name: "outra", arguments: {} } },
]);
const byId = Object.fromEntries(r.map((m) => [m.id, m]));
out.server = byId[1].result.serverInfo.name;
out.tools = byId[2].result.tools.map((t) => t.name);
out.call = byId[3].result;
out.empty = byId[4].result.isError;
out.unknown = byId[5].error.code;
const nested = await talk({ PINK_MCP_DEPTH: "1" }, [{ id: 1, method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "x" } } }]);
out.nested = nested[0].result;
// pink_tela: o MCP do Pink usa a tela do Pink que abriu o /agente, pelo pipe com chave
const agente = await import(agenteUrl);
let screenOn = true;
const fakeTela = { execute: async (id, params, signal, update, ctx) => (screenOn ? { content: [{ type: "text", text: `fez ${params.action} ${JSON.stringify(params.args)} ui=${ctx.hasUI}` }, { type: "image", data: "QUJD", mimeType: "image/png" }], isError: false } : { content: [{ type: "text", text: "A tela está desligada." }], isError: true }) };
const bridge = agente.telaBridge(() => ({ hasUI: true }), () => fakeTela);
const calls = [
  { id: 1, method: "tools/list" },
  { id: 2, method: "tools/call", params: { name: "pink_tela", arguments: { action: "list_windows" } } },
  { id: 3, method: "tools/call", params: { name: "pink_tela", arguments: { action: "click", args: { pid: 1, x: 2, y: 3 } } } },
];
const viaTela = Object.fromEntries((await talk({}, calls, ["--tela", bridge.pipe, bridge.key])).map((m) => [m.id, m.result]));
out.tela = { tools: viaTela[1].tools.map((t) => t.name), list: viaTela[2], click: viaTela[3].content[0].text };
screenOn = false;
out.telaOff = (await talk({}, [calls[1]], ["--tela", bridge.pipe, bridge.key]))[0].result;
out.telaWrongKey = (await talk({}, [calls[1]], ["--tela", bridge.pipe, "x".repeat(bridge.key.length)]))[0].result;
bridge.close();
out.telaClosed = (await talk({}, [calls[1]], ["--tela", bridge.pipe, bridge.key]))[0].result.isError;
console.log(JSON.stringify(out));
"""


def test_the_pink_mcp_server_runs_a_task_in_pink_and_refuses_to_chain(package_dir: Path, tmp_path: Path) -> None:
    fake = tmp_path / "pink.mjs"
    fake.write_text('console.log("pink fez: " + process.argv.slice(2).join(" | ") + " depth=" + process.env.PINK_MCP_DEPTH);\n', encoding="utf-8")
    url = (package_dir / "extensions" / "pink-mcp-server.mjs").as_uri()
    agente = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    # 1.0.98: sem `agente` a ponte usa o padrão de MEUS AGENTES (modelo remoto): cria um agente temporário e o aponta por PINK_CODING_AGENT_DIR
    agents = tmp_path / "agent" / "agents"
    agents.mkdir(parents=True)
    (agents / "padrao.md").write_text("---\nname: Padrao\ndescription: agente de teste\nmodel: anthropic/x\n---\n", encoding="utf-8")
    env = {**os.environ, "PINK_CODING_AGENT_DIR": str(tmp_path / "agent")}
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(MCP_DRIVER), url, str(fake), agente], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=env)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert out["server"] == "pink" and out["tools"] == ["pink_tarefa"]
    # o Pink nativo não leva --tools (o Argus reprovou: tirava memória, subagentes e MCPs); a resposta traz a ressalva de edita
    assert out["call"]["content"][0]["text"].startswith("pink fez: -p | --model | anthropic/x | -- | tire um print depth=1")
    assert "O Pink nativo não impõe a flag edita" in out["call"]["content"][0]["text"]
    assert out["call"]["isError"] is False
    assert out["empty"] is True and out["unknown"] == -32602
    assert out["nested"]["isError"] is True and "em cadeia" in out["nested"]["content"][0]["text"]


def test_the_agent_uses_the_screen_of_the_pink_that_opened_it(package_dir: Path, tmp_path: Path) -> None:
    """Owner 2026-11-24: /tela ligar no Pink vale para o agente do /agente (pink_tela), com as confirmações do Pink."""
    fake = tmp_path / "pink.mjs"
    fake.write_text("console.log(1)\n", encoding="utf-8")
    url = (package_dir / "extensions" / "pink-mcp-server.mjs").as_uri()
    agente = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    done = subprocess.run(["node", "--input-type=module", "-e", KEEP(MCP_DRIVER), url, str(fake), agente], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert out["tela"]["tools"] == ["pink_tarefa", "pink_tela", "pink_pergunta", "pink_permissao"]  # pink_pergunta (1.0.75): as opções clicáveis também vêm pelo pipe da tela
    assert out["tela"]["list"] == {"content": [{"type": "text", "text": "fez list_windows {} ui=true"}, {"type": "image", "data": "QUJD", "mimeType": "image/png"}], "isError": False}
    assert out["tela"]["click"] == "fez click {\"pid\":1,\"x\":2,\"y\":3} ui=true"  # a confirmação é do execute da tela, na janela do Pink
    assert out["telaOff"]["isError"] is True and "desligada" in out["telaOff"]["content"][0]["text"]
    assert out["telaWrongKey"] == {"content": [{"type": "text", "text": "Chave errada."}], "isError": True}
    assert out["telaClosed"] is True  # Pink fechado: erro claro, sem travar


def test_the_subagent_patches_are_in_the_package(package_dir: Path) -> None:
    sub = package_dir / "examples" / "extensions" / "subagent"
    agents, index = (sub / "agents.ts").read_text(encoding="utf-8"), (sub / "index.ts").read_text(encoding="utf-8")
    assert 'import { externalAgents } from "./external.ts"' in agents and "for (const agent of externalAgents())" in agents
    assert agents.index("externalAgents())") < agents.index('agentMap.set("revisor"')  # o revisor segue sendo o último
    assert 'import { asOpencode, runExternal } from "./external.ts"' in index and "return runExternal(agent as any, task, cwd ?? defaultCwd, signal, currentResult, emitUpdate)" in index
    # agente com modelo opencode/… (e opencode no PATH) passa pelo asOpencode antes do caminho externo
    assert "const viaOpencode = asOpencode(agent);" in index and "if (viaOpencode) return runExternal(viaOpencode, task, cwd ?? defaultCwd, signal, currentResult, emitUpdate)" in index
    assert "__pinkExternalAsk = ctx?.hasUI ?" in index


# subagentes em segundo plano e o fim da mensagem (owner 2026-12-11): a lateral mostra o que ainda roda; o encerrado sai
def test_background_subagent_stays_in_the_side_until_its_end_and_does_not_come_back(session: dict) -> None:
    assert session["bgRunning"] == [["tifa", True, None]]
    assert session["afterSeen"] == []  # o encerrado pela resposta tardia não volta na mensagem seguinte


def test_late_answer_spins_and_stops_the_mux_dot(session: dict) -> None:
    assert session["lateWork"] == [True, False]  # o 2º sinal não repete
    ui = (Path(__file__).resolve().parents[1] / "extensions" / "pink-ui.ts").read_text(encoding="utf-8")
    assert 'pink.events?.on?.("pink:late_work"' in ui


def test_pending_background_subagent_expires_after_the_idle_limit(session: dict) -> None:
    # PINK_SUBAGENT_IDLE_MIN=0.001 (60 ms): sem nenhum sinal, o pendente encerra como falha, não fica para sempre
    assert session["expiredSide"] == [["tifa", False, "✗"]]


def test_pending_background_subagents_end_when_the_agent_process_exits(session: dict) -> None:
    assert session["endedSide"] == [["tifa", False, "✗"]]


def test_agent_error_and_an_exception_mid_round_still_settle_the_engine(session: dict) -> None:
    # erro antigo + nova rodada OK: a sequência termina em "done" (agent_settled a cada rodada)
    assert session["errThenOk"] == ["agent_start", "message_end:error", "agent_settled", "agent_start", "message_end:stop", "agent_settled"]
    # exceção no meio da rodada (sendMessage da resposta lança): o motor ainda recebe o fim
    assert session["boomEvents"] == ["agent_start", "message_end:stop", "agent_settled"]


def test_send_now_with_empty_text_is_refused_and_keeps_the_box(session: dict) -> None:
    assert session["sendNowEmpty"] is False
    assert session["sendNowText"] is True