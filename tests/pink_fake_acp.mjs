// OpenCode de mentira (ACP por linhas): pensa, roda um comando e fica trabalhando, para o teste da tela ao vivo
import { createInterface } from "node:readline";
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (body) => send({ method: "session/update", params: { sessionId: "s1", update: body } });
createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined || !m.method) return;
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1" } });
  if (m.method !== "session/prompt") return send({ id: m.id, result: {} });
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "conferindo o repositorio 🔎 " } });
  setTimeout(() => update({ sessionUpdate: "tool_call", toolCallId: "c1", kind: "execute", title: "shell", rawInput: { command: "git status --short" } }), 500);
  setTimeout(() => update({ sessionUpdate: "tool_call", toolCallId: "c2", kind: "edit", title: "edit", rawInput: { filePath: "alterado.txt" } }), 800);
  setTimeout(() => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Resumindo o que achei ate agora 🚀🚀 " + "muito ".repeat(60) } }), 1000);
  setTimeout(() => send({ id: m.id, result: { stopReason: "end_turn", usage: { inputTokens: 1234, outputTokens: 56 } } }), 12000);
});
