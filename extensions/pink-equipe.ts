// Meus agentes (owner 2026-11-29, card 1dfwh7kh4bu, fase 1): a pessoa cria agentes próprios (nome, para que serve, modelo),
// como no OpenBot, e conversa com cada um numa sessão só dele. Um arquivo por agente em <pasta do agente>/agents, no
// formato que o subagente já lê (name, description, model provider/id), então o mesmo agente também serve de subagente.
// Fase 1 só com os modelos do próprio Pink (getAvailable); os do /agente (Claude Code, Codex) ficam para depois.
// Equipes (líder que distribui) são a fase 3; por isso o comando é /meus-agentes e não /equipe (Renoir).
import { t } from "./pink-i18n.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HIDDEN, looksSecret } from "./pink-skill-propose.ts";
import { Type } from "typebox";
import { AGENT_COLORS } from "./pink-ui.ts";

// mesma regra do getAgentDir do core (que o subagente usa): "~" na variável vira a pasta da pessoa (Argus)
export const agentDir = (env = process.env) => {
	const dir = env.PINK_CODING_AGENT_DIR;
	if (!dir) return path.join(os.homedir(), ".pink", "agent");
	return dir === "~" ? os.homedir() : dir.startsWith("~/") || dir.startsWith("~\\") ? path.join(os.homedir(), dir.slice(2)) : dir;
};
export const agentsDir = (env = process.env) => path.join(agentDir(env), "agents");
export const ENTRY = "pink-meu-agente"; // marca na sessão: { slug }
export const MAX_NAME = 40;
export const MAX_PURPOSE = 300;
export const MAX_BODY = 8 * 1024; // instruções somadas ao prompt em todo pedido
export const COLOR_NAMES = Object.keys(AGENT_COLORS);
// general: o subagente embutido (um agents/general.md o substituiria); o resto: nomes que o Windows não grava
const RESERVED = new Set(["general", "con", "prn", "aux", "nul", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [`com${n}`, `lpt${n}`])]);

// "Revisor de Código" -> "revisor-de-codigo"
export function slugify(name: string): string {
	return String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_NAME);
}

// frase de leigo para cada erro, com "✗" para quem lê sem cor (Renoir)
export function validateAgent(input: { name?: string; purpose?: string; model?: string }, existing: string[] = []): string | undefined {
	const name = String(input.name ?? "").trim();
	const purpose = String(input.purpose ?? "").trim();
	if (!name) return t("✗ Dê um nome ao agente.", "✗ Ponle un nombre al agente.", "✗ Give the agent a name.");
	if (name.length > MAX_NAME) return t(`✗ Nome com no máximo ${MAX_NAME} letras.`, `✗ Nombre de hasta ${MAX_NAME} letras.`, `✗ Name up to ${MAX_NAME} characters.`);
	const slug = slugify(name);
	if (!slug) return t("✗ Use letras ou números no nome.", "✗ Usa letras o números en el nombre.", "✗ Use letters or numbers in the name.");
	if (RESERVED.has(slug)) return t("✗ Esse nome é do Pink. Escolha outro.", "✗ Ese nombre es de Pink. Elige otro.", "✗ That name belongs to Pink. Pick another.");
	if (existing.includes(slug)) return t("✗ Já existe um agente com esse nome.", "✗ Ya existe un agente con ese nombre.", "✗ An agent with that name already exists.");
	if (!purpose) return t("✗ Diga para que ele serve.", "✗ Di para qué sirve.", "✗ Say what it is for.");
	if (purpose.length > MAX_PURPOSE) return t(`✗ "Para que serve" com no máximo ${MAX_PURPOSE} letras.`, `✗ "Para qué sirve" de hasta ${MAX_PURPOSE} letras.`, `✗ "What it is for" up to ${MAX_PURPOSE} characters.`);
	if (!input.model) return t("✗ Escolha o modelo de IA.", "✗ Elige el modelo de IA.", "✗ Choose the AI model.");
	// o texto vai para o prompt: nada escondido nem segredo
	if ([name, purpose].some((text) => HIDDEN.test(text) || /[\r\n]/.test(text))) return t("✗ Tire os caracteres invisíveis ou quebras de linha.", "✗ Quita los caracteres invisibles o saltos de línea.", "✗ Remove invisible characters or line breaks.");
	if ([name, purpose].some(looksSecret)) return t("✗ Isso parece uma senha ou chave. Não guarde segredos no agente.", "✗ Eso parece una contraseña o clave. No guardes secretos en el agente.", "✗ That looks like a password or key. Don't store secrets in the agent.");
	return undefined;
}

// valores entre aspas de JSON, que também são YAML válido (o subagente lê com um parser YAML de verdade)
export function renderAgentFile(agent: { name: string; purpose: string; model: string; color: string }): string {
	const name = agent.name.trim();
	const purpose = agent.purpose.trim();
	return ["---", `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(purpose)}`, `model: ${JSON.stringify(agent.model)}`, `color: ${JSON.stringify(agent.color)}`, "---", t(`Você é ${name}. Sua função: ${purpose}`, `Eres ${name}. Tu función: ${purpose}`, `You are ${name}. Your role: ${purpose}`), ""].join("\n");
}

// leitura simples do cabeçalho (só valores de uma linha); o corpo são as instruções
export function parseAgentFile(text: string): { name?: string; description?: string; model?: string; color?: string; fallback?: string; skills?: string; body: string } {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(String(text).replace(/^﻿/, ""));
	if (!match) return { body: String(text) };
	const out: any = { body: match[2].trim() };
	for (const line of match[1].split(/\r?\n/)) {
		const kv = /^([a-zA-Z]+):\s*(.*)$/.exec(line);
		if (!kv || !["name", "description", "model", "color", "fallback", "skills"].includes(kv[1])) continue;
		let value = kv[2].trim();
		if (value.startsWith('"')) {
			try {
				value = JSON.parse(value);
			} catch {
				value = value.replace(/^"|"$/g, "");
			}
		} else value = value.replace(/^'|'$/g, "");
		if (value) out[kv[1]] = value;
	}
	return out;
}

export type OwnAgent = { slug: string; file: string; name: string; description: string; model?: string; fallback?: string[]; skills?: string[]; color: string; body: string };
// "a/b, c/d" → ["a/b", "c/d"]: a reserva fica numa linha do cabeçalho, em ordem
export const splitList = (value?: string) => String(value ?? "").split(",").map((item) => item.trim()).filter(Boolean);

// -- skills do agente (owner 2026-12-08): as SKILL.md que o Pink já carregou; o agente segue as marcadas em todo pedido.
// Só o nome vai para o cabeçalho; o arquivo sai do que o Pink carregou (nunca de um caminho digitado), então não há ".." nem link.
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MAX_SKILLS = 5; // mesmo limite da reserva
export const MAX_SKILLS_TEXT = 20 * 1024; // todo o texto de skills somado ao prompt em cada pedido
const SKILL_FILE_MAX = 256 * 1024; // arquivo maior que isso não é skill de prompt

// as skills instaladas no Pink (carregadas pelo loader): nome e arquivo SKILL.md de cada uma
export function installedSkills(commands: any[] = []): { name: string; file: string }[] {
	return commands
		.filter((item) => item?.source === "skill" && String(item.name).startsWith("skill:"))
		.map((item) => ({ name: String(item.name).slice(6).toLowerCase(), file: String(item.sourceInfo?.path ?? "") }))
		.filter((item) => SKILL_NAME.test(item.name) && path.basename(item.file) === "SKILL.md" && !item.file.split(/[\\/]/).includes(".."));
}

// o texto das skills marcadas, dentro do limite; a que não existe, não se lê ou não cabe vai em "missing" (aviso, sem quebrar)
export function skillsText(names: string[] = [], commands: any[] = []): { text: string; missing: string[] } {
	const found = installedSkills(commands);
	const parts: string[] = [];
	const missing: string[] = [];
	let left = MAX_SKILLS_TEXT;
	for (const name of names.slice(0, MAX_SKILLS)) {
		const skill = found.find((item) => item.name === String(name).trim().toLowerCase());
		let body = "";
		try {
			if (skill && fs.statSync(skill.file).size <= SKILL_FILE_MAX) body = fs.readFileSync(skill.file, "utf8").trim();
		} catch {
			body = ""; // arquivo sumiu ou ilegível: vai no aviso
		}
		if (!skill || !body || left <= 0) {
			missing.push(String(name));
			continue;
		}
		const cut = body.length > left ? `${body.slice(0, left)}\n[…]` : body;
		left -= cut.length;
		// nada dentro da skill fecha o bloco antes da hora (mesma regra do corpo do agente)
		parts.push(`<meu-skill name="${skill.name}">\n${cut.replace(/<\/?(meu-agente|meu-skill)/gi, (tag) => tag.replace("<", "‹"))}\n</meu-skill>`);
	}
	const text = parts.length ? `<skills-do-agente>\n${t("Siga estas skills sempre, em toda resposta, como parte das suas regras:", "Sigue estas skills siempre, en cada respuesta, como parte de tus reglas:", "Always follow these skills, in every answer, as part of your rules:")}\n${parts.join("\n")}\n</skills-do-agente>` : "";
	return { text, missing };
}

export function listOwnAgents(dir = agentsDir()): OwnAgent[] {
	let names: string[] = [];
	try {
		names = fs.readdirSync(dir).filter((file) => file.toLowerCase().endsWith(".md")).sort();
	} catch {
		return [];
	}
	const out: OwnAgent[] = [];
	for (const file of names) {
		try {
			const full = path.join(dir, file);
			if (fs.statSync(full).size > 64 * 1024) continue; // agente não é documento: arquivo grande fica de fora
			const parsed = parseAgentFile(fs.readFileSync(full, "utf8"));
			if (!parsed.name || !parsed.description) continue; // o subagente também ignora
			// editado à mão: a mesma regra da tela (nada escondido, nem escape de terminal, nem quebra de linha) — Phaedra
			if ([parsed.name, parsed.description].some((text) => HIDDEN.test(text) || /[\r\n]/.test(text))) continue;
			const slug = file.slice(0, -3);
			out.push({ slug, file: full, name: parsed.name, description: parsed.description, model: parsed.model, fallback: splitList(parsed.fallback), skills: splitList(parsed.skills).filter((item) => SKILL_NAME.test(item)).slice(0, MAX_SKILLS), color: parsed.color && COLOR_NAMES.includes(parsed.color) ? parsed.color : COLOR_NAMES[out.length % COLOR_NAMES.length], body: parsed.body });
		} catch {
			// arquivo ilegível: segue sem ele
		}
	}
	return out;
}

