// sessão do agente ligada à principal: node agent_work_driver.mjs <raiz do repo> <pasta temporária>
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

const [root, scratch] = process.argv.slice(2);
process.env.PINK_DEPS_DIR = process.env.PINK_DEPS_DIR || "C:\\Users\\rixar\\.thoth\\pink\\node_modules";
register(new URL("./equipe_hooks.mjs", import.meta.url));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const equipe = await import(pathToFileURL(path.join(root, "extensions", "pink-equipe.ts")));
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")));

const sessions = path.join(scratch, "agent", "sessions", "proj");
fs.mkdirSync(sessions, { recursive: true });
const owner = path.join(sessions, "main.jsonl");
const call = (id, agent, task) => JSON.stringify({ type: "message", message: { role: "toolResult", toolCallId: id, toolName: "subagent", details: { results: [{ agent, task, messages: [{ role: "assistant", content: [{ type: "text", text: "feito" }] }] }] } } });
fs.writeFileSync(owner, `${call("t1", "Forja", "criar CSV")}\n${call("t2", "Lupa", "revisar")}\n{"subagent" pela metade`);
const lead = path.join(sessions, "lead.jsonl");
fs.writeFileSync(lead, `${JSON.stringify({ type: "custom", data: { slug: "maestro", owner } })}\n${call("t3", "forja", "contador")}`);
fs.writeFileSync(path.join(sessions, "other.jsonl"), call("t4", "Forja", "de outra principal"));
const files = equipe.workFiles(owner);
const signal = `pink-open-agent=forja;owner=${Buffer.from(owner).toString("base64url")}`;
console.log(JSON.stringify({
	files: files.map((file) => path.basename(file)),
	outside: equipe.workFiles(path.join(scratch, "fora.jsonl")),
	keys: files.flatMap((file) => equipe.agentWork(fs.readFileSync(file, "utf8"), "Forja").map((item) => item.key)),
	text: equipe.agentWork(fs.readFileSync(owner, "utf8"), "Forja")[0].text,
	prompt: equipe.ownAgentsPrompt([{ name: "Forja", description: "programa <x>" }, { name: "Lupa", description: "revisa" }]),
	empty: equipe.ownAgentsPrompt([]),
	signal: [mux.openAgentSignal(signal), mux.openOwnerSignal(signal) === owner, mux.openAgentSignal("pink-open-agent=forja"), mux.openOwnerSignal("pink-open-agent=forja") ?? null],
}));
process.exit(0);
