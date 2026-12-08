// /usage (owner 2026-12-08, card 1dfwh7kjrmm): quem gasta cota e contexto nesta sessão, por agente próprio, skill e servidor MCP.
// Só o que já está gravado nos entries da sessão; o que não tem dado sai como "sem dados", nunca inventado.
// Tokens são entrada + saída (o que a cota conta); os de skill e MCP são estimativa (caracteres/4, como o /context).
// Peso no contexto = texto que cada skill e cada agente injeta no prompt, em tokens estimados.
// shortcut: custo de skill e de MCP é rateio do custo da sessão pelo peso no contexto (o entry não guarda custo por ferramenta); subir quando o núcleo gravar o custo por chamada

import { noArgs, t } from "./pink-i18n.ts";
import { estimate, estimateContent } from "./pink-context.ts";
import { kTokens } from "./pink-ui.ts";
import { agentPrompt, boundAgent, installedSkills, listOwnAgents, skillsText, type OwnAgent } from "./pink-equipe.ts";

type Row = { key: string; tokens: number; calls: number; cost: number };
const NONE = t("sem dados", "sin datos", "no data");
const money = (cost: number) => (cost > 0 ? `$${cost.toFixed(3)}` : NONE);
const tokensOf = (usage: any) => (Number(usage?.input) || 0) + (Number(usage?.output) || 0);
// o custo vem como número (resultado de subagente) ou como { total } (mensagem do modelo)
const costOf = (usage: any) => (typeof usage?.cost === "number" ? usage.cost : Number(usage?.cost?.total) || 0);
// mcp__<servidor>__<ferramenta>: o servidor é a segunda parte
const mcpServer = (name: unknown) => {
	const parts = String(name ?? "").split("__");
	return parts[0] === "mcp" && parts.length >= 3 ? parts[1] : "";
};
const SKILL_TAG = /<skill name="([^"]+)"/g; // a skill chega no pedido como bloco <skill name="...">
const tag = (map: Map<string, Row>, key: string) => {
	let row = map.get(key);
	if (!row) map.set(key, (row = { key, tokens: 0, calls: 0, cost: 0 }));
	return row;
};
const textOf = (content: any) => (typeof content === "string" ? content : Array.isArray(content) ? content.map((part: any) => part?.text ?? "").join("\n") : "");

// tabela simples, sem bordas: primeira coluna à esquerda, as outras à direita
function table(head: string[], rows: string[][]): string {
	const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
	const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join("  ");
	return [line(head), ...rows.map(line)].join("\n");
}