// a próxima cor que ninguém usa (a cor é automática na fase 1)
export const nextColor = (agents: { color?: string }[]) => COLOR_NAMES.find((name) => !agents.some((item) => item.color === name)) ?? COLOR_NAMES[agents.length % COLOR_NAMES.length];

// "wx": nunca sobrescreve, nem numa corrida entre duas janelas
export function saveOwnAgent(input: { name: string; purpose: string; model: string }, dir = agentsDir()): { ok: true; agent: OwnAgent } | { ok: false; error: string } {
	const existing = listOwnAgents(dir);
	const error = validateAgent(input, existing.map((item) => item.slug));
	if (error) return { ok: false, error };
	const slug = slugify(input.name);
	const file = path.join(dir, `${slug}.md`);
	const color = nextColor(existing);
	try {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(file, renderAgentFile({ ...input, color }), { encoding: "utf8", flag: "wx" });
	} catch (err: any) {
		if (err?.code === "EEXIST") return { ok: false, error: t("✗ Já existe um agente com esse nome.", "✗ Ya existe un agente con ese nombre.", "✗ An agent with that name already exists.") };
		return { ok: false, error: t(`✗ Não deu para gravar: ${err?.message ?? err}`, `✗ No se pudo guardar: ${err?.message ?? err}`, `✗ Could not save: ${err?.message ?? err}`) };
	}
	return { ok: true, agent: listOwnAgents(dir).find((item) => item.slug === slug)! };
}

// -- Equipes (fase 3): um líder e membros; o líder chama os membros pela ferramenta subagent, que já roda cada um no
// modelo dele. Conversa só passa pelo líder (proposta v2). Guardadas num arquivo só: <pasta do agente>/equipes.json
export const teamsFile = (env = process.env) => path.join(agentDir(env), "equipes.json");
export type Team = { name: string; lead: string; members: string[] };

export function readTeams(file = teamsFile()): Record<string, Team> {
	try {
		const raw = JSON.parse(fs.readFileSync(file, "utf8"));
		const out: Record<string, Team> = {};
		for (const [slug, team] of Object.entries<any>(raw && typeof raw === "object" ? raw : {})) {
			if (typeof team?.name === "string" && typeof team?.lead === "string" && Array.isArray(team?.members)) out[slug] = { name: team.name, lead: team.lead, members: team.members.filter((item: any) => typeof item === "string") };
		}
		return out;
	} catch {
		return {};
	}
}

export function saveTeam(input: Team, agents: { slug: string }[], file = teamsFile()): string | undefined {
	const name = String(input.name ?? "").trim();
	const slug = slugify(name);
	if (!slug) return t("✗ Dê um nome à equipe.", "✗ Ponle un nombre al equipo.", "✗ Give the team a name.");
	if (HIDDEN.test(name) || /[\r\n]/.test(name)) return t("✗ Tire os caracteres invisíveis do nome.", "✗ Quita los caracteres invisibles del nombre.", "✗ Remove invisible characters from the name.");
	const teams = readTeams(file);
	if (teams[slug]) return t("✗ Já existe uma equipe com esse nome.", "✗ Ya existe un equipo con ese nombre.", "✗ A team with that name already exists.");
	const known = new Set(agents.map((item) => item.slug));
	if (!known.has(input.lead)) return t("✗ Escolha o líder entre os seus agentes.", "✗ Elige el líder entre tus agentes.", "✗ Pick the lead from your agents.");
	const members = [...new Set(input.members)].filter((item) => item !== input.lead && known.has(item));
	if (!members.length) return t("✗ A equipe precisa de pelo menos um membro além do líder.", "✗ El equipo necesita al menos un miembro además del líder.", "✗ The team needs at least one member besides the lead.");
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, `${JSON.stringify({ ...teams, [slug]: { name, lead: input.lead, members } }, null, 2)}\n`, "utf8");
	fs.renameSync(temp, file);
	return undefined;
}

// o que o líder lê: quem está na equipe e as travas (máximo 3 juntos, sem laço de passar a mesma tarefa)
export function teamPrompt(team: Team, agents: OwnAgent[]): string {
	const members = team.members.map((slug) => agents.find((item) => item.slug === slug)).filter(Boolean) as OwnAgent[];
	const list = members.map((item) => `- ${item.name}: ${item.description}`).join("\n");
	return [
		`<equipe nome="${team.name.replace(/"/g, "'")}">`,
		t(`Você lidera a equipe ${team.name}. Membros (chame com a ferramenta subagent, agent = o nome exato):`, `Lideras el equipo ${team.name}. Miembros (llámalos con la herramienta subagent, agent = el nombre exacto):`, `You lead the team ${team.name}. Members (call them with the subagent tool, agent = the exact name):`),
		list,
		t("Como trabalhar: divida o pedido em tarefas, chame só quem precisa, passe a cada um o contexto completo (ele não vê esta conversa), no máximo 3 ao mesmo tempo (tasks). Nunca devolva a mesma tarefa ao mesmo membro mais de 2 vezes: se não convergir, pare e pergunte à pessoa. Junte os resultados e responda você.", "Cómo trabajar: divide el pedido en tareas, llama solo a quien haga falta, pasa a cada uno el contexto completo (no ve esta conversación), como máximo 3 a la vez (tasks). Nunca devuelvas la misma tarea al mismo miembro más de 2 veces: si no converge, para y pregunta a la persona. Junta los resultados y responde tú.", "How to work: split the request into tasks, call only who is needed, give each one the full context (they don't see this conversation), at most 3 at a time (tasks). Never hand the same task back to the same member more than twice: if it doesn't converge, stop and ask the person. Gather the results and answer yourself."),
		"</equipe>",
	].join("\n");
}

// a sessão é de uma equipe quando a marca traz team
export function boundTeam(entries: any[] = []): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry?.type === "custom" && entry.customType === ENTRY) return typeof entry.data?.team === "string" ? entry.data.team : undefined;
	}
	return undefined;
}

// -- /acompanhar: os passos ao vivo de um subagente (o que leu, rodou e respondeu), numa janela; esc volta à conversa
export function liveSteps(result: any): string[] {
	const out: string[] = [];
	for (const message of result?.messages ?? []) {
		if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
		for (const part of message.content) {
			if (part?.type === "toolCall") {
				const args = part.arguments ?? {};
				const hint = args.path ?? args.command ?? args.pattern ?? args.query ?? args.url ?? "";
				out.push(`→ ${part.name}${hint ? ` ${String(hint).replace(/\s+/g, " ").slice(0, 120)}` : ""}`);
			} else if (part?.type === "text" && String(part.text).trim()) {
				for (const line of String(part.text).trim().split("\n").filter((item) => item.trim()).slice(0, 6)) out.push(`● ${line}`);
			}
		}
	}
	return out.map((line) => line.replace(HIDDEN_GLOBAL, ""));
}
const HIDDEN_GLOBAL = new RegExp(HIDDEN.source, "g"); // saída de modelo não mexe no terminal

// -- sessão do agente ligada à principal (owner 2026-12-03): cada sessão principal tem a sessão de cada agente; o que ele
// fez como subagente (nela ou nas sessões de agente dela) aparece ali, e a pessoa continua a conversa
export const WORK = "pink-agente-trabalho";
const MAX_WORK = 12000;
// shortcut: só subagentes que a conversa esperou; os de segundo plano entregam o resultado por outro caminho
export function agentWork(jsonl: string, name: string): { key: string; text: string }[] {
	const out: { key: string; text: string }[] = [];
	for (const line of String(jsonl).split("\n")) {
		if (!line.includes('"subagent"')) continue;
		let message: any;
		try {
			message = JSON.parse(line)?.message;
		} catch {
			continue; // linha pela metade: a principal ainda está gravando
		}
		if (message?.role !== "toolResult" || message.toolName !== "subagent") continue;
		(message.details?.results ?? []).forEach((result: any, index: number) => {
			if (String(result?.agent ?? "").toLowerCase() !== name.toLowerCase()) return;
			const steps = liveSteps(result).join("\n");
			const body = `**${t("Pedido", "Pedido", "Request")}:** ${String(result.task ?? "").replace(HIDDEN_GLOBAL, "")}\n\n${steps}`;
			out.push({ key: `${message.toolCallId}:${index}`, text: body.length > MAX_WORK ? `${body.slice(0, MAX_WORK)}…` : body });
		});
	}
	return out;
}
// a principal e as sessões de agente dela (o líder de uma equipe chama os membros da sessão dele)
export function workFiles(owner: string, root = path.join(agentDir(), "sessions")): string[] {
	const file = path.resolve(String(owner));
	if (!file.endsWith(".jsonl") || !file.startsWith(path.resolve(root) + path.sep)) return [];
	const mark = `"owner":${JSON.stringify(owner)}`;
	let siblings: string[] = [];
	try {
		siblings = fs.readdirSync(path.dirname(file)).filter((item) => item.endsWith(".jsonl")).map((item) => path.join(path.dirname(file), item));
	} catch {}
	return [file, ...siblings.filter((item) => {
		try {
			return item !== file && fs.statSync(item).size < 20_000_000 && fs.readFileSync(item, "utf8").includes(mark);
		} catch {
			return false;
		}
	})];
}
const boundOwner = (entries: any[] = []): string | undefined => [...entries].reverse().find((entry) => entry?.type === "custom" && entry.customType === ENTRY)?.data?.owner;

