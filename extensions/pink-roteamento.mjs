// Roteamento de subagentes (owner 2026-12-11): uma regra para a ferramenta subagent do Pink e para o pink_tarefa do MCP.
// Ordem: agente de MEUS AGENTES (~/.pink/agent/agents/*.md) -> persona do Thoth (só com o Thoth ligado) -> subagente comum.
// Nenhum nome de agente ou persona fixo aqui: quem decide são o nome pedido e os arquivos. JS puro, sem dependências
// (roda no MCP, que é um processo à parte, e é copiado para o pacote do subagente).
import { constants, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// instruções de um agente acima disso não cabem na linha de comando do Windows (--append-system-prompt): recusa, não corta
// shortcut: limite fixo de 8 KB; upgrade: passar as instruções por arquivo
export const BODY_MAX = 8 * 1024;

// -- MEUS AGENTES: lidos a cada chamada (mesma pasta que o Pink usa, PINK_CODING_AGENT_DIR com ~ expandido)
export const agentsDirFromEnv = (env = process.env) => {
	const dir = env.PINK_CODING_AGENT_DIR;
	const base = !dir ? path.join(os.homedir(), ".pink", "agent") : dir === "~" ? os.homedir() : /^~[\\/]/.test(dir) ? path.join(os.homedir(), dir.slice(2)) : dir;
	return path.join(base, "agents");
};
const norm = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const splitList = (text) => String(text ?? "").split(",").map((item) => item.trim()).filter(Boolean);
// modelo local (provedor que roda na máquina): nunca é o padrão automático; o frontmatter de um agente ainda manda
const LOCAL = /^(lmstudio|ollama|llamacpp|llama\.cpp|local)\//i;
const isRemote = (ref) => ref.includes("/") && !LOCAL.test(ref);

// valor entre aspas duplas é texto JSON (\" \\ \n): é o que criarReplica grava, então lê de volta igual
const valor = (raw) => {
	if (/^".*"$/.test(raw)) {
		try {
			return JSON.parse(raw);
		} catch {
			/* aspas soltas: vale o texto entre elas */
		}
		return raw.slice(1, -1);
	}
	return raw;
};

export function parseAgentMd(text) {
	const src = String(text).replace(/^﻿/, "");
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
	if (!match) return { body: src.trim() };
	const meta = {};
	// U+2028/U+2029 não são quebra para o regex do valor (o "." não casa): trata como quebra de linha
	for (const line of match[1].split(/\r?\n|\u2028|\u2029/)) {
		const kv = /^([a-z]+):\s*(.*)$/.exec(line.trim());
		if (kv) meta[kv[1]] = valor(kv[2].trim());
	}
	return { ...meta, body: src.slice(match[0].length).trim() };
}

// lista os agentes com nome e descrição; arquivo grande, ilegível ou sem cabeçalho fica de fora (como o Pink faz)
export function listAgents(dir = agentsDirFromEnv()) {
	let files = [];
	try {
		files = readdirSync(dir).filter((file) => file.toLowerCase().endsWith(".md")).sort();
	} catch {
		return [];
	}
	const out = [];
	for (const file of files) {
		try {
			const full = path.join(dir, file);
			if (statSync(full).size > 64 * 1024) continue;
			const parsed = parseAgentMd(readFileSync(full, "utf8"));
			if (!parsed.name || !parsed.description) continue;
			out.push({ slug: file.slice(0, -3), file: full, name: parsed.name, description: parsed.description, model: parsed.model ?? "", fallback: splitList(parsed.fallback), skills: splitList(parsed.skills), body: parsed.body });
		} catch {
			/* ilegível: segue sem ele */
		}
	}
	return out;
}

// nome do arquivo ou nome do agente, sem diferenciar maiúsculas nem acentos; a busca só compara, nunca monta caminho
export function findAgent(agents, query) {
	const wanted = norm(query);
	return agents.find((agent) => norm(agent.slug) === wanted || norm(agent.name) === wanted);
}

// sem agente: o primeiro do diretório com modelo remoto (nenhum nome fixo)
export function pickDefault(agents) {
	return agents.find((agent) => isRemote(agent.model));
}

// modelo padrão do Pink (settings.json: defaultProvider/defaultModel), só se for remoto; senão ""
export function padraoDoPink(dir = path.dirname(agentsDirFromEnv())) {
	try {
		const settings = JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8"));
		const ref = settings.defaultProvider && settings.defaultModel ? `${settings.defaultProvider}/${settings.defaultModel}` : "";
		return isRemote(ref) ? ref : "";
	} catch {
		return "";
	}
}

// modelo e reserva do subagente comum e da réplica: o agente remoto de MEUS AGENTES, senão o modelo padrão remoto do Pink
const baseDe = (agentes) => {
	const agente = pickDefault(agentes);
	if (agente) return { model: agente.model, fallback: agente.fallback };
	const ref = padraoDoPink();
	return ref ? { model: ref, fallback: [] } : undefined;
};

// -- persona do Thoth: ~/.claude/agents/thoth-<slug>.md (o thoth-client grava). O nome pedido vira slug; separador de
// caminho e ".." não passam do SLUG, então nunca se monta caminho fora da pasta
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
export function thothPersona(nome, home = os.homedir()) {
	const slug = norm(nome).replace(/^thoth-/, "").replace(/\s+/g, "-");
	if (!SLUG.test(slug)) return undefined;
	try {
		const file = path.join(home, ".claude", "agents", `thoth-${slug}.md`);
		if (statSync(file).size > 64 * 1024) return undefined;
		const parsed = parseAgentMd(readFileSync(file, "utf8"));
		if (!parsed.description) return undefined;
		return { slug, description: parsed.description, body: parsed.body };
	} catch {
		return undefined;
	}
}

// o Thoth está ligado quando há um MCP dele configurado no Pink e não desligado (a mesma regra do pink-ui: thothConfigured)
export function thothConectadoPadrao(agentDir = path.dirname(agentsDirFromEnv())) {
	try {
		const servers = JSON.parse(readFileSync(path.join(agentDir, "mcp.json"), "utf8")).mcpServers ?? {};
		return Object.keys(servers).some((name) => /thoth/i.test(name) && servers[name]?.disabled !== true);
	} catch {
		return false;
	}
}

// mesmo agente pelo nome do agente ou do arquivo, sem caixa nem acento (o agente de projeto ou embutido também conta)
export function mesmoAgente(agent, query) {
	const wanted = norm(query);
	return Boolean(wanted) && (norm(agent.name) === wanted || norm(path.basename(agent.filePath ?? agent.file ?? "", ".md")) === wanted); // listAgents devolve file
}

// todos os agentes que um nome resolve com a mesma regra do roteador (nome ou arquivo, sem caixa nem acento): o chamador confere se é um só
export function agentesQueResolvem(agents, query) {
	return agents.filter((agent) => mesmoAgente(agent, query) || norm(agent.slug) === norm(query));
}

// fonte: "pink" (MEUS AGENTES), "thoth" (persona, com o Thoth ligado) ou "comum" (sem persona). Só decide; quem roda é o chamador.
// aviso: o Thoth não respondeu ao checar; nesse caso segue como desligado.
export function resolveSubagent(nome, { agentes = [], persona = thothPersona, thothConectado = thothConectadoPadrao } = {}) {
	const pedido = String(nome ?? "").trim();
	// sem nome: o agente padrão de MEUS AGENTES inteiro (instruções, skills, modelo e reserva do frontmatter)
	const agente = pedido ? findAgent(agentes, pedido) : pickDefault(agentes);
	if (agente) return { fonte: "pink", agente };
	let thoth = false;
	let aviso;
	try {
		thoth = Boolean(thothConectado());
	} catch {
		aviso = "O Thoth não respondeu: segui sem a persona dele.";
	}
	const base = baseDe(agentes);
	const p = thoth && pedido ? persona(pedido) : undefined;
	if (p) return { fonte: "thoth", persona: p, agente: { name: p.slug, description: p.description, model: base?.model ?? "", fallback: base?.fallback ?? [], skills: [], body: p.body }, aviso };
	return { fonte: "comum", agente: { name: pedido, description: "Subagente comum (sem persona)", model: base?.model ?? "", fallback: base?.fallback ?? [], skills: [], body: "" }, aviso };
}

// nomes que o Windows reserva: um arquivo com esse nome não pode ser gravado
const RESERVADO = /^(con|aux|nul|prn|com[1-9]|lpt[1-9])$/;
// réplica da persona em MEUS AGENTES (AGENTS.md do Pink): da próxima vez o agente do Pink vence o do Thoth.
// Modelo e reserva vêm do Pink (MEUS AGENTES), nunca de um modelo local. Nunca sobrescreve: o arquivo aparece inteiro
// (link de um tmp) ou não aparece; quem chega depois recebe "a réplica já existe" (chamadas simultâneas também).
export function criarReplica(persona, agentes, dir = agentsDirFromEnv()) {
	const base = baseDe(agentes);
	if (!base) return { criada: false, motivo: "sem modelo remoto em MEUS AGENTES nem padrão remoto do Pink para a réplica" };
	if (!SLUG.test(persona.slug) || RESERVADO.test(persona.slug)) return { criada: false, motivo: "nome inválido ou reservado pelo Windows" };
	if (persona.body.length > BODY_MAX) return { criada: false, motivo: `a persona tem ${Math.ceil(persona.body.length / 1024)} KB, acima de ${BODY_MAX / 1024} KB: não copiada pela metade` };
	const file = path.join(dir, `${persona.slug}.md`);
	if (existsSync(file)) return { criada: false, motivo: "a réplica já existe" };
	// U+2028/U+2029 viram quebra antes de gravar: o leitor não os trata como fim de linha no valor
	const descricao = String(persona.description).replace(/[\u2028\u2029]/g, "\n");
	const texto = ["---", `name: ${JSON.stringify(persona.slug)}`, `description: ${JSON.stringify(descricao)}`, `model: ${JSON.stringify(base.model)}`, `fallback: ${JSON.stringify(base.fallback.join(", "))}`, "---", persona.body, ""].join("\n");
	const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	try {
		mkdirSync(dir, { recursive: true });
		writeFileSync(tmp, texto, { flag: "wx" });
		try {
			linkSync(tmp, file); // falha com EEXIST se já existe: nunca sobrescreve
		} catch (error) {
			if (error?.code === "EEXIST") throw error;
			// sem hard link (FAT, algumas pastas de rede): cópia que também recusa arquivo existente (COPYFILE_EXCL)
			// shortcut: nesse caminho a cópia não é atômica, um leitor pode ver o arquivo pela metade por um instante
			try {
				copyFileSync(tmp, file, constants.COPYFILE_EXCL);
			} catch (copyError) {
				if (copyError?.code !== "EEXIST") rmSync(file, { force: true }); // destino parcial criado agora: some (o que já existia não entra aqui)
				throw copyError;
			}
			// a cópia tem de sair do mesmo tamanho; se não saiu, o destino some e a réplica não é criada
			if (statSync(file).size !== statSync(tmp).size) {
				rmSync(file, { force: true });
				throw new Error("a cópia da réplica saiu incompleta");
			}
		}
		return { criada: true, file };
	} catch (error) {
		return error?.code === "EEXIST" ? { criada: false, motivo: "a réplica já existe" } : { criada: false, motivo: String(error?.message ?? error) };
	} finally {
		rmSync(tmp, { force: true });
	}
}
