// /usage (extensions/pink-usage.ts): relatório a partir de entries falsos, pink falso e ctx falso.
// Uso: node usage_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
process.env.PINK_CODING_AGENT_DIR = path.join(base, "agent");
fs.mkdirSync(process.env.PINK_CODING_AGENT_DIR, { recursive: true });
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-usage.ts")).href);
const out = {};
const assistant = (usage, content = []) => ({ type: "message", message: { role: "assistant", usage, content } });
const toolResult = (toolName, content, details) => ({ type: "message", message: { role: "toolResult", toolName, content, details } });

// 1. sessão vazia: não lança e diz "sem dados"
try {
	const text = mod.usageReport([], [], []);
	out.u1_text = text;
} catch (error) {
	out.u1_threw = String(error);
}

// 2. comando com sessão vazia, sem sessionManager e sem getCommands: notifica uma vez, sem lançar
const cmds = {};
const pink = { registerCommand: (name, spec) => (cmds[name] = spec) };
mod.default(pink);
{
	const notes = [];
	const ctx = { sessionManager: { getEntries: () => [] }, ui: { notify: (text, level) => notes.push({ text, level }) } };
	try {
		await cmds.usage.handler("", ctx);
		out.u2_notes = notes.length;
		out.u2_level = notes[0]?.level ?? null;
	} catch (error) {
		out.u2_threw = String(error);
	}
}
{
	const notes = [];
	try {
		await cmds.usage.handler("", { ui: { notify: (text, level) => notes.push({ text, level }) } });
		out.u2b_notes = notes.length;
	} catch (error) {
		out.u2b_threw = String(error);
	}
}

// 3. argumento: o comando não aceita opções
{
	const notes = [];
	await cmds.usage.handler("tudo", { sessionManager: { getEntries: () => [] }, ui: { notify: (text, level) => notes.push({ text, level }) } });
	out.u3_level = notes[0]?.level ?? null;
}

// 4. tokens e custo da sessão (entrada + saída; custo como número ou { total })
{
	const text = mod.usageReport([assistant({ input: 100, output: 50, cost: { total: 0.5 } }), assistant({ input: 1, output: 2, cost: 0.25 })], [], []);
	out.u4_first_line = text.split("\n")[0];
}

// 5. servidor MCP: chamadas, tokens de argumentos e resultado
{
	const entries = [
		assistant({ input: 10, output: 10, cost: { total: 0.1 } }, [{ type: "toolCall", name: "mcp__github__list", arguments: { q: "abc" } }]),
		toolResult("mcp__github__list", [{ type: "text", text: "x".repeat(400) }], undefined),
	];
	const text = mod.usageReport(entries, [], []);
	out.u5_mcp_section = text.split("MCP")[1] ?? "";
}

// 6. agente próprio chamado pela principal: uso vem no resultado do subagente
{
	const agents = [{ name: "Revisor", slug: "revisor", description: "revisa", body: "", skills: [] }];
	const entries = [toolResult("subagent", [], { results: [{ agent: "revisor", usage: { input: 10, output: 5, cost: 0.02 } }] })];
	const text = mod.usageReport(entries, agents, []);
	out.u6_agent_line = text.split("\n").find((l) => l.startsWith("Revisor")) ?? null;
}

// 7. entradas malformadas não derrubam o relatório
{
	const entries = [null, {}, { type: "message" }, { type: "message", message: { role: "assistant", usage: { input: "abc", output: null, cost: "x" }, content: [null, { type: "toolCall" }] } }, { type: "message", message: { role: "user", content: null } }];
	try {
		out.u7_text_head = mod.usageReport(entries, [], []).split("\n")[0];
	} catch (error) {
		out.u7_threw = String(error);
	}
}

console.log(JSON.stringify(out));