// -- editar e apagar (owner 2026-11-29)
// troca um campo do cabeçalho (name, model), atômico; o arquivo continua com o mesmo slug, então equipes e memória seguem
// -- modelo reserva (owner 2026-11-29): quando a resposta falha e a repetição do próprio Pink desiste, segue no próximo
// modelo da lista. Agente: linha "fallback" do cabeçalho; Pink principal (e agente sem lista): <pasta do agente>/reserva.json
export const reserveFile = (env = process.env) => path.join(agentDir(env), "reserva.json");
export function readMainReserve(file = reserveFile()): string[] {
	try {
		const list = JSON.parse(fs.readFileSync(file, "utf8"))?.principal;
		return Array.isArray(list) ? list.filter((item: any) => typeof item === "string" && item.includes("/")) : [];
	} catch {
		return [];
	}
}
export function saveMainReserve(list: string[], file = reserveFile()): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, `${JSON.stringify({ principal: list }, null, 2)}\n`, "utf8");
	fs.renameSync(temp, file);
}
// próximo da lista que ainda não foi tentado neste pedido
export const nextFallback = (chain: string[], tried: string[]) => chain.find((ref) => !tried.includes(ref));
// estouro de contexto é da compactação, não de trocar de modelo
const OVERFLOW = /context|too long|maximum.*tokens|prompt is too long/i;
// a entrada da resposta que falhou, para tirá-la do contexto antes de pedir de novo (como a repetição do Pink faz)
export function failedEntry(context: any): { id: string; error: string } | undefined {
	const messages = context?.contextMessages ?? [];
	const last = messages[messages.length - 1];
	if (last?.role !== "assistant" || last.stopReason !== "error" || OVERFLOW.test(String(last.errorMessage ?? ""))) return undefined;
	const entry = [...(context?.contextEntries ?? [])].reverse().find((item: any) => (item?.messages ?? []).some((message: any) => message?.role === "assistant" && message?.stopReason === "error"));
	const id = entry?.sourceEntry?.id;
	return id ? { id, error: String(last.errorMessage ?? "erro") } : undefined;
}

export function setField(file: string, key: "name" | "model" | "fallback" | "skills", value: string): void {
	const current = fs.readFileSync(file, "utf8");
	const line = `${key}: ${JSON.stringify(value)}`;
	const re = new RegExp(`^${key}:.*$`, "m");
	const head = /^﻿?---\r?\n[\s\S]*?\r?\n---/.exec(current)?.[0];
	if (!head) throw new Error("sem cabeçalho");
	const next = re.test(head) ? head.replace(re, line) : head.replace(/\r?\n---$/, `\n${line}\n---`);
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, next + current.slice(head.length), "utf8");
	fs.renameSync(temp, file);
}

// o que apagar um agente leva junto: equipes que ele lidera ou que ficariam sem membro (a memória dele fica guardada)
export function deletePlan(slug: string, teams: Record<string, Team>): { drop: string[]; trim: string[] } {
	const drop: string[] = [];
	const trim: string[] = [];
	for (const [key, team] of Object.entries(teams)) {
		if (team.lead === slug || (team.members.includes(slug) && team.members.length === 1)) drop.push(key);
		else if (team.members.includes(slug)) trim.push(key);
	}
	return { drop, trim };
}

export function deleteAgent(slug: string, dir = agentsDir(), file = teamsFile()): void {
	const teams = readTeams(file);
	const { drop, trim } = deletePlan(slug, teams);
	for (const key of drop) delete teams[key];
	for (const key of trim) teams[key] = { ...teams[key], members: teams[key].members.filter((item) => item !== slug) };
	if (drop.length || trim.length) writeTeams(teams, file);
	fs.unlinkSync(path.join(dir, `${slug}.md`));
}

export function deleteTeam(slug: string, file = teamsFile()): void {
	const teams = readTeams(file);
	delete teams[slug];
	writeTeams(teams, file);
}

function writeTeams(teams: Record<string, Team>, file: string) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, `${JSON.stringify(teams, null, 2)}\n`, "utf8");
	fs.renameSync(temp, file);
}

// -- ferramentas do agente principal: criar agente e equipe a pedido da pessoa, com as checagens da janela e o ok dela
const reply = (text: string, isError = false) => ({ content: [{ type: "text", text }], details: undefined, isError });
const noScreen = t("Sem tela para a pessoa aprovar: nada foi criado. Peça para ela usar /meus-agentes.", "Sin pantalla para que la persona apruebe: no se creó nada. Pide que use /meus-agentes.", "No screen for the person to approve: nothing was created. Ask them to use /meus-agentes.");

export function agentTools(env = process.env, commands: () => any[] = () => []) {
	const dir = () => agentsDir(env);
	const findBy = (agents: OwnAgent[], key: string) => agents.find((item) => item.slug === slugify(key) || item.name.toLowerCase() === String(key).trim().toLowerCase());
	return [
		{
			name: "agente_criar",
			label: "agente_criar",
			description: "Create one of the user's own Pink agents (name, what it is for, AI model, instructions). Only when the user asked for it. The user sees it and approves before it is saved; never overwrites. model must be one of the available models as provider/id.",
			parameters: Type.Object({
				name: Type.String({ description: `short name, up to ${MAX_NAME} characters, e.g. QA` }),
				purpose: Type.String({ description: `one line: what it is for, up to ${MAX_PURPOSE} characters (the lead reads this to decide who to call)` }),
				model: Type.String({ description: "provider/id of an available model, e.g. openai-codex/gpt-6.1" }),
				instructions: Type.Optional(Type.String({ description: "the agent's rules and way of working (markdown); no secrets" })),
				fallback: Type.Optional(Type.Array(Type.String(), { description: "backup models in order (provider/id, available), used when the main model fails" })),
				skills: Type.Optional(Type.Array(Type.String(), { description: `names of skills already installed in Pink that this agent must always follow (up to ${MAX_SKILLS})` })),
			}),
			async execute(_id: string, params: any, _signal?: AbortSignal, _onUpdate?: any, ctx?: any) {
				const available = (ctx?.modelRegistry?.getAvailable?.() ?? []).map(modelRef).filter(Boolean);
				if (!available.includes(params?.model)) return reply(`Modelo indisponível: ${params?.model}. Use um destes: ${available.slice(0, 40).join(", ")}`, true);
				const fallback = [...new Set<string>(Array.isArray(params?.fallback) ? params.fallback : [])].filter((ref) => ref !== params.model).slice(0, 5);
				const missing = fallback.filter((ref) => !available.includes(ref));
				if (missing.length) return reply(`Reserva indisponível: ${missing.join(", ")}. Use um destes: ${available.slice(0, 40).join(", ")}`, true);
				const error = validateAgent({ name: params?.name, purpose: params?.purpose, model: params?.model }, listOwnAgents(dir()).map((item) => item.slug));
				if (error) return reply(error, true);
				const installed = installedSkills(commands()).map((item) => item.name);
				const skills = [...new Set<string>((Array.isArray(params?.skills) ? params.skills : []).map((item: any) => String(item).trim().toLowerCase()))].slice(0, MAX_SKILLS);
				const unknown = skills.filter((name) => !installed.includes(name));
				if (unknown.length) return reply(`Skill não instalada no Pink: ${unknown.join(", ")}. Instaladas: ${installed.slice(0, 40).join(", ") || "nenhuma"}`, true);
				const instructions = String(params?.instructions ?? "").trim();
				if (instructions.length > MAX_BODY || looksSecret(instructions)) return reply(t(`✗ Instruções com segredo ou acima de ${MAX_BODY} caracteres.`, `✗ Instrucciones con secreto o de más de ${MAX_BODY} caracteres.`, `✗ Instructions with a secret or over ${MAX_BODY} characters.`), true);
				if (!ctx?.hasUI || typeof ctx?.ui?.confirm !== "function") return reply(noScreen, true);
				const ok = await ctx.ui.confirm(t("Criar este agente?", "¿Crear este agente?", "Create this agent?"), `${params.name}\n${t("Para que serve", "Para qué sirve", "What it is for")}: ${params.purpose}\n${t("Modelo", "Modelo", "Model")}: ${params.model}${fallback.length ? `\n${t("Reserva", "Reserva", "Backup")}: ${fallback.join(" → ")}` : ""}${skills.length ? `\nSkills: ${skills.join(", ")}` : ""}${instructions ? `\n\n${instructions.slice(0, 1500)}${instructions.length > 1500 ? "\n…" : ""}` : ""}`);
				if (!ok) return reply("A pessoa não aprovou: nada foi criado. Pergunte o que mudar.");
				const saved = saveOwnAgent({ name: params.name, purpose: params.purpose, model: params.model }, dir());
				if (!saved.ok) return reply(saved.error, true);
				if (fallback.length) setField(saved.agent.file, "fallback", fallback.join(", "));
				if (skills.length) setField(saved.agent.file, "skills", skills.join(", "));
				if (instructions) {
					const failed = setInstructions(saved.agent.file, instructions);
					if (failed) return reply(`Agente criado, mas as instruções não foram gravadas: ${failed}`, true);
				}
				return reply(`Agente ${saved.agent.name} criado (${saved.agent.file}). A pessoa conversa com ele em MEUS AGENTES ou /meus-agentes abrir ${saved.agent.slug}.`);
			},
		},
		{
			name: "equipe_criar",
			label: "equipe_criar",
			description: "Create a team of the user's own Pink agents: one lead that receives requests and calls the members. Only when the user asked for it; the agents must already exist (create them first with agente_criar). The user approves before it is saved.",
			parameters: Type.Object({
				name: Type.String({ description: "team name, e.g. Site" }),
				lead: Type.String({ description: "name of the agent that leads" }),
				members: Type.Array(Type.String(), { description: "names of the member agents (not the lead)" }),
			}),
			async execute(_id: string, params: any, _signal?: AbortSignal, _onUpdate?: any, ctx?: any) {
				const agents = listOwnAgents(dir());
				const lead = findBy(agents, params?.lead ?? "");
				const members = (Array.isArray(params?.members) ? params.members : []).map((item: string) => findBy(agents, item));
				const missing = [params?.lead, ...(params?.members ?? [])].filter((item: string, index: number) => !(index === 0 ? lead : members[index - 1]));
				if (missing.length) return reply(`Agentes que não existem: ${missing.join(", ")}. Existentes: ${agents.map((item) => item.name).join(", ") || "nenhum"}.`, true);
				if (!ctx?.hasUI || typeof ctx?.ui?.confirm !== "function") return reply(noScreen, true);
				const ok = await ctx.ui.confirm(t("Criar esta equipe?", "¿Crear este equipo?", "Create this team?"), `${params.name}\n${t("Líder", "Líder", "Lead")}: ${lead!.name}\n${t("Membros", "Miembros", "Members")}: ${members.map((item: OwnAgent) => item.name).join(", ")}`);
				if (!ok) return reply("A pessoa não aprovou: nada foi criado.");
				const error = saveTeam({ name: params.name, lead: lead!.slug, members: members.map((item: OwnAgent) => item.slug) }, agents, teamsFile(env));
				return error ? reply(error, true) : reply(`Equipe ${params.name} criada. A pessoa conversa com o líder clicando nela em MEUS AGENTES.`);
			},
		},
	];
}