export function usageReport(entries: any[], agents: OwnAgent[], commands: any[]): string {
	const byAgent = new Map<string, Row>();
	const bySkill = new Map<string, Row>();
	const byMcp = new Map<string, Row>();
	const ownNames = new Map(agents.map((agent) => [agent.name.toLowerCase(), agent.name]));
	const bound = agents.find((agent) => agent.slug === boundAgent(entries));
	let sessionTokens = 0;
	let sessionCost = 0;
	let context = 0; // tamanho da conversa inteira, base do rateio

	for (const entry of entries ?? []) {
		const m = entry?.type === "message" ? entry.message : undefined;
		if (!m) continue;
		const content = Array.isArray(m.content) ? m.content : [];
		context += estimateContent(m.content);
		if (m.role === "assistant" && m.usage) {
			sessionTokens += tokensOf(m.usage);
			sessionCost += costOf(m.usage);
			// sessão de agente: a conversa inteira é dele
			if (bound) {
				const row = tag(byAgent, bound.name);
				row.tokens += tokensOf(m.usage);
				row.cost += costOf(m.usage);
				row.calls += 1;
			}
		}
		if (m.role === "assistant") {
			for (const part of content) {
				const server = part?.type === "toolCall" ? mcpServer(part.name) : "";
				if (!server) continue;
				const row = tag(byMcp, server);
				row.calls += 1;
				row.tokens += estimateContent(part.arguments);
			}
		}
		if (m.role === "toolResult") {
			const server = mcpServer(m.toolName);
			if (server) tag(byMcp, server).tokens += estimateContent(m.content);
			// agente próprio chamado pela principal: o uso vem no resultado do subagente
			if (m.toolName === "subagent") {
				for (const result of m.details?.results ?? []) {
					const name = ownNames.get(String(result?.agent ?? "").toLowerCase());
					if (!name) continue;
					const row = tag(byAgent, name);
					row.calls += 1;
					row.tokens += tokensOf(result.usage);
					row.cost += costOf(result.usage);
				}
			}
		}
		if (m.role === "user") {
			const hits = [...textOf(m.content).matchAll(SKILL_TAG)];
			for (const hit of hits) {
				const row = tag(bySkill, hit[1].toLowerCase());
				row.calls += 1;
				row.tokens += estimateContent(m.content) / hits.length;
			}
		}
	}

	// custo de MCP e skill não vem no entry: rateio do custo da sessão pelo peso de cada um na conversa
	for (const row of [...byMcp.values(), ...bySkill.values()]) row.cost = context > 0 ? (sessionCost * row.tokens) / context : 0;

	const installed = installedSkills(commands);
	const skillWeight = (name: string) => estimate(skillsText([name], commands).text);
	const agentWeight = (agent: OwnAgent) => estimate(agentPrompt("", agent, skillsText(agent.skills ?? [], commands).text));
	const tokCell = (row?: Row) => (row && row.tokens > 0 ? kTokens(row.tokens) : NONE);
	const callCell = (row?: Row) => (row && row.calls > 0 ? String(row.calls) : NONE);
	const costCell = (row?: Row) => money(row?.cost ?? 0);
	const weightCell = (weight: number) => (weight > 0 ? kTokens(weight) : NONE);

	const agentRows = agents.map((agent) => {
		const row = byAgent.get(agent.name);
		return [agent.name, callCell(row), tokCell(row), costCell(row), weightCell(agentWeight(agent))];
	});
	const skillRows = installed
		.map((skill) => ({ skill, row: bySkill.get(skill.name) }))
		.sort((a, b) => (b.row?.calls ?? 0) - (a.row?.calls ?? 0) || a.skill.name.localeCompare(b.skill.name))
		.map(({ skill, row }) => [skill.name, callCell(row), tokCell(row), costCell(row), weightCell(skillWeight(skill.name))]);
	const mcpRows = [...byMcp.values()].map((row) => [row.key, callCell(row), tokCell(row), costCell(row)]);

	return [
		t(`Sessão: ${kTokens(sessionTokens)} tokens (entrada e saída) · custo ${money(sessionCost)}`, `Sesión: ${kTokens(sessionTokens)} tokens (entrada y salida) · costo ${money(sessionCost)}`, `Session: ${kTokens(sessionTokens)} tokens (input and output) · cost ${money(sessionCost)}`),
		...(bound ? [t(`Agente desta sessão: ${bound.name}`, `Agente de esta sesión: ${bound.name}`, `Agent of this session: ${bound.name}`)] : []),
		"",
		t("Agentes próprios", "Agentes propios", "Own agents"),
		agentRows.length
			? table([t("Agente", "Agente", "Agent"), t("Pedidos", "Pedidos", "Requests"), t("Tokens", "Tokens", "Tokens"), t("Custo", "Costo", "Cost"), t("Peso no contexto", "Peso en el contexto", "Context weight")], agentRows)
			: NONE,
		"",
		t("Skills", "Skills", "Skills"),
		skillRows.length
			? table([t("Skill", "Skill", "Skill"), t("Cargas", "Cargas", "Loads"), t("Tokens", "Tokens", "Tokens"), t("Custo (rateio)", "Costo (prorrateo)", "Cost (share)"), t("Peso no contexto", "Peso en el contexto", "Context weight")], skillRows)
			: NONE,
		"",
		t("Servidores MCP", "Servidores MCP", "MCP servers"),
		mcpRows.length
			? table([t("Servidor", "Servidor", "Server"), t("Chamadas", "Llamadas", "Calls"), t("Tokens", "Tokens", "Tokens"), t("Custo (rateio)", "Costo (prorrateo)", "Cost (share)")], mcpRows)
			: NONE,
	].join("\n");
}

export default function (pink: any) {
	if (process.env.PINK_SUBAGENT) return; // subagente não tem tela: só a sessão que a pessoa vê
	pink.registerCommand("usage", {
		description: t("Mostra quanto cada agente próprio, skill e servidor MCP gasta nesta sessão, e o peso de cada um no contexto", "Muestra cuánto gasta cada agente propio, skill y servidor MCP en esta sesión, y el peso de cada uno en el contexto", "Shows how much each own agent, skill and MCP server uses in this session, and each one's context weight"),
		handler: noArgs("/usage", async (_args: string, ctx: any) => {
			const entries = ctx.sessionManager?.getEntries?.() ?? ctx.sessionManager?.getBranch?.() ?? [];
			ctx.ui.notify(usageReport(entries, listOwnAgents(), pink.getCommands?.() ?? []), "info");
		}),
	});
}