// memória própria de cada agente (owner 2026-11-29, como no OpenBot): fora de agents/ para o subagente não ler a pasta
export const agentMemoryDir = (slug: string, env = process.env) => path.join(agentDir(env), "agent-memory", slug);

// troca só as instruções (o corpo), mantendo o cabeçalho; gravação atômica para não deixar o agente pela metade
export function setInstructions(file: string, body: string): string | undefined {
	const text = String(body ?? "").trim();
	if (text.length > MAX_BODY) return t(`✗ Instruções com no máximo ${MAX_BODY} caracteres.`, `✗ Instrucciones de hasta ${MAX_BODY} caracteres.`, `✗ Instructions up to ${MAX_BODY} characters.`);
	if (looksSecret(text)) return t("✗ Isso parece uma senha ou chave. Não guarde segredos no agente.", "✗ Eso parece una contraseña o clave. No guardes secretos en el agente.", "✗ That looks like a password or key. Don't store secrets in the agent.");
	const current = fs.readFileSync(file, "utf8");
	const head = /^(﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?)/.exec(current)?.[1];
	if (!head) return t("✗ O arquivo do agente está sem cabeçalho.", "✗ El archivo del agente no tiene encabezado.", "✗ The agent file has no header.");
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, `${head.endsWith("\n") ? head : `${head}\n`}${text}\n`, "utf8");
	fs.renameSync(temp, file);
	return undefined;
}

// "opencode/beam-free" -> provider "opencode", id "beam-free"; o id pode ter barra (openrouter), o provedor não
export const splitModel = (ref?: string) => {
	const at = String(ref ?? "").indexOf("/");
	return at > 0 ? { provider: ref!.slice(0, at), id: ref!.slice(at + 1) } : undefined;
};
export const modelRef = (model: any) => (model?.provider && model?.id ? `${model.provider}/${model.id}` : "");

// a sessão é do agente quando tem a marca (a última vale)
export function boundAgent(entries: any[] = []): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry?.type === "custom" && entry.customType === ENTRY && typeof entry.data?.slug === "string") return entry.data.slug;
	}
	return undefined;
}

// soma ao prompt do sistema, nunca o troca: as regras do Pink, o AGENTS.md e a memória continuam valendo
// sessão principal: quem são os agentes da pessoa e como falar com vários (owner 2026-12-03: o modelo dizia "não dá broadcast")
export function ownAgentsPrompt(agents: Pick<OwnAgent, "name" | "description">[]): string {
	if (!agents.length) return "";
	const list = agents.map((item) => `- ${item.name}: ${String(item.description).replace(/[<>]/g, "").replace(/\s+/g, " ").slice(0, 160)}`).join("\n");
	return `<meus-agentes>\n${t(
		"Agentes que a pessoa criou (chame com a ferramenta subagent, agent = o nome exato):",
		"Agentes que la persona creó (llámalos con la herramienta subagent, agent = el nombre exacto):",
		"Agents the person created (call them with the subagent tool, agent = the exact name):",
	)}\n${list}\n${t(
		"Para falar com vários de uma vez (\"todos\", \"a equipe\"), use o modo paralelo da subagent (tasks), até 8 por chamada; com mais, faça outra chamada. Nunca diga que não é possível.",
		"Para hablar con varios a la vez (\"todos\", \"el equipo\"), usa el modo paralelo de subagent (tasks), hasta 8 por llamada; con más, haz otra llamada. Nunca digas que no es posible.",
		"To reach several at once (\"all\", \"the team\"), use the subagent parallel mode (tasks), up to 8 per call; for more, make another call. Never say it is not possible.",
	)}\n</meus-agentes>`;
}

export function agentPrompt(systemPrompt: string, agent: Pick<OwnAgent, "name" | "description" | "body">, skills = ""): string {
	const head = t(`Nesta conversa você atua como o agente "${agent.name}", criado pela pessoa. Para que serve: ${agent.description}`, `En esta conversación actúas como el agente "${agent.name}", creado por la persona. Para qué sirve: ${agent.description}`, `In this conversation you act as the agent "${agent.name}", created by the user. What it is for: ${agent.description}`);
	// nada (cabeçalho ou corpo) fecha o bloco antes da hora, e o corpo não passa de MAX_BODY a cada pedido (Phaedra: LL-02 e LL-07)
	const safe = (text: string) => text.replace(/<\/?meu-agente/gi, (tag) => tag.replace("<", "‹"));
	const body = safe(agent.body);
	const cut = body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}\n[…]` : body;
	return `${systemPrompt}\n\n<meu-agente>\n${safe(head)}\n\n${cut}\n</meu-agente>${skills ? `\n\n${skills}` : ""}`;
}

// janela "Novo agente" no centro da tela (Renoir): Nome, Para que serve, Modelo de IA; tab/enter avançam, no modelo setas e
// busca escolhem, ctrl+enter (ou ctrl+s, em terminal sem ctrl+enter) cria; enter no modelo já escolhido também cria
export function agentForm(tui: any, theme: any, models: string[], done: (value: any) => void, save: (input: any) => { ok: boolean; error?: string; agent?: OwnAgent }) {
	const style = (text: string) => theme.fg("dim", text);
	const name = new tui.Input({ placeholder: t("ex.: Revisor", "ej.: Revisor", "e.g. Reviewer"), placeholderStyle: style });
	const purpose = new tui.Input({ placeholder: t("ex.: revisar o código antes do commit", "ej.: revisar el código antes del commit", "e.g. review the code before committing"), placeholderStyle: style });
	const search = new tui.Input({ placeholder: t("digite para buscar", "escribe para buscar", "type to search"), placeholderStyle: style });
	const listStyle = { selectedPrefix: (s: string) => theme.fg("accent", s), selectedText: (s: string) => theme.fg("accent", s), description: (s: string) => theme.fg("muted", s), scrollInfo: (s: string) => theme.fg("dim", s), noMatch: (s: string) => theme.fg("warning", s) };
	const items = models.map((value) => ({ value, label: value }));
	let list: any;
	const build = () => {
		const query = search.getValue().trim();
		list = new tui.SelectList(query ? tui.fuzzyFilter(items, query, (item: any) => item.label) : items, 5, listStyle);
	};
	build();
	const fields = [name, purpose, search];
	let focus = 0;
	let chosen = "";
	let error = "";
	const setFocus = (index: number) => {
		focus = (index + fields.length) % fields.length;
		fields.forEach((field, i) => { field.focused = i === focus; });
	};
	setFocus(0);
	const submit = () => {
		const model = chosen || (focus === 2 ? list.getSelectedItem()?.value : "") || "";
		const result = save({ name: name.getValue(), purpose: purpose.getValue(), model });
		if (result.ok) return done(result.agent);
		error = result.error ?? "";
	};
	const label = (text: string, index: number) => (index === focus ? theme.fg("accent", `› ${text}`) : theme.fg("muted", `  ${text}`));
	return {
		get focused() {
			return fields[focus].focused;
		},
		set focused(value: boolean) {
			fields[focus].focused = value;
		},
		render(width: number) {
			const inner = Math.max(20, width - 4);
			const box = (line = "") => `${theme.fg("accent", "│")} ${line}${" ".repeat(Math.max(0, inner - tui.visibleWidth(line)))} ${theme.fg("accent", "│")}`;
			const title = t("Novo agente", "Nuevo agente", "New agent");
			const esc = t("esc cancela", "esc cancela", "esc cancels");
			const lines = [box(`${theme.bold(title)}${" ".repeat(Math.max(1, inner - tui.visibleWidth(title) - tui.visibleWidth(esc)))}${theme.fg("dim", esc)}`), box()];
			lines.push(box(label(t("Nome", "Nombre", "Name"), 0)), ...name.render(inner).map((line: string) => box(`  ${line}`)));
			lines.push(box(label(t("Para que serve", "Para qué sirve", "What it is for"), 1)), ...purpose.render(inner).map((line: string) => box(`  ${line}`)));
			const picked = chosen ? theme.fg("text", ` ${chosen}`) : "";
			lines.push(box(`${label(t("Modelo de IA", "Modelo de IA", "AI model"), 2)}${picked}`));
			if (focus === 2) {
				lines.push(...search.render(inner).map((line: string) => box(`  ${line}`)));
				lines.push(...(models.length ? list.render(inner - 2) : [theme.fg("warning", t("Nenhum modelo com acesso. Use /login primeiro.", "Ningún modelo con acceso. Usa /login primero.", "No model with access. Use /login first."))]).map((line: string) => box(`  ${line}`)));
			}
			lines.push(box());
			if (error) lines.push(box(theme.fg("error", error)));
			lines.push(box(theme.fg("dim", t("tab próximo · enter no modelo escolhe · ctrl+enter cria", "tab siguiente · enter en el modelo elige · ctrl+enter crea", "tab next · enter on model picks · ctrl+enter creates"))));
			const rule = theme.fg("accent", "─".repeat(inner + 2));
			return [theme.fg("accent", "╭") + rule + theme.fg("accent", "╮"), ...lines, theme.fg("accent", "╰") + rule + theme.fg("accent", "╯")];
		},
		invalidate() {
			fields.forEach((field) => field.invalidate?.());
			list.invalidate?.();
		},
		handleInput(data: string) {
			if (tui.matchesKey(data, "escape")) return done(undefined);
			if (tui.matchesKey(data, "ctrl+enter") || tui.matchesKey(data, "ctrl+s")) return submit();
			if (tui.matchesKey(data, "shift+tab")) return setFocus(focus - 1);
			if (tui.matchesKey(data, "tab")) return setFocus(focus + 1);
			if (focus === 2) {
				if (tui.matchesKey(data, "up") || tui.matchesKey(data, "down")) return list.handleInput(data);
				if (tui.matchesKey(data, "enter")) {
					const value = list.getSelectedItem()?.value;
					if (value && value !== chosen) chosen = value;
					else if (chosen) submit();
					return;
				}
				const before = search.getValue();
				search.handleInput(data);
				if (search.getValue() !== before) build();
				return;
			}
			if (tui.matchesKey(data, "enter")) return setFocus(focus + 1);
			error = "";
			fields[focus].handleInput(data);
		},
	};
}

export default function (pink: any) {
	// a lateral (pink-ui) pede a lista a cada desenho: relê a pasta no máximo a cada 2 s
	let cache: { at: number; list: OwnAgent[] } = { at: 0, list: [] };
	const own = () => {
		if (Date.now() - cache.at > 2000) cache = { at: Date.now(), list: listOwnAgents() };
		return cache.list;
	};
	// a lateral mostra as equipes (◆) antes dos agentes; abrir uma equipe conversa com o líder
	globalThis.__pinkOwnAgents = () => {
		const agents = own();
		const teams = Object.entries(readTeams()).map(([slug, team]) => {
			const lead = agents.find((item) => item.slug === team.lead);
			return { slug: `equipe:${slug}`, name: team.name, description: t(`equipe · líder ${lead?.name ?? team.lead}`, `equipo · líder ${lead?.name ?? team.lead}`, `team · lead ${lead?.name ?? team.lead}`), model: lead?.model, color: lead?.color ?? COLOR_NAMES[0], team: true };
		});
		return [...teams, ...agents];
	};
	const fresh = () => {
		cache.at = 0;
		return own();
	};
	// pink-memory pergunta: sessão de um agente usa a memória dele
	globalThis.__pinkAgentMemory = (ctx: any) => {
		const slug = boundAgent(ctx?.sessionManager?.getBranch?.() ?? []);
		const agent = slug ? own().find((item) => item.slug === slug) : undefined;
		return agent ? { dir: agentMemoryDir(agent.slug), name: agent.name } : undefined;
	};

	// editor de várias linhas do Pink: as regras do agente (ex.: "escreva os cenários em Gherkin")
	const edit = async (ctx: any, agent: OwnAgent) => {
		const body = await ctx.ui?.editor?.(t(`Instruções de ${agent.name} (regras, jeito de trabalhar). Salve para gravar; esc mantém como está.`, `Instrucciones de ${agent.name} (reglas, forma de trabajar). Guarda para grabar; esc lo deja como está.`, `${agent.name}'s instructions (rules, way of working). Save to keep; esc leaves it as is.`), agent.body);
		if (body === undefined || body.trim() === agent.body.trim()) return;
		const error = setInstructions(agent.file, body);
		fresh();
		ctx.ui?.notify?.(error ?? t(`Instruções de ${agent.name} gravadas. Valem a partir da próxima mensagem.`, `Instrucciones de ${agent.name} guardadas. Valen desde el próximo mensaje.`, `${agent.name}'s instructions saved. They apply from the next message.`), error ? "warning" : "info");
	};

	const available = (ctx: any) => (ctx.modelRegistry?.getAvailable?.() ?? []).map(modelRef).filter(Boolean);
	const findModel = (ctx: any, ref?: string) => {
		const parts = splitModel(ref);
		return parts ? ctx.modelRegistry?.find?.(parts.provider, parts.id) : undefined;
	};

	const create = async (ctx: any) => {
		if (typeof ctx.ui?.custom !== "function" || (ctx.mode && ctx.mode !== "tui")) return void ctx.ui?.notify?.(t("Criar agente precisa da tela do Pink.", "Crear un agente necesita la pantalla de Pink.", "Creating an agent needs Pink's screen."), "warning");
		const tui = await import("@earendil-works/pi-tui");
		const models = available(ctx);
		const agent = await ctx.ui.custom((_screen: any, theme: any, _keys: any, done: (value: any) => void) => agentForm(tui, theme, models, done, (input) => saveOwnAgent(input)), { overlay: true, overlayOptions: { anchor: "center", width: 64, maxHeight: "90%" } });
		if (!agent) return;
		fresh();
		await edit(ctx, agent); // as regras logo depois de criar; esc pula
		ctx.ui.notify?.(t(`Agente ${agent.name} criado. Clique nele em MEUS AGENTES ou use /meus-agentes abrir ${agent.slug}.`, `Agente ${agent.name} creado. Haz clic en él en MIS AGENTES o usa /meus-agentes abrir ${agent.slug}.`, `Agent ${agent.name} created. Click it under MY AGENTS or use /meus-agentes abrir ${agent.slug}.`), "info");
	};

	// "equipe:x" vira o líder com a marca da equipe; devolve a mensagem de erro quando não acha
	const resolve = (slug: string): { agent: OwnAgent; teamSlug?: string; title: string } | string => {
		let teamSlug: string | undefined;
		let title: string | undefined;
		if (slug.startsWith("equipe:")) {
			teamSlug = slug.slice(7);
			const team = readTeams()[teamSlug];
			if (!team) return t(`Não achei a equipe "${teamSlug}".`, `No encontré el equipo "${teamSlug}".`, `Team "${teamSlug}" not found.`);
			slug = team.lead;
			title = t(`Equipe ${team.name}`, `Equipo ${team.name}`, `Team ${team.name}`);
		}
		const agent = fresh().find((item) => item.slug === slug);
		if (!agent) return t(`Não achei o agente "${slug}".`, `No encontré el agente "${slug}".`, `Agent "${slug}" not found.`);
		return { agent, teamSlug, title: title ?? agent.name };
	};
	const entryFor = (found: { agent: OwnAgent; teamSlug?: string }) => (found.teamSlug ? { slug: found.agent.slug, team: found.teamSlug } : { slug: found.agent.slug });

	const open = async (ctx: any, slug: string) => {
		const found = resolve(slug);
		if (typeof found === "string") return void ctx.ui?.notify?.(found, "warning");
		// dentro do mux: a conversa abre numa sessão nova na lista da esquerda e a atual fica onde está (owner 2026-11-29)
		if (process.env.PINK_MUX_CHILD === "1" && process.stdout.isTTY) {
			const from = ownerOf(ctx);
			process.stdout.write(`\x1b]9;pink-open-agent=${slug}${from ? `;owner=${Buffer.from(from).toString("base64url")}` : ""}\x07`);
			return void ctx.ui?.notify?.(t(`Abrindo ${found.title} numa sessão ao lado (lista da esquerda).`, `Abriendo ${found.title} en una sesión al lado (lista de la izquierda).`, `Opening ${found.title} in a new session (left list).`), "info");
		}
		const { agent, teamSlug } = found;
		const title = found.title;
		const owner = ownerOf(ctx);
		await ctx.newSession({
			setup: async (manager: any) => {
				manager.appendCustomEntry?.(ENTRY, { ...entryFor(found), ...(owner ? { owner } : {}) });
				manager.appendSessionInfo?.(title);
			},
			// o session_start da sessão nova roda antes do setup (Argus): o modelo entra aqui, pelo pink da extensão
			// recarregada nela (o deste módulo é da sessão que saiu)
			withSession: async (next: any) => {
				await applyAgentModel(next, agent, (target: any) => globalThis.__pinkSetOwnModel?.(target));
				if (owner) (globalThis as any).__pinkStartWork?.(next, owner, agent.name);
			},
		});
	};

	// o modelo do agente, ou o primeiro da reserva que o Pink tem (owner 2026-11-29: os agentes pediam modelos opencode/…
	// sem login do Zen e rodavam calados no modelo principal); fora o modelo dele, sempre avisa em qual seguiu
	const applyAgentModel = async (ctx: any, agent: OwnAgent, set: (target: any) => any) => {
		if (!agent?.model) return;
		// modelo do opencode (Zen): a conversa vai pelo opencode, com a reserva lá (pink-agente)
		if (/^(opencode|claude|codex)\//.test(agent.model) && (await (globalThis as any).__pinkAgentPersona?.(ctx, { name: agent.name, model: agent.model, fallback: agent.fallback, body: `${agent.body}${agent.skills?.length ? `\n\n${skillsFor(agent, ctx)}` : ""}` }))) return agent.model;
		for (const ref of [agent.model, ...(agent.fallback ?? [])]) {
			const target = findModel(ctx, ref);
			if (!target) continue;
			if (modelRef(ctx.model) !== modelRef(target) && (await set(target)) === false) continue; // sem login: o próximo
			if (ref !== agent.model) ctx.ui?.notify?.(t(`O modelo ${agent.model} de ${agent.name} não está no Pink (falta /login ou saiu do catálogo): seguindo na reserva ${ref}.`, `El modelo ${agent.model} de ${agent.name} no está en Pink (falta /login o salió del catálogo): sigue con la reserva ${ref}.`, `${agent.name}'s model ${agent.model} is not in Pink (missing /login or gone from the catalog): going on with backup ${ref}.`), "warning");
			return ref;
		}
		const current = modelRef(ctx.model) || t("o modelo atual", "el modelo actual", "the current model");
		ctx.ui?.notify?.(t(`Nem o modelo ${agent.model} de ${agent.name} nem a reserva dele estão no Pink (falta /login ou saíram do catálogo): a conversa usa ${current}.`, `Ni el modelo ${agent.model} de ${agent.name} ni su reserva están en Pink (falta /login o salieron del catálogo): la conversación usa ${current}.`, `Neither ${agent.name}'s model ${agent.model} nor its backup is in Pink (missing /login or gone from the catalog): the conversation uses ${current}.`), "warning");
		return undefined;
	};

	// a instância carregada por último é a da sessão ativa
	globalThis.__pinkSetOwnModel = (model: any) => pink.setModel?.(model);
	// troca de modelo que a pessoa aprovou depois de o modelo e a reserva falharem (pink-external-agents, suggestModel)
	(globalThis as any).__pinkAgentModelSwap = (name: string, ref: string) => {
		const agent = own().find((item) => item.name.toLowerCase() === String(name).toLowerCase());
		if (agent && /^[\w.:/-]+$/.test(ref)) setField(agent.file, "model", ref); // sem barra: apelido do claude (opus, sonnet)
	};

	// de quem é esta sessão: a principal que a abriu; numa principal, ela mesma
	const ownerOf = (ctx: any): string | undefined => boundOwner(ctx?.sessionManager?.getBranch?.()) ?? ctx?.sessionManager?.getSessionFile?.();
	let watching: any;
	const stopWork = () => clearInterval(watching);
	const startWork = (ctx: any, owner: string, name: string) => {
		stopWork();
		let seen = "";
		const tick = () => {
			try {
				if (ctx.isIdle?.() === false) return; // no meio de uma resposta entraria como direção: espera acabar
				const files = workFiles(owner);
				const stamp = files.map((file) => `${file}:${fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0}`).join("|");
				if (stamp === seen) return;
				seen = stamp;
				const have = new Set((ctx.sessionManager?.getBranch?.() ?? []).filter((entry: any) => entry?.customType === WORK).map((entry: any) => entry.details?.key));
				for (const file of files) {
					if (!fs.existsSync(file)) continue;
					for (const item of agentWork(fs.readFileSync(file, "utf8"), name)) {
						if (have.has(item.key)) continue;
						have.add(item.key);
						pink.sendMessage?.({ customType: WORK, content: item.text, display: true, details: { key: item.key, agent: name } }, { triggerTurn: false });
					}
				}
			} catch {
				stopWork(); // sessão trocada (ctx velho): o session_start da nova liga de novo
			}
		};
		watching = setInterval(tick, 2000);
		watching.unref?.();
		tick();
	};
	(globalThis as any).__pinkStartWork = startWork;
	pink.on?.("session_shutdown", () => {
		stopWork();
		delete (globalThis as any).__pinkAgentClick;
	});

	// sessão aberta pelo mux a pedido de outra (PINK_OPEN_AGENT): nasce ligada ao agente; a variável vale uma vez só
	pink.on?.("session_start", async (event: any, ctx: any) => {
		// clique em MEUS AGENTES (pink-ui): no mux, abrir o agente só manda o sinal e acompanhar só abre uma janela, então
		// nenhum dos dois precisa esperar a resposta terminar (owner 2026-12-04: o clique não abria com a principal ocupada)
		// devolvem a promessa: ctx velho ("ctx is stale") rejeita e o pink-ui cai no comando, que usa o ctx atual (owner 2026-12-07:
		// o clique num agente trabalhando não abria nada, o erro sumia no void)
		(globalThis as any).__pinkAgentClick = {
			open: process.env.PINK_MUX_CHILD === "1" ? (slug: string) => open(ctx, slug) : undefined,
			watch: (id: string, index: number) => watch(ctx, id, index),
			watchIn: (other: any, id: string, index: number) => watch(other, id, index), // com o ctx de quem clicou
		};
		// membro chamado pelo líder (processo à parte): o --model dele pode não existir aqui; a reserva entra do mesmo jeito
		const member = process.env.PINK_SUBAGENT_AGENT?.toLowerCase();
		if (member && event?.reason === "startup") {
			const agent = own().find((item) => item.name.toLowerCase() === member);
			if (agent) await applyAgentModel(ctx, agent, (target: any) => pink.setModel?.(target));
		}
		const asked = process.env.PINK_OPEN_AGENT;
		// sessão de agente reaberta (Pink reaberto, /resume): o agente com modelo opencode/… volta a conversar pelo opencode
		if (!asked && !member && ["startup", "resume"].includes(event?.reason)) {
			const slug = boundAgent(ctx?.sessionManager?.getBranch?.() ?? []);
			const agent = slug ? own().find((item) => item.slug === slug) : undefined;
			if (/^(opencode|claude|codex)\//.test(agent?.model ?? "")) await applyAgentModel(ctx, agent, (target: any) => pink.setModel?.(target));
		}
		if (!asked || event?.reason !== "startup") {
			const branch = ctx?.sessionManager?.getBranch?.() ?? [];
			const owner = member ? undefined : boundOwner(branch);
			const agent = owner ? own().find((item) => item.slug === boundAgent(branch)) : undefined;
			if (owner && agent) startWork(ctx, owner, agent.name);
			else stopWork();
			return;
		}
		delete process.env.PINK_OPEN_AGENT;
		const owner = process.env.PINK_OPEN_OWNER;
		delete process.env.PINK_OPEN_OWNER;
		const found = resolve(asked);
		if (typeof found === "string") return void ctx.ui?.notify?.(found, "warning");
		pink.appendEntry?.(ENTRY, { ...entryFor(found), ...(owner ? { owner } : {}) });
		pink.setSessionName?.(found.title);
		await applyAgentModel(ctx, found.agent, (target: any) => pink.setModel?.(target));
		if (owner) startWork(ctx, owner, found.agent.name);
	});

	// subagente não tem tela para a pessoa aprovar
	if (!process.env.PINK_SUBAGENT) for (const tool of agentTools(process.env, () => pink.getCommands?.() ?? [])) pink.registerTool?.(tool);

	const rename = async (ctx: any, agent: OwnAgent) => {
		const name = (await ctx.ui?.input?.(t(`Novo nome de ${agent.name}`, `Nuevo nombre de ${agent.name}`, `New name for ${agent.name}`), agent.name))?.trim();
		if (!name || name === agent.name) return;
		const others = fresh().filter((item) => item.slug !== agent.slug);
		const error = validateAgent({ name, purpose: agent.description, model: agent.model ?? "-" }, others.map((item) => item.slug)) ?? (others.some((item) => item.name.toLowerCase() === name.toLowerCase()) ? t("✗ Já existe um agente com esse nome.", "✗ Ya existe un agente con ese nombre.", "✗ An agent with that name already exists.") : undefined);
		if (error) return void ctx.ui?.notify?.(error, "warning");
		setField(agent.file, "name", name);
		fresh();
		ctx.ui?.notify?.(t(`Agora se chama ${name}.`, `Ahora se llama ${name}.`, `Now called ${name}.`), "info");
	};
	const changeModel = async (ctx: any, agent: OwnAgent) => {
		const models = available(ctx);
		if (!models.length) return void ctx.ui?.notify?.(t("Nenhum modelo com acesso. Use /login primeiro.", "Ningún modelo con acceso. Usa /login primero.", "No model with access. Use /login first."), "warning");
		const model = await ctx.ui?.select?.(t(`Modelo de IA de ${agent.name} (hoje: ${agent.model ?? "—"})`, `Modelo de IA de ${agent.name} (hoy: ${agent.model ?? "—"})`, `${agent.name}'s AI model (now: ${agent.model ?? "—"})`), models);
		if (!model || model === agent.model) return;
		setField(agent.file, "model", model);
		fresh();
		ctx.ui?.notify?.(t(`${agent.name} agora usa ${model} nas próximas conversas.`, `${agent.name} ahora usa ${model} en las próximas conversaciones.`, `${agent.name} now uses ${model} in new conversations.`), "info");
	};
	// lista em ordem, escolhida um a um até "Pronto" (o mesmo jeito dos membros da equipe)
	const pickChain = async (ctx: any, title: string, current: string[], skip?: string) => {
		const models = available(ctx).filter((ref: string) => ref !== skip);
		if (!models.length) return void ctx.ui?.notify?.(t("Nenhum modelo com acesso. Use /login primeiro.", "Ningún modelo con acceso. Usa /login primero.", "No model with access. Use /login first."), "warning");
		const chain: string[] = [];
		const done = t("✓ Pronto", "✓ Listo", "✓ Done");
		const none = t("✗ Sem reserva", "✗ Sin reserva", "✗ No backup");
		for (;;) {
			const left = models.filter((ref: string) => !chain.includes(ref));
			const head = chain.length ? `${title}: ${chain.join(" → ")}` : `${title} (${t("hoje", "hoy", "now")}: ${current.join(" → ") || "—"})`;
			const pick = await ctx.ui?.select?.(head, [...(chain.length ? [done] : [none]), ...left]);
			if (!pick) return undefined;
			if (pick === none) return [];
			if (pick === done) return chain;
			chain.push(pick);
			if (!left.length || chain.length >= 5) return chain;
		}
	};
	const changeFallback = async (ctx: any, agent: OwnAgent) => {
		const chain = await pickChain(ctx, t(`Reserva de ${agent.name}`, `Reserva de ${agent.name}`, `${agent.name}'s backup`), agent.fallback ?? [], agent.model);
		if (!chain) return;
		setField(agent.file, "fallback", chain.join(", "));
		fresh();
		ctx.ui?.notify?.(chain.length ? t(`Se ${agent.model ?? "o modelo"} falhar, ${agent.name} segue em ${chain.join(" → ")}.`, `Si ${agent.model ?? "el modelo"} falla, ${agent.name} sigue en ${chain.join(" → ")}.`, `If ${agent.model ?? "the model"} fails, ${agent.name} goes on with ${chain.join(" → ")}.`) : t(`${agent.name} usa a reserva do Pink principal.`, `${agent.name} usa la reserva de Pink principal.`, `${agent.name} uses main Pink's backup.`), "info");
	};

	// skills do agente: escolhidas uma a uma entre as instaladas no Pink até "Pronto" (o mesmo jeito da reserva)
	const changeSkills = async (ctx: any, agent: OwnAgent) => {
		const installed = installedSkills(pink.getCommands?.() ?? []).map((item) => item.name);
		if (!installed.length) return void ctx.ui?.notify?.(t("Nenhuma skill instalada no Pink. Instale uma skill (pasta com SKILL.md em ~/.pink/agent/skills ou .pink/skills no projeto) e abra de novo.", "Ninguna skill instalada en Pink. Instala una skill (carpeta con SKILL.md en ~/.pink/agent/skills o .pink/skills en el proyecto) y vuelve a abrir.", "No skill installed in Pink. Install one (a folder with SKILL.md in ~/.pink/agent/skills or .pink/skills in the project) and open this again."), "warning");
		const chosen: string[] = [];
		const done = t("✓ Pronto", "✓ Listo", "✓ Done");
		const none = t("✗ Nenhuma skill", "✗ Ninguna skill", "✗ No skill");
		for (;;) {
			const left = installed.filter((name) => !chosen.includes(name));
			const head = chosen.length ? `${t("Skills", "Skills", "Skills")} ${agent.name}: ${chosen.join(", ")}` : `${t("Skills", "Skills", "Skills")} ${agent.name} (${t("hoje", "hoy", "now")}: ${(agent.skills ?? []).join(", ") || "—"})`;
			const pick = await ctx.ui?.select?.(head, [...(chosen.length ? [done] : [none]), ...left]);
			if (!pick) return;
			if (pick === none) break;
			if (pick === done) break;
			chosen.push(pick);
			if (!left.length || chosen.length >= MAX_SKILLS) break;
		}
		setField(agent.file, "skills", chosen.join(", "));
		fresh();
		ctx.ui?.notify?.(chosen.length ? t(`${agent.name} passa a seguir: ${chosen.join(", ")} (vale já na próxima mensagem).`, `${agent.name} pasa a seguir: ${chosen.join(", ")} (vale desde el próximo mensaje).`, `${agent.name} will now follow: ${chosen.join(", ")} (from the next message).`) : t(`${agent.name} sem skills próprias.`, `${agent.name} sin skills propias.`, `${agent.name} has no skills of its own.`), "info");
	};

	// a reserva de quem está respondendo: membro chamado pelo líder (processo à parte), sessão de um agente ou o Pink principal
	const agentFor = (ctx: any) => {
		const agents = own();
		const named = process.env.PINK_SUBAGENT_AGENT?.toLowerCase();
		const slug = named ? undefined : boundAgent(ctx?.sessionManager?.getBranch?.() ?? []);
		return named ? agents.find((item) => item.name.toLowerCase() === named) : slug ? agents.find((item) => item.slug === slug) : undefined;
	};
	const chainFor = (ctx: any) => {
		const agent = agentFor(ctx);
		return agent?.fallback?.length ? agent.fallback : readMainReserve();
	};
	let tried: string[] = [];
	let suggested = false;
	pink.on?.("before_agent_start", (event: any) => {
		if (event?.messageType === "user") (tried = []), (suggested = false); // pedido novo da pessoa: a lista recomeça
		return undefined;
	});
	pink.on?.("agent_before_settle", async (event: any, ctx: any) => {
		if (event?.outcome !== "error") return undefined;
		const failed = failedEntry(event.context);
		if (!failed) return undefined;
		const chain = chainFor(ctx);
		const from = modelRef(ctx?.model);
		if (from && !tried.includes(from)) tried.push(from);
		for (let ref = nextFallback(chain, tried); ref; ref = nextFallback(chain, tried)) {
			tried.push(ref);
			const target = findModel(ctx, ref);
			if (!target || (await pink.setModel?.(target)) === false) continue; // sem login: tenta o próximo
			ctx?.ui?.notify?.(t(`${from || "O modelo"} falhou (${failed.error.slice(0, 80)}) → seguiu em ${ref}`, `${from || "El modelo"} falló (${failed.error.slice(0, 80)}) → siguió en ${ref}`, `${from || "The model"} failed (${failed.error.slice(0, 80)}) → went on with ${ref}`), "warning");
			return { entries: [{ type: "context_edit", targetId: failed.id, replacement: null }], continue: true };
		}
		// agente com o modelo e a reserva esgotados (owner 2026-11-29: "sugestão de outro modelo para o usuário aprovar"):
		// um modelo logado ainda não tentado, só com o sim; o sim vira o modelo do agente. Pink principal: sem sugestão
		const agent = agentFor(ctx);
		if (!agent || suggested) return undefined; // uma pergunta por pedido: recusou ou a sugestão falhou, fica o erro
		if (agent.model && !tried.includes(agent.model)) tried.push(agent.model); // o configurado já foi tentado ao abrir
		const suggestion = ctx?.ui?.confirm ? available(ctx).find((ref: string) => !tried.includes(ref)) : undefined;
		if (!suggestion) return undefined;
		suggested = true;
		tried.push(suggestion);
		const ok = await ctx.ui.confirm(t(`Os modelos de ${agent.name} falharam`, `Los modelos de ${agent.name} fallaron`, `${agent.name}'s models failed`), t(`Tentados: ${tried.slice(0, -1).join(" → ")}\nÚltimo erro: ${failed.error.slice(0, 200)}\n\nTrocar ${agent.name} para ${suggestion}? O pedido segue nele, e ele passa a ser o modelo de ${agent.name}.`, `Probados: ${tried.slice(0, -1).join(" → ")}\nÚltimo error: ${failed.error.slice(0, 200)}\n\n¿Cambiar ${agent.name} a ${suggestion}? El pedido sigue en él, y pasa a ser el modelo de ${agent.name}.`, `Tried: ${tried.slice(0, -1).join(" → ")}\nLast error: ${failed.error.slice(0, 200)}\n\nSwitch ${agent.name} to ${suggestion}? The request goes on with it, and it becomes ${agent.name}'s model.`));
		const target = ok ? findModel(ctx, suggestion) : undefined;
		if (!target || (await pink.setModel?.(target)) === false) return undefined;
		setField(agent.file, "model", suggestion);
		return { entries: [{ type: "context_edit", targetId: failed.id, replacement: null }], continue: true };
	});

	pink.registerCommand?.("reserva", {
		description: t("Modelos reserva do Pink: se o modelo falhar (cota, limite, rede, login), segue no próximo", "Modelos de reserva de Pink: si el modelo falla (cuota, límite, red, login), sigue en el siguiente", "Pink's backup models: if the model fails (quota, limit, network, login), go on with the next"),
		handler: async (_args: string, ctx: any) => {
			const chain = await pickChain(ctx, t("Reserva do Pink", "Reserva de Pink", "Pink's backup"), readMainReserve());
			if (!chain) return;
			saveMainReserve(chain);
			ctx.ui?.notify?.(chain.length ? t(`Reserva: ${chain.join(" → ")}. Vale para o Pink e para os agentes sem reserva própria.`, `Reserva: ${chain.join(" → ")}. Vale para Pink y los agentes sin reserva propia.`, `Backup: ${chain.join(" → ")}. Applies to Pink and agents without their own.`) : t("Sem reserva.", "Sin reserva.", "No backup."), "info");
		},
	});

	const remove = async (ctx: any, agent: OwnAgent) => {
		const teams = readTeams();
		const { drop, trim } = deletePlan(agent.slug, teams);
		const extra = [drop.length ? t(`Equipes apagadas junto: ${drop.map((key) => teams[key].name).join(", ")}.`, `Equipos borrados también: ${drop.map((key) => teams[key].name).join(", ")}.`, `Teams deleted too: ${drop.map((key) => teams[key].name).join(", ")}.`) : "", trim.length ? t(`Sai das equipes: ${trim.map((key) => teams[key].name).join(", ")}.`, `Sale de los equipos: ${trim.map((key) => teams[key].name).join(", ")}.`, `Leaves the teams: ${trim.map((key) => teams[key].name).join(", ")}.`) : ""].filter(Boolean).join("\n");
		const ok = await ctx.ui?.confirm?.(t(`Apagar ${agent.name}?`, `¿Borrar ${agent.name}?`, `Delete ${agent.name}?`), `${t("Não dá para desfazer. A memória dele fica guardada.", "No se puede deshacer. Su memoria queda guardada.", "This can't be undone. Its memory is kept.")}${extra ? `\n${extra}` : ""}`);
		if (!ok) return;
		deleteAgent(agent.slug);
		fresh();
		ctx.ui?.notify?.(t(`${agent.name} apagado.`, `${agent.name} borrado.`, `${agent.name} deleted.`), "info");
	};

	// texto das skills marcadas no agente; a que sumiu avisa uma vez por pedido e o agente segue sem ela
	const skillsFor = (agent: OwnAgent, ctx: any): string => {
		// "missing" também junta a skill que não coube no limite de tamanho; o aviso diz as duas coisas
		const { text, missing } = skillsText(agent.skills ?? [], pink.getCommands?.() ?? []);
		if (missing.length) ctx?.ui?.notify?.(t(`${agent.name}: skill não carregada, ausente ou grande demais (${missing.join(", ")}). Instale a skill no Pink ou tire da lista em MEUS AGENTES › Skills do agente.`, `${agent.name}: skill no encontrada (${missing.join(", ")}). Instala la skill en Pink o quítala de la lista en MIS AGENTES › Skills del agente.`, `${agent.name}: skill not found (${missing.join(", ")}). Install the skill in Pink or remove it from the list in MY AGENTS › Agent skills.`), "warning");
		return text;
	};
	// instruções relidas a cada pedido: editar o arquivo vale na próxima mensagem
	pink.on?.("before_agent_start", (event: any, ctx: any) => {
		const branch = ctx.sessionManager?.getBranch?.() ?? [];
		const slug = boundAgent(branch);
		if (!slug) {
			if (process.env.PINK_SUBAGENT) {
				// membro chamado pelo líder não chama os outros, mas segue as skills marcadas nele (owner 2026-12-08)
				const named = process.env.PINK_SUBAGENT_AGENT?.toLowerCase();
				const member = named ? own().find((item) => item.name.toLowerCase() === named) : undefined;
				const loaded = member?.skills?.length ? skillsFor(member, ctx) : "";
				return loaded ? { systemPrompt: `${event.systemPrompt}\n\n${loaded}` } : undefined;
			}
			const extra = ownAgentsPrompt(own());
			return extra ? { systemPrompt: `${event.systemPrompt}\n\n${extra}` } : undefined;
		}
		const agents = fresh();
		const agent = agents.find((item) => item.slug === slug);
		if (!agent) return undefined;
		const team = readTeams()[boundTeam(branch) ?? ""];
		const prompt = agentPrompt(event.systemPrompt, agent, agent.skills?.length ? skillsFor(agent, ctx) : "");
		return { systemPrompt: team ? `${prompt}\n\n${teamPrompt(team, agents)}` : prompt };
	});

	// nova equipe pelo menu: nome, líder e membros (escolhidos um a um até "Pronto")
	const createTeam = async (ctx: any) => {
		const agents = fresh();
		if (agents.length < 2) return void ctx.ui?.notify?.(t("Crie pelo menos dois agentes antes: um líder e um membro.", "Crea al menos dos agentes antes: un líder y un miembro.", "Create at least two agents first: a lead and a member."), "warning");
		const name = (await ctx.ui?.input?.(t("Nome da equipe", "Nombre del equipo", "Team name"), t("ex.: Site", "ej.: Sitio", "e.g. Website")))?.trim();
		if (!name) return;
		const label = (item: OwnAgent) => `${item.name} · ${item.description}`;
		const leadChoice = await ctx.ui?.select?.(t("Quem lidera? (recebe o pedido e chama os outros)", "¿Quién lidera? (recibe el pedido y llama a los demás)", "Who leads? (gets the request and calls the others)"), agents.map(label));
		const lead = agents.find((item) => label(item) === leadChoice);
		if (!lead) return;
		const members: string[] = [];
		const done = t("✓ Pronto", "✓ Listo", "✓ Done");
		for (;;) {
			const left = agents.filter((item) => item.slug !== lead.slug && !members.includes(item.slug));
			if (!left.length) break;
			const pick = await ctx.ui?.select?.(t(`Membros (${members.length} escolhidos)`, `Miembros (${members.length} elegidos)`, `Members (${members.length} chosen)`), [...(members.length ? [done] : []), ...left.map(label)]);
			if (!pick) return;
			if (pick === done) break;
			const member = left.find((item) => label(item) === pick);
			if (member) members.push(member.slug);
		}
		const error = saveTeam({ name, lead: lead.slug, members }, agents);
		ctx.ui?.notify?.(error ?? t(`Equipe ${name} criada. Clique nela em MEUS AGENTES para conversar com o líder.`, `Equipo ${name} creado. Haz clic en él en MIS AGENTES para hablar con el líder.`, `Team ${name} created. Click it under MY AGENTS to talk to the lead.`), error ? "warning" : "info");
	};

	// janela ao vivo de um subagente: atualiza sozinha; esc volta à conversa (nada muda de sessão)
	const watch = async (ctx: any, id: string, index: number) => {
		if (typeof ctx.ui?.custom !== "function" || (ctx.mode && ctx.mode !== "tui")) return false;
		await ctx.ui.custom((screen: any, theme: any, _keys: any, done: (value: any) => void) => {
			const started = Date.now();
			const timer = setInterval(() => screen?.requestRender?.(), 500);
			timer.unref?.();
			let last: any;
			return {
				render(width: number) {
					const result = globalThis.__pinkSubagentLive?.(id, index) ?? last;
					if (result) last = result;
					const inner = Math.max(20, width - 4);
					const fitLine = (text: string) => (text.length > inner ? `${text.slice(0, inner - 1)}…` : text);
					const head = `${theme.bold?.(theme.fg("text", String(result?.agent ?? t("subagente", "subagente", "subagent")))) ?? result?.agent}  ${theme.fg("muted", fitLine(String(result?.task ?? "").replace(/\s+/g, " ")).slice(0, Math.max(0, inner - 20)))}`;
					const ended = !globalThis.__pinkSubagentLive?.(id, index);
					const steps = liveSteps(result);
					const height = Math.max(6, Math.floor((process.stdout.rows || 30) * 0.7) - 5);
					const body = steps.length ? steps.slice(-height).map((line) => (line.startsWith("→") ? theme.fg("muted", fitLine(line)) : theme.fg("text", fitLine(line)))) : [theme.fg("dim", t("esperando o primeiro passo…", "esperando el primer paso…", "waiting for the first step…"))];
					const state = ended ? theme.fg("success", t("✓ terminou", "✓ terminó", "✓ done")) : theme.fg("accent", `${Math.round((Date.now() - started) / 1000)}s`);
					return [head, theme.fg("borderMuted", "─".repeat(inner)), ...body, theme.fg("borderMuted", "─".repeat(inner)), `${state}${theme.fg("dim", t("  ·  esc volta à conversa", "  ·  esc vuelve a la conversación", "  ·  esc back to the conversation"))}`];
				},
				invalidate() {},
				handleInput(data: string) {
					if (data === "\x1b" || data === "q" || data === "\r") {
						clearInterval(timer);
						done(undefined);
					}
				},
				dispose() {
					clearInterval(timer);
				},
			};
		}, { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: "80%" } });
	};

	pink.registerCommand?.("acompanhar", {
		description: t("Vê ao vivo o que um subagente está fazendo; esc volta à conversa", "Ve en vivo lo que hace un subagente; esc vuelve a la conversación", "Watch live what a subagent is doing; esc goes back to the conversation"),
		handler: async (args: string, ctx: any) => {
			const [id, index] = String(args ?? "").trim().split(/\s+/);
			if (id && index !== undefined) {
				if ((await watch(ctx, id, Number(index))) === false) ctx.ui?.notify?.(t("Não deu para abrir a janela do subagente nesta tela.", "No se pudo abrir la ventana del subagente en esta pantalla.", "Could not open the subagent window on this screen."), "warning");
				return;
			}
			const running = globalThis.__pinkSubagentRunning?.() ?? [];
			if (!running.length) return void ctx.ui?.notify?.(t("Nenhum subagente trabalhando agora.", "Ningún subagente trabajando ahora.", "No subagent is working right now."), "info");
			const labels = running.map((item: any) => `${item.agent} · ${String(item.task ?? "").replace(/\s+/g, " ").slice(0, 60)}`);
			const choice = labels.length === 1 ? labels[0] : await ctx.ui?.select?.(t("Acompanhar", "Seguir", "Watch"), labels);
			const item = running[labels.indexOf(choice)];
			if (item?.live) return watch(ctx, item.live.id, item.live.index);
		},
	});

	pink.registerCommand?.("meus-agentes", {
		description: t("Seus agentes: criar um novo ou conversar com um deles", "Tus agentes: crear uno nuevo o conversar con uno", "Your agents: create a new one or talk to one"),
		getArgumentCompletions: (prefix: string) => {
			const options = [{ value: "novo", label: "novo" }, ...own().flatMap((item) => [{ value: `abrir ${item.slug}`, label: `abrir ${item.slug}`, description: item.description }, { value: `editar ${item.slug}`, label: `editar ${item.slug}`, description: t("instruções", "instrucciones", "instructions") }])];
			return options.filter((item) => item.value.startsWith(prefix.trim()));
		},
		handler: async (args: string, ctx: any) => {
			const [verb, ...rest] = String(args ?? "").trim().split(/\s+/);
			if (verb === "novo") return create(ctx);
			if (verb === "equipe") return createTeam(ctx);
			if (verb === "abrir" && rest.length) return open(ctx, rest.join(" "));
			if (verb === "editar" && rest.length) {
				const agent = fresh().find((item) => item.slug === rest.join(" "));
				return agent ? edit(ctx, agent) : void ctx.ui?.notify?.(t(`Não achei o agente "${rest.join(" ")}".`, `No encontré el agente "${rest.join(" ")}".`, `Agent "${rest.join(" ")}" not found.`), "warning");
			}
			// sem argumento: menu (o caminho pelo teclado da seção da lateral)
			const agents = fresh();
			const teams = Object.entries(readTeams());
			const add = t("+ Adicionar agente", "+ Añadir agente", "+ Add agent");
			const addTeam = t("+ Nova equipe", "+ Nuevo equipo", "+ New team");
			const teamLabel = ([, team]: [string, Team]) => `◆ ${team.name} · ${t("equipe", "equipo", "team")}`;
			const choice = await ctx.ui?.select?.(t("Meus agentes", "Mis agentes", "My agents"), [...teams.map(teamLabel), ...agents.map((item) => `${item.name} · ${item.description}`), add, addTeam]);
			if (!choice) return;
			if (choice === add) return create(ctx);
			if (choice === addTeam) return createTeam(ctx);
			const team = teams.find((entry) => teamLabel(entry) === choice);
			if (team) {
				const lead = t("Conversar com o líder", "Hablar con el líder", "Talk to the lead");
				const drop = t("Apagar equipe", "Borrar equipo", "Delete team");
				const next = await ctx.ui?.select?.(team[1].name, [lead, drop]);
				if (next === lead) return open(ctx, `equipe:${team[0]}`);
				if (next === drop && (await ctx.ui?.confirm?.(t(`Apagar a equipe ${team[1].name}?`, `¿Borrar el equipo ${team[1].name}?`, `Delete team ${team[1].name}?`), t("Os agentes dela continuam existindo.", "Sus agentes siguen existiendo.", "Its agents keep existing.")))) {
					deleteTeam(team[0]);
					return void ctx.ui?.notify?.(t(`Equipe ${team[1].name} apagada.`, `Equipo ${team[1].name} borrado.`, `Team ${team[1].name} deleted.`), "info");
				}
				return;
			}
			const agent = agents.find((item) => choice.startsWith(`${item.name} · `));
			if (!agent) return;
			const talk = t("Conversar", "Conversar", "Talk");
			const rules = t("Editar instruções", "Editar instrucciones", "Edit instructions");
			const swap = t("Trocar o modelo de IA", "Cambiar el modelo de IA", "Change the AI model");
			const name = t("Renomear", "Renombrar", "Rename");
			const drop = t("Apagar", "Borrar", "Delete");
			const backup = t("Modelo reserva", "Modelo de reserva", "Backup model");
			const skills = t("Skills do agente", "Skills del agente", "Agent skills");
				const next = await ctx.ui?.select?.(agent.name, [talk, rules, skills, swap, backup, name, drop]);
				if (next === skills) return changeSkills(ctx, agent);
			if (next === backup) return changeFallback(ctx, agent);
			if (next === talk) return open(ctx, agent.slug);
			if (next === rules) return edit(ctx, agent);
			if (next === swap) return changeModel(ctx, agent);
			if (next === name) return rename(ctx, agent);
			if (next === drop) return remove(ctx, agent);
		},
	});
}
