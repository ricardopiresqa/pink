// Agentes instalados na máquina como subagentes do Pink (owner 2026-11-23, cards 1dfwh7kgf8g, 1dfwh7kgf8h, 1dfwh7kgf8j),
// como o OpenBot faz: o Pink roda o programa oficial no modo para outros programas e conversa com ele. Login, cota e
// histórico são os do próprio programa; o Pink não lê credencial nenhuma.
// - claude: claude -p --output-format stream-json (a tarefa entra pela entrada padrão)
// - codex: codex app-server --listen stdio:// (JSON-RPC: thread/start, turn/start; aprovações viram pergunta no Pink)
// - ACP (Agent Client Protocol): opencode acp, cline --acp, copilot --acp, qwen --acp, goose acp, gemini --experimental-acp
// A tarefa nunca vai como argumento: os argumentos são fixos, então rodar o atalho .cmd do npm pelo shell é seguro.
// Copiado para examples/extensions/subagent/external.ts pelo build (rebrand.json); agents.ts e index.ts o importam.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { agentesQueResolvem, listAgents, thothConectadoPadrao, thothPersona } from "./pink-roteamento.mjs";

export type Kind = "claude" | "codex" | "acp";

export interface ExternalAgent {
	name: string;
	description: string;
	systemPrompt: string;
	source: "builtin";
	filePath: string;
	external: Kind;
	command: string;
	args: string[];
	model?: string; // escolhido no /agente (card 1dfwh7kgfjf); sem ele vale o padrão do agente
	effort?: string; // esforço escolhido no /agente: claude --effort, codex turn/start.effort; sem ele vale o padrão
	extras?: Extras; // o Pink junto (card 1dfwh7kgfjx): MCPs, regras e skills do Pink
	fallback?: string[]; // modelos reserva, na ordem: o modelo falhou ou foi recusado, a mesma tarefa vai no próximo
}

// o modelo e toda a reserva falharam (owner 2026-11-29: "deve aparecer sugestão de outro modelo para o usuário aprovar a
// troca"): o agente lista os modelos dele, o Pink sugere um que não foi tentado (grátis primeiro) e só troca com o sim. O sim
// vale para o agente daqui em diante (__pinkAgentModelSwap grava no arquivo dele). Sem tela para perguntar: fica o erro
export function pickSuggestion(choices: ModelChoice[], tried: string[]): string | undefined {
	const left = choices.map((choice) => choice.id).filter((id) => id && !tried.includes(id));
	return left.find((id) => /big-pickle/i.test(id)) ?? left.find((id) => /-free$/i.test(id)) ?? left[0];
}
async function suggestModel(agent: ExternalAgent, tried: string[], task: string, cwd: string, signal: AbortSignal | undefined, result: any, emit: () => void, start: typeof spawn, ask: () => Ask | undefined, resume?: Resume, list = listModels): Promise<any> {
	const confirm = ask();
	if (!confirm || signal?.aborted) return result;
	const failure = String(result.errorMessage ?? "erro").slice(0, 200);
	let suggestion: string | undefined;
	try {
		suggestion = pickSuggestion(await list({ ...agent, model: undefined }, cwd, start), tried);
	} catch {
		/* sem lista: fica o erro */
	}
	if (!suggestion) return result;
	const ok = await confirm(`Os modelos de ${agent.name} falharam`, `Tentados: ${tried.join(" → ")}\nÚltimo erro: ${failure}\n\nTrocar ${agent.name} para ${suggestion}? A tarefa roda de novo nele, e ele passa a ser o modelo de ${agent.name}.`);
	if (!ok) return result;
	(globalThis as any).__pinkAgentModelSwap?.(agent.name, suggestion);
	if (resume?.keep) closeKept(resume);
	push(result, [{ type: "text", text: `Trocado para ${suggestion} (aprovado).` }]);
	emit();
	// a sugestão entra como modelo com uma tentativa só: se falhar também, fica o erro (não pergunta em laço)
	agent.model = suggestion; // o aprovado vale também nas próximas mensagens desta conversa
	agent.fallback = [];
	return runExternal(agent, task, cwd, signal, result, emit, start, () => undefined, resume);
}

// leitura do opencode.db FORA do processo do Pink (owner 2026-11-29, dumps das quedas: o heap do V8 aparecia corrompido e o
// node:sqlite, lido a cada 2-15 s, era um dos dois códigos nativos no processo). Um node à parte, aberto uma vez, responde cada
// consulta por uma linha JSON; se ele cair, só ele cai, e a próxima consulta abre outro. Mesmo formato do DatabaseSync, mas
// assíncrono: prepare(sql).all(...)/get(...) devolvem Promise
const READER = `const {DatabaseSync}=require("node:sqlite");require("node:readline").createInterface({input:process.stdin}).on("line",(l)=>{let m;try{m=JSON.parse(l)}catch{return}let o;try{const db=new DatabaseSync(m.file,{readOnly:true});try{const s=db.prepare(m.sql);o={id:m.id,rows:m.get?(s.get(...m.params)??null):s.all(...m.params)}}finally{db.close()}}catch(e){o={id:m.id,error:String(e&&e.message||e)}}process.stdout.write(JSON.stringify(o)+"\\n")})`;
let reader: { child: any; waiting: Map<number, (msg: any) => void>; next: number } | undefined;
function dbQuery(file: string, sql: string, params: unknown[], get: boolean, timeoutMs = 8000): Promise<any> {
	if (!reader) {
		const child = spawn(process.execPath, ["-e", READER], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
		const state = { child, waiting: new Map<number, (msg: any) => void>(), next: 0 };
		let buffer = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			buffer += chunk;
			for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
				const line = buffer.slice(0, end);
				buffer = buffer.slice(end + 1);
				try {
					const msg = JSON.parse(line);
					state.waiting.get(msg.id)?.(msg);
					state.waiting.delete(msg.id);
				} catch {}
			}
		});
		const gone = () => {
			if (reader === state) reader = undefined;
			for (const finish of state.waiting.values()) finish({ error: "leitor do banco saiu" });
			state.waiting.clear();
		};
		child.on("exit", gone);
		child.on("error", gone);
		child.unref(); // não segura o Pink aberto na saída
		child.stdin.unref?.();
		child.stdout.unref?.();
		reader = state;
	}
	const state = reader;
	const id = ++state.next;
	// com consulta pendente o filho segura o processo (senão a resposta nunca chega); sem nenhuma, solta de novo
	const hold = (on: boolean) => {
		for (const handle of [state.child, state.child.stdout, state.child.stdin]) on ? handle?.ref?.() : handle?.unref?.();
	};
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			state.waiting.delete(id);
			if (!state.waiting.size) hold(false);
			// leitor preso: troca por outro, senão a próxima consulta também estoura (Tifa, 1.0.42)
			if (reader === state) reader = undefined;
			try {
				state.child.kill();
			} catch {}
			reject(new Error("leitor do banco não respondeu"));
		}, timeoutMs);
		if (!state.waiting.size) hold(true);
		state.waiting.set(id, (msg) => {
			clearTimeout(timer);
			state.waiting.delete(id);
			if (!state.waiting.size) hold(false);
			if (msg.error) reject(new Error(String(msg.error)));
			else resolve(msg.rows);
		});
		try {
			state.child.stdin.write(`${JSON.stringify({ id, file, sql, params, get })}\n`);
		} catch (error) {
			clearTimeout(timer);
			state.waiting.delete(id);
			if (!state.waiting.size) hold(false);
			reject(error);
		}
	});
}
export const remoteDb = (file: string) => ({
	prepare: (sql: string) => ({ all: (...params: unknown[]) => dbQuery(file, sql, params, false), get: (...params: unknown[]) => dbQuery(file, sql, params, true).then((row) => row ?? undefined) }),
	close() {},
});

// o erro que o opencode gravou no turno (limite grátis, cota, modelo fora do ar) ou o mesmo aviso no texto da resposta
const LIMIT_TEXT = /free usage limit|freeusagelimit|usage limit reached|rate.?limit|quota exceeded|insufficient.?quota|model (is )?unavailable|no-route|free-limit|\b429\b/i;
export function opencodeDbFile(env: NodeJS.ProcessEnv = process.env, home = os.homedir()) {
	return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "opencode", "opencode.db");
}
export async function limitError(result: any, sessionId: string | undefined, since: number, file = opencodeDbFile(), open: (f: string) => any = remoteDb): Promise<string | undefined> {
	if (sessionId && fs.existsSync(file)) {
		let db: any;
		try {
			db = open(file);
			for (const row of (await db.prepare("SELECT data FROM session_message WHERE session_id = ? AND time_created >= ? ORDER BY seq DESC LIMIT 5").all(sessionId, since - 1000)) as any[]) {
				const data = JSON.parse(row.data ?? "{}");
				const error = data.error ?? data.info?.error;
				if (error) return String(error.message ?? error.type ?? "erro do provedor");
			}
		} catch {
			/* banco trancado ou outra versão: fica o texto */
		} finally {
			try {
				db?.close?.();
			} catch {}
		}
	}
	const last = [...(result.messages ?? [])].reverse().find((message: any) => message.role === "assistant");
	const text = (last?.content ?? []).filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n");
	// só resposta curta: um texto longo que cita "rate limit" é trabalho, não o aviso do provedor
	return text.length < 400 && LIMIT_TEXT.test(text) ? text.trim() : undefined;
}

// agente criado no Pink com modelo opencode/… (owner 2026-11-29: "os agentes tem que usar os modelos que foram
// configurados"): o Pink não tem o Zen, o opencode tem. Roda pelo opencode (ACP), com o modelo, a reserva e as instruções dele
// owner 2026-12-11: também "claude/<modelo>" (Claude Code) e "codex/<modelo>" (Codex), com o login e a cota deles, sem /login no
// Pink. O opencode quer o modelo com o provedor (opencode/x); claude e codex, só o nome (sonnet, gpt-6.1-terra)
export function viaAgent(ref: unknown): { bin: string; model: string } | undefined {
	const found = /^(opencode|claude|codex)\/(.+)$/.exec(String(ref ?? "").trim());
	return found ? { bin: found[1], model: found[1] === "opencode" ? found[0] : found[2] } : undefined;
}
export function asOpencode(agent: any, env: NodeJS.ProcessEnv = process.env, read = (file: string) => fs.readFileSync(file, "utf8")): ExternalAgent | undefined {
	const via = agent && !agent.external ? viaAgent(agent.model) : undefined;
	const spec = via && SPECS.find((item) => item.name === via.bin);
	const command = spec && findOnPath(spec.bin, env);
	if (!via || !spec || !command) return undefined;
	let fallback: string[] = [];
	try {
		const line = read(agent.filePath).match(/^fallback:\s*"?([^"\r\n]*)"?/m)?.[1] ?? "";
		// shortcut: a reserva roda no mesmo programa; reserva de outro (claude -> codex) fica de fora até alguém pedir
		const refs = line.split(",").map((ref) => ref.trim());
		fallback = via.bin === "opencode" ? refs.filter((ref) => ref.includes("/") && ref !== via.model) : refs.map((ref) => viaAgent(ref)).filter((item) => item?.bin === via.bin && item.model !== via.model).map((item) => item!.model);
	} catch {
		/* sem arquivo: sem reserva */
	}
	const body = String(agent.systemPrompt ?? "").trim();
	return { name: String(agent.name), description: String(agent.description ?? ""), systemPrompt: body, source: "builtin", filePath: command, external: spec.kind, command, args: spec.args, model: via.model, fallback, extras: { mcp: {}, instructions: body } };
}

// MCP no formato do mcp.json do Pink (o mesmo do Claude): stdio {command, args, env} ou http {type, url, headers}
export type McpServer = { command?: string; args?: string[]; env?: Record<string, string>; type?: string; url?: string; headers?: Record<string, string> };
export type Extras = { mcp: Record<string, McpServer>; instructions: string };

// shortcut: os MCPs thoth* ficam de fora porque o thoth-client já os instala em cada agente; ler a config de cada agente
// se aparecer outro repetido
export function pinkExtras({ mcp = {}, rules = "", skills = [], server }: { mcp?: Record<string, McpServer>; rules?: string; skills?: { name: string; description?: string; path?: string }[]; server?: McpServer }): Extras {
	const servers: Record<string, McpServer> = {};
	for (const [name, config] of Object.entries(mcp)) {
		if (/^thoth/i.test(name) || !config || typeof config !== "object") continue;
		const { command, args, env, type, url, headers } = config as McpServer; // só o que os agentes entendem (sem exposure, timeout)
		servers[name] = JSON.parse(JSON.stringify({ command, args, env, type, url, headers }));
	}
	if (server) servers.pink = server;
	const parts = ["# Pink", "Você está sendo usado pelo Pink (comando /agente). Além das suas regras, ferramentas e skills, valem as do Pink abaixo."];
	if (rules.trim()) parts.push("## Regras do Pink (AGENTS.md)", rules.trim().slice(0, 20000));
	if (skills.length) parts.push("## Skills do Pink", "Quando o assunto da tarefa bater com uma destas, leia o SKILL.md dela antes de agir e siga-o:", ...skills.map((skill) => `- ${skill.name}: ${(skill.description ?? "").replace(/\s+/g, " ").slice(0, 200)}${skill.path ? ` (${skill.path})` : ""}`));
	if (server) parts.push("## Ferramentas do Pink", "O MCP \"pink\" tem a ferramenta pink_tarefa: entrega uma tarefa ao Pink, que tem o que só ele tem (a memória do Pink, os subagentes e os MCPs dele). Use quando a tarefa precisar disso.");
		// shortcut: o codex e o opencode recebem só esta orientação, como texto: a delegação não é garantida (roteamento orientado, não imposto). O claude tem as definições de subagente (--agents)
		if (server) parts.push("## Delegação", "Para delegar a um agente de MEUS AGENTES, use pink_tarefa com agente=<nome do agente> e a tarefa completa: o Pink não vê esta conversa. Os subagentes de MEUS AGENTES aparecem com esse nome.");
	if (server?.args?.includes("--tela")) parts.push("Pergunta à pessoa cuja resposta cabe em opções (commit e push, qual card, aprovo ou não): use a ferramenta pink_pergunta do MCP \"pink\", que mostra as opções clicáveis na janela do Pink. Prefira sempre a pink_pergunta ao AskUserQuestion; nunca liste as opções só em texto.");
	if (server?.args?.includes("--tela")) parts.push("Para ver ou controlar a tela do PC use a ferramenta pink_tela do MCP \"pink\" (não o pink_tarefa): ela usa a tela que a pessoa ligou com /tela ligar no Pink, e cada clique ou digitação pede a confirmação dela lá. Se responder que a tela está desligada, peça à pessoa para rodar /tela ligar no Pink e tente de novo depois.");
	return { mcp: servers, instructions: parts.join("\n\n") };
}

// formatos de cada agente
// o codex abre o MCP com um ambiente mínimo: sem as variáveis do Pink (chave do provedor, PINK_*) o Pink de dentro cai em
// outro provedor. env_vars repassa pelo nome, sem o valor ir na configuração
export function codexMcpConfig(mcp: Record<string, McpServer>, names: string[] = Object.keys(process.env)): Record<string, unknown> {
	const config: Record<string, unknown> = {};
	// tool_timeout_sec do pink: o padrão do codex é 60 s, e a confirmação da tela esperando a pessoa e o pink_tarefa (até
	// 15 min) estouravam
	for (const [name, server] of Object.entries(mcp)) config[`mcp_servers.${name}`] = server.url ? { url: server.url, ...(server.headers ? { http_headers: server.headers } : {}) } : { command: server.command, args: server.args ?? [], ...(server.env ? { env: server.env } : {}), env_vars: names, ...(name === "pink" ? { tool_timeout_sec: 960 } : {}) };
	return config;
}

export function acpMcpServers(mcp: Record<string, McpServer>, http: boolean): any[] {
	const pairs = (value?: Record<string, string>) => Object.entries(value ?? {}).map(([name, item]) => ({ name, value: String(item) }));
	return Object.entries(mcp).flatMap(([name, server]) => (server.url ? (http ? [{ type: "http", name, url: server.url, headers: pairs(server.headers) }] : []) : [{ name, command: String(server.command ?? ""), args: server.args ?? [], env: pairs(server.env) }]));
}

interface Spec {
	name: string;
	bin: string;
	kind: Kind;
	args: string[];
	label: string;
}

const SPECS: Spec[] = [
	{ name: "claude", bin: "claude", kind: "claude", args: ["-p", "--output-format", "stream-json", "--verbose"], label: "Claude Code (the person's Claude login and quota)" },
	{ name: "codex", bin: "codex", kind: "codex", args: ["app-server", "--listen", "stdio://"], label: "Codex (the person's ChatGPT login and quota)" },
	{ name: "opencode", bin: "opencode", kind: "acp", args: ["acp"], label: "OpenCode (its own models and login)" },
	{ name: "cline", bin: "cline", kind: "acp", args: ["--acp"], label: "Cline (its own models and login)" },
	{ name: "copilot", bin: "copilot", kind: "acp", args: ["--acp", "--no-auto-update"], label: "GitHub Copilot CLI (the person's Copilot plan)" },
	{ name: "qwen", bin: "qwen", kind: "acp", args: ["--acp"], label: "Qwen Code" },
	{ name: "goose", bin: "goose", kind: "acp", args: ["acp"], label: "Goose" },
	{ name: "gemini", bin: "gemini", kind: "acp", args: ["--experimental-acp"], label: "Gemini CLI (the person's Google login)" },
];

// o executável de verdade antes do atalho do npm
export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = fs.existsSync, platform = process.platform): string | undefined {
	const names = platform === "win32" ? [`${name}.exe`, `${name}.cmd`] : [name];
	const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean).map((dir) => dir.replace(/^"|"$/g, ""));
	for (const file of names) {
		for (const dir of dirs) {
			const full = path.join(dir, file);
			if (exists(full)) return full;
		}
	}
	return undefined;
}

export function externalAgents(env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = fs.existsSync, platform = process.platform): ExternalAgent[] {
	const found: ExternalAgent[] = [];
	for (const spec of SPECS) {
		const command = findOnPath(spec.bin, env, exists, platform);
		if (!command) continue;
		found.push({
			name: spec.name,
			description: `${spec.label}, installed on this machine: another coding agent with its own tools and context. Use it when the person asks for it by name or for a second opinion from another model.`,
			systemPrompt: "",
			source: "builtin",
			filePath: command,
			external: spec.kind,
			command,
			args: spec.args,
		});
	}
	return found;
}

const NEEDS_LOGIN = /log ?in|auth|api key|credential|unauthori[sz]ed|\b401\b|sign in/i;
const loginHint = (name: string, text: string) => (NEEDS_LOGIN.test(text) ? `\n\nAbra o ${name} no terminal e faça login; o Pink usa o login dele.` : "");

const push = (result: any, content: any[], stopReason = "toolUse") => {
	if (content.length) result.messages.push({ role: "assistant", content, model: result.model, stopReason });
};
const tool = (name: string, args: Record<string, unknown>, id = "") => ({ type: "toolCall", id, name, arguments: args });

// a resposta final entra como texto só se ainda não for o último texto mostrado
function finalText(result: any, text: string) {
	const last = [...result.messages].reverse().find((msg: any) => msg.role === "assistant");
	const lastText = last?.content?.find((part: any) => part.type === "text")?.text;
	if (text && lastText !== text) push(result, [{ type: "text", text }], "stop");
}

// ---------- subagentes de todos os agentes (owner 2026-11-25: "tem que funcionar pra todos os subagents") ----------
// a chamada da ferramenta de subagente abre a linha e o resultado dela fecha: result.subagents[id] = { agent, task, ... }
export const SUBAGENT_TOOL = /^(task|agent|subagent|delegate|dispatch_agent|spawn_?agent)$/i;
// chamada direta ao Pink (mcp__pink__pink_tarefa) vira linha na lateral; dentro de um Agent aberto não (o invólucro já tem a linha)
export const PINK_TAREFA = /^mcp__pink__pink_tarefa$/;
// a pink_tarefa cujo parent_tool_use_id aponta para um Agent aberto é a aninhada: o invólucro já tem a linha
const emAgenteAberto = (result: any, parent: unknown) => Boolean(parent) && Boolean(result.subagents?.[String(parent)]?.wrapper) && !result.subagents[String(parent)].end;
// background: segue rodando depois do fim da mensagem (Claude run_in_background, Codex spawnAgent); o fim chega depois
export function subagentStart(result: any, id: string, agent: unknown, task: unknown, background = false): boolean {
	if (!id) return false;
	const known = result.subagents?.[id];
	if (known) {
		if (background) known.background = true;
		// o ACP manda a descrição só na atualização: completa o que veio vazio
		const text = String(task ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
		const fill = (!known.task && text) || (known.agent === "subagente" && agent && agent !== "subagente");
		if (!known.task && text) known.task = text;
		if (known.agent === "subagente" && agent) known.agent = String(agent);
		return Boolean(fill);
	}
	result.subagents ??= {};
	result.subagents[id] = { agent: String(agent || "subagente"), task: String(task ?? "").replace(/\s+/g, " ").trim().slice(0, 200), started: Date.now(), state: "running", background };
	return true;
}
export function subagentEnd(result: any, id: string, failed = false): boolean {
	const item = result.subagents?.[id];
	if (!item || item.end) return false;
	item.end = Date.now();
	item.state = failed ? "failed" : "done";
	return true;
}
// Codex (colaboração): spawnAgent abre um subagente por thread; agentsStates e closeAgent dizem quando acabou.
// shortcut: campos do app-server do Codex lidos pela documentação do protocolo, sem um Codex com colaboração para testar
function codexCollab(item: any, result: any): boolean {
	let changed = false;
	if (/spawn/i.test(String(item.tool ?? ""))) for (const thread of item.receiverThreadIds ?? []) changed = subagentStart(result, String(thread), item.agentType ?? item.model ?? "codex", item.prompt, true) || changed;
	for (const [thread, value] of Object.entries(item.agentsStates ?? {})) {
		const status = String((value as any)?.status ?? value ?? "");
		if (/err|fail|interrupt|notfound/i.test(status)) changed = subagentEnd(result, thread, true) || changed;
		else if (/complet|done|shutdown|closed|finished/i.test(status)) changed = subagentEnd(result, thread) || changed;
	}
	if (/close/i.test(String(item.tool ?? ""))) for (const thread of item.receiverThreadIds ?? []) changed = subagentEnd(result, String(thread)) || changed;
	return changed;
}

// pedaço do que está chegando (texto ou pensamento), para a tela ao vivo; some quando o bloco inteiro chega
const partial = (result: any, kind: "text" | "thinking", delta: unknown) => {
	if (typeof delta !== "string" || !delta) return;
	const before = result.partial?.kind === kind ? result.partial.text : "";
	result.partial = { kind, text: `${before}${delta}`.slice(-2000) };
};

// ---------- Claude Code: stream-json ----------
export function applyClaudeEvent(event: any, result: any, emit: () => void): void {
	if (event?.type === "system" && event.subtype === "init") {
		if (typeof event.model === "string") result.model = event.model;
		return;
	}
	// --include-partial-messages: o texto e o pensamento enquanto chegam (os dos subagentes ficam de fora)
	if (event?.type === "stream_event") {
		if (event.parent_tool_use_id) return;
		const inner = event.event ?? {};
		if (inner.type === "content_block_start") result.partial = undefined;
		else if (inner.type === "content_block_delta") {
			if (inner.delta?.type === "text_delta") partial(result, "text", inner.delta.text);
			else if (inner.delta?.type === "thinking_delta") partial(result, "thinking", inner.delta.thinking);
		}
		return;
	}
	// subagente em segundo plano do Claude Code: o fim chega neste aviso, não no resultado da ferramenta
	if (event?.type === "system" && event.subtype === "task_notification") {
		if (subagentEnd(result, String(event.tool_use_id ?? ""), event.status !== "completed")) emit();
		return;
	}
	if (event?.type === "assistant" && Array.isArray(event.message?.content)) {
		result.partial = undefined;
		const content = event.message.content
			.map((part: any) =>
				part?.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim()
					? { type: "thinking", thinking: part.thinking, ms: 0 }
					: part?.type === "text" && typeof part.text === "string"
					? { type: "text", text: part.text }
					: part?.type === "tool_use"
						? tool(String(part.name ?? "tool"), part.input && typeof part.input === "object" ? part.input : {}, String(part.id ?? ""))
						: undefined,
			)
			.filter(Boolean);
		for (const part of event.message.content) {
			if (part?.type !== "tool_use") continue;
			const id = String(part.id ?? "");
			if (SUBAGENT_TOOL.test(String(part.name ?? ""))) {
				subagentStart(result, id, part.input?.subagent_type ?? "subagente", part.input?.description ?? part.input?.prompt, part.input?.run_in_background === true);
				if (result.subagents?.[id]) result.subagents[id].wrapper = true; // o invólucro Agent: a pink_tarefa aninhada nele não vira linha
			} else if (PINK_TAREFA.test(String(part.name ?? "")) && !emAgenteAberto(result, event.parent_tool_use_id)) {
				// chamada direta: o nome é o do agente pedido; o tool_result fecha a linha pelo id (sucesso ou falha)
				subagentStart(result, id, String(part.input?.agente || "Pink"), part.input?.tarefa ?? "");
				if (result.subagents?.[id]) result.subagents[id].direto = true;
			}
		}
		if (!content.length) return;
		push(result, content);
		emit();
		return;
	}
	// o resultado da ferramenta volta numa mensagem "user": fecha o subagente daquela chamada
	if (event?.type === "user" && Array.isArray(event.message?.content)) {
		let changed = false;
		for (const part of event.message.content) {
			// "Async agent launched": só começou em segundo plano, segue rodando
			const text = String((Array.isArray(part?.content) ? part.content[0]?.text : part?.content) ?? "");
			if (part?.type === "tool_result") {
				const call = result.messages.flatMap((message: any) => message.content ?? []).find((item: any) => item.type === "toolCall" && item.id && item.id === String(part.tool_use_id ?? ""));
				if (call) {
					call.output = (typeof part.content === "string" ? part.content : (part.content ?? []).map((item: any) => item?.text ?? "").join("\n")).slice(-2000);
					if (part.is_error === true) call.failed = true;
				}
			}
			if (part?.type === "tool_result" && text.startsWith("Async agent launched")) {
				// segue rodando: o fim vem no task_notification
				const item = result.subagents?.[String(part.tool_use_id ?? "")];
				if (item) item.background = true;
			} else if (part?.type === "tool_result") changed = subagentEnd(result, String(part.tool_use_id ?? ""), part.is_error === true) || changed;
		}
		if (changed) emit();
		return;
	}
	if (event?.type === "result") {
		const usage = event.usage ?? {};
		result.usage.input += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
		result.usage.output += usage.output_tokens || 0;
		result.usage.cacheRead += usage.cache_read_input_tokens || 0;
		result.usage.turns += event.num_turns || 0; // custo 0: no plano o total_cost_usd é estimativa, não cobrança
		const text = typeof event.result === "string" ? event.result : "";
		if (event.is_error) {
			result.stopReason = "error";
			result.errorMessage = (text || String(event.subtype ?? "error")) + loginHint("claude", text);
		} else {
			result.stopReason = "stop";
			finalText(result, text);
		}
		emit();
	}
}

// ---------- Codex: itens do app-server ----------
export function applyCodexItem(item: any, result: any, emit: () => void): void {
	if (!item || typeof item !== "object") return;
	// o comando aparece ao começar (item/started): ao terminar, não entra de novo
	if (item.id && result.messages.some((message: any) => message.content?.some((part: any) => part.type === "toolCall" && part.id === item.id))) return;
	const thought = item.type === "reasoning" ? [...(item.summary ?? []), ...(item.content ?? [])].join("\n").trim() : "";
	if (thought) push(result, [{ type: "thinking", thinking: thought, ms: 0 }]);
	else if (item.type === "agentMessage" && typeof item.text === "string" && item.text) push(result, [{ type: "text", text: item.text }]);
	else if (item.type === "commandExecution") push(result, [tool("bash", { command: String(item.command ?? "") }, item.id)]);
	else if (item.type === "fileChange") push(result, (item.changes ?? []).map((change: any) => change?.kind?.type === "add" || change?.kind === "add" ? tool("write", { path: String(change?.path ?? ""), created: true }, item.id) : tool("edit", { path: String(change?.path ?? "") }, item.id)));
	else if (item.type === "mcpToolCall") push(result, [tool(`mcp__${item.server}__${item.tool}`, item.arguments && typeof item.arguments === "object" ? item.arguments : {}, item.id)]);
	else if (item.type === "webSearch") push(result, [tool("web_search", { query: String(item.query ?? "") }, item.id)]);
	else if (item.type === "collabAgentToolCall") {
		if (!codexCollab(item, result)) return;
	} else if (item.type === "subAgentActivity") {
		const id = String(item.agentThreadId ?? "");
		const name = String(item.agentPath ?? "").split("/").filter(Boolean).at(-1) ?? "codex";
		if (!(item.kind === "completed" || item.kind === "interrupted" ? subagentEnd(result, id, item.kind === "interrupted") : subagentStart(result, id, name, ""))) return;
	} else return;
	emit();
}

export function codexUsage(tokenUsage: any, result: any): void {
	const total = tokenUsage?.total;
	if (!total) return;
	result.usage.input = (total.inputTokens || 0) - (total.cachedInputTokens || 0);
	result.usage.cacheRead = total.cachedInputTokens || 0;
	result.usage.output = total.outputTokens || 0;
	result.usage.contextTokens = tokenUsage.last?.totalTokens || total.totalTokens || 0;
}

// ---------- ACP: atualizações da sessão ----------
// o tipo da ferramenta no ACP vira o nome da ferramenta do Pink, para a linha sair igual ("Rodou: ...", "Leu ...")
const ACP_TOOLS: Record<string, string> = { execute: "bash", read: "read", edit: "edit", search: "grep", fetch: "web_fetch", delete: "delete", move: "move" };
function acpArgs(update: any, before: Record<string, unknown> = {}): Record<string, unknown> {
	const input = update.rawInput && typeof update.rawInput === "object" ? update.rawInput : {};
	const where = Array.isArray(update.locations) ? update.locations[0]?.path : undefined;
	const args: Record<string, unknown> = { ...before };
	if (update.title) args.title = String(update.title);
	const pathArg = input.path ?? input.filePath ?? input.file_path ?? where;
	if (pathArg) args.path = String(pathArg);
	if (input.command) args.command = String(input.command);
	if (input.pattern ?? input.query) args.pattern = String(input.pattern ?? input.query);
	if (typeof input.code === "string") args.code = input.code; // opencode chama MCP por código: tools.pink.pink_tela({...})
	return args;
}
// o texto que a ferramenta devolveu (content[].content.text ou rawOutput), para o ⎿ da tela
function acpOutput(update: any): string {
	const blocks = Array.isArray(update.content) ? update.content.map((item: any) => item?.content?.text ?? "").filter(Boolean).join("\n") : "";
	const raw = update.rawOutput;
	return blocks || (typeof raw === "string" ? raw : String(raw?.output ?? raw?.stdout ?? ""));
}
// subagente no ACP: ferramenta "task"/"agent"... ou entrada com subagent_type; status completed/failed fecha a linha
// shortcut: o ACP só marca como segundo plano quando o agente manda rawInput.run_in_background; outro jeito de pedir fica como subagente comum, upgrade: ler o campo de cada agente ACP
function acpSubagent(update: any, result: any): boolean {
	const id = String(update.toolCallId ?? "");
	const input = update.rawInput && typeof update.rawInput === "object" ? update.rawInput : {};
	let changed = false;
	if (input.subagent_type || input.agent_type || SUBAGENT_TOOL.test(String(update.title ?? "")) || SUBAGENT_TOOL.test(String(input.tool ?? "")))
		changed = subagentStart(result, id, input.subagent_type ?? input.agent_type ?? input.agent ?? "subagente", input.description ?? input.prompt ?? (SUBAGENT_TOOL.test(String(update.title ?? "")) ? "" : update.title), input.run_in_background === true);
	if (update.status === "completed" || update.status === "failed") changed = subagentEnd(result, id, update.status === "failed") || changed;
	return changed;
}
const flushThinking = (result: any, state: any) => {
	if (state.thinking) push(result, [{ type: "thinking", thinking: state.thinking, ms: Date.now() - state.thoughtAt }]);
	state.thinking = "";
	state.thoughtAt = undefined;
	result.partial = undefined;
};
export function applyAcpUpdate(update: any, result: any, state: { text: string; thinking?: string; thoughtAt?: number }, emit: () => void): void {
	if (!update || typeof update !== "object") return;
	if (update.sessionUpdate === "agent_thought_chunk" && update.content?.type === "text") {
		state.thoughtAt ??= Date.now();
		state.thinking = (state.thinking ?? "") + String(update.content.text ?? "");
		result.partial = { kind: "thinking", text: state.thinking.slice(-2000) };
		return;
	}
	if (update.sessionUpdate === "agent_message_chunk" && update.content?.type === "text") {
		flushThinking(result, state);
		state.text += String(update.content.text ?? "");
		result.partial = { kind: "text", text: state.text.slice(-2000) };
		return;
	}
	if (update.sessionUpdate === "tool_call") {
		flushThinking(result, state);
		if (state.text) push(result, [{ type: "text", text: state.text }]), (state.text = "");
		const name = ACP_TOOLS[update.kind] ?? (typeof update.kind === "string" && update.kind !== "other" ? update.kind : "tool");
		push(result, [tool(name, acpArgs(update), String(update.toolCallId ?? ""))]);
		acpSubagent(update, result);
		emit();
		return;
	}
	// o opencode manda o comando e o arquivo só na atualização (o tool_call chega com título "shell" e entrada vazia)
	if (update.sessionUpdate === "tool_call_update" && update.toolCallId) {
		if (acpSubagent(update, result)) emit();
		for (const message of result.messages) {
			const part = message.content?.find((item: any) => item.type === "toolCall" && item.id === String(update.toolCallId));
			if (!part) continue;
			part.arguments = acpArgs(update, part.arguments);
			if (part.name === "bash" && !part.arguments.command && update.title) part.arguments.command = String(update.title);
			const output = acpOutput(update);
			if (output) part.output = output.slice(-2000);
			if (update.status === "failed") part.failed = true;
			emit();
			return;
		}
	}
}

// ---------- JSON-RPC por linhas sobre a entrada e a saída do processo ----------
type Handler = (params: any) => Promise<any> | any;
function rpc(child: any, agentName: string, onNotify: (method: string, params: any) => void, onRequest: (method: string, params: any) => Promise<any>) {
	let next = 0;
	let buffer = "";
	const waiting = new Map<number, (msg: any) => void>();
	const write = (msg: unknown) => {
		try {
			child.stdin.write(`${JSON.stringify(msg)}\n`);
		} catch {
			/* processo já saiu */
		}
	};
	child.stdout.setEncoding?.("utf8");
	child.stdout.on("data", (chunk: string) => {
		buffer += chunk;
		for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
			const line = buffer.slice(0, end).trim();
			buffer = buffer.slice(end + 1);
			let msg: any;
			try {
				msg = line ? JSON.parse(line) : undefined;
			} catch {
				continue;
			}
			if (!msg) continue;
			if (msg.method && msg.id != null) {
				Promise.resolve(onRequest(msg.method, msg.params)).then(
					(value) => write(value === undefined ? { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Pink não trata ${msg.method}` } } : { jsonrpc: "2.0", id: msg.id, result: value }),
					(error) => write({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: String(error?.message ?? error) } }),
				);
			} else if (msg.method) onNotify(msg.method, msg.params);
			else if (msg.id != null) waiting.get(msg.id)?.(msg), waiting.delete(msg.id);
		}
	});
	child.stdin?.on?.("error", () => {}); // EPIPE assíncrono (agente saiu): o try/catch do write não pega, e sem listener derrubava o Pink
		const gone = (code?: unknown) => {
		const why = typeof code === "number" ? ` (código ${code})` : "";
		for (const finish of waiting.values()) finish({ error: { message: `o ${agentName} saiu${why} antes de terminar.` } });
		waiting.clear();
	};
	child.on("exit", gone);
	child.on("error", () => gone());
	return {
		request: (method: string, params: unknown) =>
			new Promise<any>((resolve) => {
				const id = ++next;
				waiting.set(id, resolve);
				write({ jsonrpc: "2.0", id, method, params });
			}),
		notify: (method: string, params?: unknown) => write({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) }),
	};
}

export type Ask = (title: string, body: string) => Promise<boolean>;
const asker = (): Ask | undefined => (globalThis as any).__pinkExternalAsk;

// ---------- execução: o subagente externo é dono do processo ----------
// os argumentos são fixos (nunca a tarefa nem o modelo de outra origem que não o menu), então o .cmd do npm pelo shell é seguro
function spawnAgent(agent: ExternalAgent, args: string[], cwd: string, start: typeof spawn): any {
	const shell = /\.cmd$/i.test(agent.command);
	const safe = shell ? args.map((arg) => (/^[\w./:@-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, "")}"`)) : args;
	return start(shell ? `"${agent.command}"` : agent.command, safe, { cwd, shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PINK_SUBAGENT: "1" } });
}

// efforts: os níveis de esforço que o modelo aceita (claude --effort; codex supportedReasoningEfforts); effort: o padrão
export type ModelChoice = { id: string; label: string; current?: boolean; efforts?: string[]; effort?: string };
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const CLAUDE_MODELS: ModelChoice[] = ["opus", "sonnet", "haiku"].map((id) => ({ id, label: id, efforts: CLAUDE_EFFORTS }));

// os modelos que o agente informa: claude pelos apelidos do próprio CLI, codex por model/list, ACP pelas opções da sessão
// shortcut: no ACP a lista vem de uma session/new, então fica uma sessão vazia no histórico do agente; session/close se incomodar
export async function listModels(agent: ExternalAgent, cwd: string, start: typeof spawn = spawn, timeoutMs = 30000): Promise<ModelChoice[]> {
	if (agent.external === "claude") return CLAUDE_MODELS;
	const child = spawnAgent(agent, agent.args, cwd, start);
	child.stderr?.on?.("data", () => {});
	const client = rpc(child, agent.name, () => {}, async () => undefined);
	let timer: any;
	const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`o ${agent.name} não respondeu a lista de modelos`)), timeoutMs)));
	const ask = async (method: string, params: unknown) => {
		const answer = await Promise.race([client.request(method, params), timeout]);
		if (answer.error) throw new Error(String(answer.error.message ?? `${method} falhou`));
		return answer.result ?? {};
	};
	try {
		if (agent.external === "codex") {
			await ask("initialize", { clientInfo: { name: "pink", version: "1" } });
			client.notify("initialized");
			const list = await ask("model/list", { limit: 200 });
			return (list.data ?? []).filter((model: any) => !model?.hidden).map((model: any) => {
				const efforts = (Array.isArray(model.supportedReasoningEfforts) ? model.supportedReasoningEfforts : []).map((item: any) => String(item?.reasoningEffort ?? item)).filter((item: string) => /^[a-z]+$/.test(item));
				return { id: String(model.model || model.id), label: String(model.displayName || model.model || model.id), current: Boolean(model.isDefault), ...(efforts.length ? { efforts, ...(model.defaultReasoningEffort ? { effort: String(model.defaultReasoningEffort) } : {}) } : {}) };
			});
		}
		await ask("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "pink", version: "1" } });
		return acpModels(await ask("session/new", { cwd, mcpServers: [] }));
	} finally {
		clearTimeout(timer);
		try {
			child.kill();
		} catch {
			/* já saiu */
		}
	}
}

// configOptions (categoria model, com ou sem grupos) ou o models antigo do ACP
export function acpModels(session: any): ModelChoice[] {
	const option = (session?.configOptions ?? []).find((item: any) => item?.category === "model");
	if (option) {
		const flat = (option.options ?? []).flatMap((item: any) => (Array.isArray(item?.options) ? item.options : [item]));
		return flat.filter((item: any) => item?.value != null).map((item: any) => ({ id: String(item.value), label: String(item.name ?? item.value), current: item.value === option.currentValue }));
	}
	const models = session?.models;
	return (models?.availableModels ?? []).map((item: any) => ({ id: String(item.modelId), label: String(item.name ?? item.modelId), current: item.modelId === models.currentModelId }));
}

// resume: a conversa continua entre chamadas (sessão inteira no agente, card 1dfwh7kgf8k); o id é gravado nele
// /agente com ACP (opencode, cline...): o processo fica aberto entre as mensagens (keep), porque subir o agente e abrir a
// sessão custa ~10 s e uma mensagem no processo aberto ~3 s; fecha com closeKept (off, troca, cancelar, erro, saída do Pink)
// dead: o processo que a mensagem usou já saiu; o fim da mensagem não pode deixar subagente em segundo plano pendente (pink-agente)
export type Resume = { id?: string; keep?: boolean; live?: AcpConn; late?: LateTurn; dead?: boolean };
// o que o agente manda sozinho, sem turno aberto: um subagente ou comando em segundo plano terminou e ele respondeu
// (owner 2026-11-28: o Pink descartava e o agente "parava"); quem abriu o agente diz como montar e mostrar
export type LateTurn = { fresh: () => any; deliver: (result: any) => void; touch?: () => void; end?: () => void; ask?: () => Ask | undefined; quietMs?: number; idleMs?: number };
// o ACP não avisa o fim desse turno. Silêncio depois de texto fecha a resposta; depois de pensamento ou comando o agente
// ainda está trabalhando e espera bem mais, senão cada passo vira um bloco com o nome do agente (owner 2026-11-28)
export const LATE_QUIET_MS = 8000;
export const LATE_IDLE_MS = 180000;
// `force` (Esc): um agente preso (ex.: opencode esperando um subagente que não abre) ignora o fim da entrada, e no Windows
// o kill pega só o cmd do npm: o opencode.exe seguia vivo, segurando os pipes, e o Esc não soltava (owner 2026-11-26)
export function closeKept(resume?: Resume, force = false, kill: typeof spawn = spawn) {
	const conn = resume?.live;
	if (resume) resume.live = undefined;
	// o processo fechado leva os subagentes dele: a lateral encerra agora (o exit não confere mais, o live já saiu). Um processo novo é aberto depois, então não é derrubado.
	// Vale também sem conexão viva: subagente em segundo plano pendente não fica na lateral (end é idempotente: pink-agente endPending)
	resume?.late?.end?.();
	if (!conn) return;
	clearTimeout(conn.lateTimer);
	conn.lateBuffer = undefined;
	try {
		conn.child.stdin?.end?.(); // fim da entrada: o agente sai sozinho (o kill do .cmd do npm pega só o shell)
		if (force && process.platform === "win32" && conn.child.pid) kill("taskkill", ["/PID", String(conn.child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on?.("error", () => undefined);
		conn.child.kill();
	} catch {
		/* já saiu */
	}
}

function openKept(agent: ExternalAgent, cwd: string, start: typeof spawn, resume: Resume): AcpConn {
	let conn = resume.live;
	if (conn && conn.child.exitCode == null && !conn.child.killed) return conn;
	const child = spawnAgent(agent, agent.args, cwd, start);
	const exited = new Promise<number>((resolve) => {
		child.on("close", (code: number | null) => resolve(code ?? 0));
		child.on("error", (error: any) => {
			if (conn?.turn) conn.turn.result.stderr += String(error?.message ?? error);
			resolve(1);
		});
	});
	exited.then(() => {
		if (resume.live === conn) resume.dead = true, resume.late?.end?.(); // o processo saiu: o fim não deixa subagente pendente; a lateral encerra só do processo vivo
	});
	resume.dead = false;
	conn = resume.live = acpOpen(child, agent.name, exited, resume);
	const opened = conn;
	child.stderr?.on?.("data", (data: any) => {
		const target = opened.turn?.result;
		if (target && target.stderr.length < 8000) target.stderr += String(data);
	});
	return conn;
}

// agente ACP mantido aberto: liga o processo e abre a sessão (com os MCPs) assim que a pessoa escolhe o agente, para a
// primeira mensagem não esperar a partida a frio (~15 s no opencode). Falhou: fecha, e a mensagem tenta de novo e mostra o erro.
export function warmKept(agent: ExternalAgent, cwd: string, resume: Resume, start: typeof spawn = spawn) {
	if (!resume?.keep || agent.external === "claude" || agent.external === "codex") return; // o mesmo recorte do runExternal
	try {
		const conn = openKept(agent, cwd, start, resume);
		if (conn.sessionId || conn.setup) return;
		conn.setup = acpSetup(conn, agent.name, cwd, resume, agent.model, agent.extras);
		conn.setup.then(
			(error) => {
				if (!error) conn.setup = undefined;
				else if (!conn.turn) closeKept(resume);
			},
			() => closeKept(resume),
		);
	} catch {
		/* a mensagem abre e mostra o erro */
	}
}

async function runAcpKept(agent: ExternalAgent, task: string, cwd: string, signal: AbortSignal | undefined, result: any, emit: () => void, start: typeof spawn, ask: () => Ask | undefined, resume: Resume): Promise<any> {
	const conn = openKept(agent, cwd, start, resume);
	let aborted = false;
	let release: (code: number) => void = () => undefined;
	const released = new Promise<number>((resolve) => (release = resolve));
	const stop = () => {
		aborted = true;
		closeKept(resume, true); // a próxima mensagem abre de novo e retoma a sessão pelo id
		release(1); // o Esc solta já, sem esperar o processo fechar os pipes
	};
	if (signal?.aborted) stop();
	else signal?.addEventListener?.("abort", stop, { once: true });
	try {
		result.exitCode = aborted ? 1 : await Promise.race([runAcp(conn.child, agent.name, task, cwd, result, emit, ask, conn.exited, resume, agent.model, agent.extras, conn), released]);
	} finally {
		signal?.removeEventListener?.("abort", stop);
	}
	if (aborted) throw new Error("Subagent was aborted");
	if (result.stopReason === "error" || result.exitCode !== 0) {
		closeKept(resume); // processo em estado desconhecido: recomeça limpo na próxima
		if (!result.stopReason) (result.stopReason = "error"), (result.errorMessage = `${agent.name} saiu com código ${result.exitCode}.${loginHint(agent.name, result.stderr)}`);
	}
	return result;
}

// subagentes do claude (--agents, num arquivo da pasta temporária): um por agente de MEUS AGENTES e, com o Thoth ligado, um por
// persona thoth-<slug> de ~/.claude/agents. Cada um só chama pink_tarefa com o nome (sem o prefixo thoth-): quem decide é o
// resolveSubagent do Pink (a réplica do Pink prevalece). Nome inválido ou repetido é pulado e registrado, nunca escolhido
const PINK_TOOL = "mcp__pink__pink_tarefa";
const NOME_CLAUDE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SLUG_THOTH = /^[a-z0-9][a-z0-9-]{0,40}$/;
const promptSubagente = (nome: string) => `Entregue a tarefa recebida ao Pink chamando a ferramenta ${PINK_TOOL} com agente="${nome}" e a tarefa completa, sem resumir (o Pink não vê esta conversa). Passe edita=true só se a tarefa exigir gravar arquivos. Devolva a resposta do Pink como ela veio; se a chamada der erro, devolva o erro. Não invente resposta.`;
export function definicoesClaude(): { defs: Map<string, { description: string; prompt: string; tools: string[] }>; pulados: string[] } {
	const defs = new Map<string, { description: string; prompt: string; tools: string[] }>();
	const pulados: string[] = [];
	const agentes = listAgents();
	for (const agent of agentes) {
		const nome = String(agent.name);
		const chave = nome.replace(/ +/g, "-"); // "Red XIII" → Red-XIII; o prompt leva o nome original
		if (!NOME_CLAUDE.test(chave)) pulados.push(`${nome}: nome fora do padrão (letras, números, espaço, _ e -; até 64)`);
		else if (agentesQueResolvem(agentes, nome).length !== 1 || agentesQueResolvem(agentes, nome)[0] !== agent) pulados.push(`${nome} (${agent.file}): o nome não resolve de forma única: outro agente tem o mesmo nome ou arquivo, sem diferenciar caixa nem acento`);
		else if (defs.has(chave)) pulados.push(`${nome} (${agent.file}): a chave ${chave} já é de outro agente`);
		else defs.set(chave, { description: String(agent.description), prompt: promptSubagente(nome), tools: [PINK_TOOL] });
	}
	if (thothConectadoPadrao()) {
		let arquivos: string[] = [];
		try { arquivos = fs.readdirSync(path.join(os.homedir(), ".claude", "agents")); } catch { /* sem pasta de agentes do Claude */ }
		for (const arquivo of arquivos) {
			const slug = /^thoth-(.+)\.md$/.exec(arquivo)?.[1];
			if (!slug) continue;
			const chave = `thoth-${slug}`;
			if (!SLUG_THOTH.test(slug)) pulados.push(`${chave}: nome fora do padrão`);
			else if (defs.has(chave)) pulados.push(`${chave}: nome já usado por um agente de MEUS AGENTES`);
			else {
				const persona = thothPersona(slug);
				if (persona) defs.set(chave, { description: persona.description, prompt: promptSubagente(slug), tools: [PINK_TOOL] });
				else pulados.push(`${chave}: persona sem descrição ou ilegível`);
			}
		}
	}
	return { defs, pulados };
}
// o que foi pulado vai ao registro do Pink (~/.pink/agent/agentes.log), com data; sem registro, os agentes válidos seguem
function registrarPulados(pulados: string[]) {
	if (!pulados.length) return;
	try {
		const dir = process.env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent");
		fs.mkdirSync(dir, { recursive: true });
		fs.appendFileSync(path.join(dir, "agentes.log"), pulados.map((linha) => `${new Date().toISOString()} subagentes do claude: pulado: ${linha}\n`).join(""));
	} catch { /* sem registro: segue */ }
}

// claude: MCPs e regras do Pink por arquivo (os cabeçalhos podem ter chave: nunca na linha de comando); a pasta sai quando o
// processo fecha. stream: a entrada fica aberta (--input-format stream-json), para o processo durar entre as mensagens
export function claudeLaunch(agent: ExternalAgent, resume?: Resume, stream = false): { scratch?: string; args: string[] } {
	let scratch: string | undefined;
	const extra: string[] = [];
	if (agent.extras) {
		scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pink-agente-"));
		const mcpFile = path.join(scratch, "mcp.json");
		const rulesFile = path.join(scratch, "regras.md");
		fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: agent.extras.mcp }), { mode: 0o600 });
		fs.writeFileSync(rulesFile, agent.extras.instructions, { mode: 0o600 });
		if (Object.keys(agent.extras.mcp).length) extra.push("--mcp-config", mcpFile);
		// no -p o claude recusa ferramenta não liberada; libera só a do Pink (os outros MCPs seguem as permissões do claude)
		if (agent.extras.mcp.pink) extra.push("--allowedTools", "mcp__pink__pink_tarefa,mcp__pink__pink_tela,mcp__pink__pink_pergunta,mcp__pink__pink_permissao"); // a tela confirma cada ação no Pink
		// o que pede aprovação é perguntado na janela do Pink, como no Claude nativo, em vez de recusado (só com a janela: --tela)
		if ((agent.extras.mcp.pink as any)?.args?.includes?.("--tela")) extra.push("--permission-prompt-tool", "mcp__pink__pink_permissao"); // também no "permitir tudo": a pergunta do agente (AskUserQuestion) sempre passa por aqui
		// com o MCP do Pink, o claude recebe os subagentes de MEUS AGENTES (e os thoth-* com o Thoth ligado) por arquivo
		if (agent.extras.mcp.pink) {
			const { defs, pulados } = definicoesClaude();
			registrarPulados(pulados);
			if (defs.size) {
				const agentesFile = path.join(scratch, "agentes.json");
				fs.writeFileSync(agentesFile, JSON.stringify(Object.fromEntries(defs)), { mode: 0o600 });
				extra.push("--agents", agentesFile);
			}
		}
		extra.push("--append-system-prompt-file", rulesFile);
	}
	// "permitir tudo" no Pink: sem isto o claude -p recusa em silêncio a ferramenta que não foi liberada
	if ((globalThis as any).__pinkPermissionMode === "all") extra.push("--permission-mode", "bypassPermissions");
	// sem --thinking-display o thinking_delta vem vazio no -p; CLI antiga sem a flag recusaria
	const args = [...agent.args, ...(stream ? ["--input-format", "stream-json"] : []), "--include-partial-messages", "--thinking-display", "summarized",...(agent.model ? ["--model", agent.model] : []), ...(agent.effort ? ["--effort", agent.effort] : []), ...extra, ...(resume?.id ? ["--resume", resume.id, ...(resume.fork ? ["--fork-session"] : [])] : [])];
	return { scratch, args };
}

// claude mantido aberto no /agente (owner 2026-12-11: "a sessão do sekhmet caiu"): com um claude -p por mensagem o processo
// saía no fim da resposta e levava junto os workers em segundo plano. Agora fica aberto entre as mensagens, como no terminal;
// a resposta que ele dá sozinho (um worker terminou) chega pelo resume.late. Fecha com closeKept (off, troca, saída do Pink).
type ClaudeTurn = { result: any; emit: () => void; done: () => void; steered?: boolean; grace?: any };
// quanto o turno espera depois do "result" quando uma mensagem entrou no meio dele
const STEER_GRACE_MS = 3000;

// ctrl+enter: escreve a mensagem no claude aberto no meio da resposta. false = não há turno em que escrever
export function steerClaude(resume: Resume | undefined, text: string): boolean {
	const live = resume?.live as any;
	if (!live?.claude || !live.turn || live.child.exitCode != null || live.child.killed) return false;
	try {
		live.child.stdin.write(userLine(text));
	} catch {
		return false;
	}
	live.turn.steered = true;
	return true;
}
type ClaudeConn = { claude: true; child: any; exited: Promise<number>; key: string; turn?: ClaudeTurn; late?: any; lateTimer?: any; lateBuffer?: any };
const claudeKey = (agent: ExternalAgent) => JSON.stringify([agent.command, agent.model, agent.effort, agent.extras, (globalThis as any).__pinkPermissionMode === "all"]);
export const userLine = (text: string) => `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } })}\n`;

export function openClaude(agent: ExternalAgent, cwd: string, start: typeof spawn, resume: Resume): ClaudeConn {
	const live = resume.live as any;
	const key = claudeKey(agent);
	if (live?.claude && live.key === key && live.child.exitCode == null && !live.child.killed) return live;
	closeKept(resume); // outro modelo, esforço ou permissão: recomeça e retoma a conversa pelo id
	resume.dead = false;
	const { scratch, args } = claudeLaunch(agent, resume, true);
	const child = spawnAgent(agent, args, cwd, start);
	const conn: ClaudeConn = { claude: true, child, key, exited: Promise.resolve(0) };
	conn.exited = new Promise<number>((resolve) => {
		child.on("close", (code: number | null) => {
			if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
			// o processo morreu com chamada direta ao Pink ainda aberta: a linha vira ✗ (o fim não vai chegar)
				const morto = conn.turn?.result;
				for (const [id, item] of Object.entries<any>(morto?.subagents ?? {})) if (item.direto && !item.end) subagentEnd(morto, id, true);
				if ((resume.live as any) === conn) (resume.live = undefined), (resume.dead = true), resume.late?.end?.(); // o processo morreu: os da lateral encerram (só o processo vivo)
			conn.turn?.done();
			resolve(code ?? 0);
		});
		child.on("error", (error: any) => {
			if (conn.turn) conn.turn.result.stderr += String(error?.message ?? error);
			conn.turn?.done();
			resolve(1);
		});
	});
	child.stderr?.on?.("data", (data: any) => {
		const target = conn.turn?.result;
		if (target && target.stderr.length < 8000) target.stderr += String(data);
	});
	let buffer = "";
	child.stdout.setEncoding?.("utf8");
	child.stdout.on("data", (chunk: string) => {
		buffer += chunk;
		for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
			const line = buffer.slice(0, end);
			buffer = buffer.slice(end + 1);
			let event: any;
			try {
				event = JSON.parse(line);
			} catch {
				continue; // linha que não é JSON
			}
			if (event?.type === "system" && event.subtype === "init" && typeof event.session_id === "string") {
				resume.id = event.session_id;
				resume.fork = false; // a cópia já existe: as próximas mensagens seguem nela
			}
			if (event?.type === "control_response") continue;
			const turn = conn.turn;
			// sem turno aberto: o agente respondeu sozinho (worker terminou); vira uma resposta à parte na conversa
			const target = turn?.result ?? (conn.late ??= resume.late?.fresh());
			if (!target) continue;
			// o claude abriu outra resposta (a mensagem do meio ficou para depois): o turno segue até o "result" dela
			if (turn?.grace && !event?.parent_tool_use_id && (event?.subtype === "init" || event?.type === "stream_event" || event?.type === "assistant")) (clearTimeout(turn.grace), (turn.grace = undefined));
			applyClaudeEvent(event, target, turn?.emit ?? (() => resume.late?.touch?.())); // sem turno aberto a lateral também se atualiza
			if (event?.type !== "result") continue;
			// com mensagem enviada no meio, este "result" pode não ser o último: o claude a absorve nesta resposta ou abre outra em
			// seguida. shortcut: espera um tempo fixo pela outra; se ela demorar mais, chega como resposta à parte (late)
			if (turn?.steered) (turn.steered = false), (turn.grace = setTimeout(turn.done, STEER_GRACE_MS));
			else if (turn) turn.done();
			else {
				resume.late?.deliver(conn.late);
				conn.late = undefined;
			}
		}
	});
	resume.live = conn as any;
	return conn;
}

// troca de modelo com o claude aberto (owner 2026-12-11: "a execução deveria continuar e mudar para o modelo que troquei"):
// set_model no processo vivo, sem reiniciar. A resposta em curso segue e os passos seguintes já usam o modelo novo; os
// workers não caem. O esforço não tem troca ao vivo: vale quando o processo abrir de novo. false = não há claude aberto
export function setKeptModel(resume: Resume | undefined, agent: ExternalAgent): boolean {
	const live = resume?.live as any;
	if (!live || live.child.exitCode != null || live.child.killed) return false;
	// codex: modelo e esforço vão em cada turn/start; a próxima mensagem já usa os novos
	if (live.codex) return true;
	// ACP (opencode, cline...): troca na sessão aberta; sem modelo escolhido (padrão do agente) não há o que mandar
	if (!live.claude) {
		if (!agent.model || !live.sessionId) return false;
		const set = live.modelOption ? live.client.request("session/set_config_option", { sessionId: live.sessionId, configId: live.modelOption, value: agent.model }) : live.client.request("session/set_model", { sessionId: live.sessionId, modelId: agent.model });
		Promise.resolve(set).then((answer: any) => !answer?.error && (live.model = agent.model), () => undefined);
		return true;
	}
	try {
		live.child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: `pink-${Date.now()}`, request: { subtype: "set_model", ...(agent.model ? { model: agent.model } : {}) } })}\n`);
	} catch {
		return false;
	}
	live.key = claudeKey(agent);
	return true;
}

async function runClaudeKept(agent: ExternalAgent, task: string, cwd: string, signal: AbortSignal | undefined, result: any, emit: () => void, start: typeof spawn, resume: Resume): Promise<any> {
	const conn = openClaude(agent, cwd, start, resume);
	// resposta sozinha ainda chegando quando a pessoa manda outra: o que veio dela fica nesta
	if (conn.late) (result.messages.unshift(...conn.late.messages), Object.assign((result.subagents ??= {}), conn.late.subagents), (conn.late = undefined));
	let aborted = false;
	const finished = new Promise<void>((resolve) => (conn.turn = { result, emit, done: resolve }));
	const stop = () => {
		aborted = true;
		if (conn.turn) conn.turn.steered = false; // interrompido: o "result" fecha o turno na hora
		// Esc: interrompe só a resposta (os workers seguem, como no terminal); preso, fecha o processo depois de 8 s
		try {
			conn.child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: `pink-${Date.now()}`, request: { subtype: "interrupt" } })}\n`);
		} catch {
			/* já saiu */
		}
		const timer = setTimeout(() => (closeKept(resume, true), conn.turn?.done()), 8000);
		timer.unref?.();
		finished.then(() => clearTimeout(timer));
	};
	if (signal?.aborted) stop();
	else signal?.addEventListener?.("abort", stop, { once: true });
	try {
		conn.child.stdin.write(userLine(task));
		await finished;
	} finally {
		signal?.removeEventListener?.("abort", stop);
		if (conn.turn?.result === result) conn.turn = undefined;
	}
	result.exitCode = conn.child.exitCode ?? 0;
	if (aborted && signal?.aborted) throw new Error("Subagent was aborted");
	if (!result.stopReason) {
		closeKept(resume); // saiu sem fechar o turno: recomeça limpo na próxima
		result.stopReason = "error";
		result.errorMessage = result.errorMessage || `${agent.name} saiu com código ${result.exitCode}.${loginHint(agent.name, result.stderr)}`;
	}
	return result;
}

export async function runExternal(agent: ExternalAgent, task: string, cwd: string, signal: AbortSignal | undefined, result: any, emit: () => void, start: typeof spawn = spawn, ask: () => Ask | undefined = asker, resume?: Resume): Promise<any> {
	// com reserva: o modelo que falhar (ou que o agente recusar) passa a tarefa ao próximo; o que respondeu fica para as
	// próximas mensagens. shortcut: a falha conta pelo erro do turno; limite grátis que vem como texto normal não troca
	const chain = [agent.model, ...(agent.fallback ?? [])].filter((ref, index, all): ref is string => Boolean(ref) && all.indexOf(ref) === index);
	// vale para todo agente (owner 2026-11-29: "não só opencode, qualquer um, claude, codex"); sem modelo escolhido, a
	// primeira tentativa é o padrão do próprio agente (undefined)
	const opencode = /opencode/i.test(agent.command ?? "");
	if (!(agent as any).single) {
		const tries: (string | undefined)[] = chain.length ? chain : [undefined];
		for (const [index, model] of tries.entries()) {
			result.stopReason = undefined;
			result.errorMessage = undefined;
			result.model = model ?? agent.name;
			const since = Date.now();
			const probe: Resume = resume ?? {}; // sem conversa mantida (membro do líder): só para saber o id da sessão no opencode
			await runExternal({ ...agent, model, fallback: undefined, single: true } as ExternalAgent, task, cwd, signal, result, emit, start, ask, probe);
			// limite grátis, cota ou modelo fora do ar: o opencode encerra o turno sem erro no ACP; o erro fica no banco dele
			// (provider.free-limit, no-route) ou no texto (owner 2026-11-29: "limite grátis tem que entrar na mudança")
			const limit = result.stopReason !== "error" ? await limitError(result, opencode ? probe.id : undefined, since) : undefined; // o banco é só do opencode; o texto vale para todos
			if (limit) (result.stopReason = "error"), (result.errorMessage = limit);
			if (result.stopReason !== "error") {
				if (model) (agent.model = model), (agent.fallback = chain.slice(index + 1));
				return result;
			}
			if (index === tries.length - 1) return suggestModel(agent, chain, task, cwd, signal, result, emit, start, ask, resume);
			if (resume?.keep) closeKept(resume); // o processo volta com o modelo seguinte e retoma a conversa pelo id
			push(result, [{ type: "text", text: `${model ?? agent.name} falhou (${String(result.errorMessage ?? "erro").slice(0, 160)}) → seguindo na reserva ${tries[index + 1]}.` }]);
			emit();
		}
	}
	result.model = result.model ?? agent.model ?? agent.name;
	if (resume?.keep && agent.external !== "claude" && agent.external !== "codex") {
		return runAcpKept(agent, task, cwd, signal, result, emit, start, ask, resume);
	}
	if (resume?.keep && agent.external === "claude") return runClaudeKept(agent, task, cwd, signal, result, emit, start, resume);
	if (resume?.keep && agent.external === "codex") return runCodexKept(agent, task, cwd, signal, result, emit, start, ask, resume);
	const { scratch, args } = agent.external === "claude" ? claudeLaunch(agent, resume) : { scratch: undefined, args: agent.args };
	const child = spawnAgent(agent, args, cwd, start);
	if (scratch) {
		const dir = scratch;
		child.on?.("close", () => fs.rmSync(dir, { recursive: true, force: true }));
	}
	let aborted = false;
	const killChild = () => {
		aborted = true;
		try {
			child.kill();
		} catch {
			/* já saiu */
		}
	};
	if (signal?.aborted) killChild();
	else signal?.addEventListener?.("abort", killChild, { once: true });
	child.stderr?.on?.("data", (data: any) => {
		if (result.stderr.length < 8000) result.stderr += String(data);
	});
	const exited = new Promise<number>((resolve) => {
		child.on("close", (code: number | null) => resolve(code ?? 0));
		child.on("error", (error: any) => {
			result.stderr += String(error?.message ?? error);
			resolve(1);
		});
	});
	try {
		if (agent.external === "claude") {
			let buffer = "";
			child.stdout.setEncoding?.("utf8");
			child.stdout.on("data", (chunk: string) => {
				buffer += chunk;
				for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
					const line = buffer.slice(0, end);
					buffer = buffer.slice(end + 1);
					try {
						const event = JSON.parse(line);
						if (resume && event?.type === "system" && event.subtype === "init" && typeof event.session_id === "string") {
							resume.id = event.session_id;
							resume.fork = false; // a cópia já existe: as próximas mensagens seguem nela
						}
						applyClaudeEvent(event, result, emit);
					} catch {
						/* linha que não é JSON */
					}
				}
			});
			child.stdin.end(task);
			result.exitCode = await exited;
		} else if (agent.external === "codex") result.exitCode = await runCodex(child, task, cwd, result, emit, ask, exited, resume, agent.model, agent.extras, agent.effort);
		else result.exitCode = await runAcp(child, agent.name, task, cwd, result, emit, ask, exited, resume, agent.model, agent.extras);
	} finally {
		signal?.removeEventListener?.("abort", killChild);
		if (child.exitCode == null) killChild();
		// o processo acabou (ou foi morto aqui): segundo plano que ainda rodava não tem como voltar; não fica na lateral para sempre
		for (const id of Object.keys(result.subagents ?? {})) subagentEnd(result, id, result.stopReason === "error" || Boolean(signal?.aborted)); // rodada ok não vira falha
	}
	if (aborted && signal?.aborted) throw new Error("Subagent was aborted");
	if (!result.stopReason && result.exitCode !== 0) {
		result.stopReason = "error";
		result.errorMessage = result.errorMessage || `${agent.name} saiu com código ${result.exitCode}.${loginHint(agent.name, result.stderr)}`;
	}
	return result;
}

const failed = (result: any, name: string, message: string) => {
	result.stopReason = "error";
	result.errorMessage = `${message}${loginHint(name, message)}`;
	return 1;
};

// Codex: a ligação (processo, cliente JSON-RPC, conversa) separada da mensagem, para servir uma mensagem só (subagente) ou
// ficar aberta entre as mensagens no /agente (owner 2026-12-11: "as correções devem ser pra qualquer agente"). O que chega
// sem mensagem aberta (um subagente do Codex terminou e ele respondeu) vira uma resposta à parte pelo resume.late
type CodexTurn = { result: any; emit: () => void; ask: () => Ask | undefined; done: (code: number) => void };
type CodexConn = { codex: true; child: any; exited: Promise<number>; client: ReturnType<typeof rpc>; key?: string; main?: string; model?: string; turnId?: string; turn?: CodexTurn; late?: any; ready?: Promise<string | undefined>; lateTimer?: any; lateBuffer?: any };

function codexConn(child: any, exited: Promise<number>, resume?: Resume): CodexConn {
	const conn = { codex: true, child, exited } as CodexConn;
	const late = () => (resume as any)?.late;
	const finish = (code: number) => {
		if (conn.turn) return conn.turn.done(code);
		if (conn.late) late()?.deliver(conn.late);
		conn.late = undefined;
	};
	conn.client = rpc(
		child,
		"codex",
		(method, params) => {
			const mine = !conn.main || !params?.threadId || params.threadId === conn.main; // o que chega dos subagentes não vira "ao vivo"
			if (method === "turn/started" && mine && params?.turn?.id) conn.turnId = String(params.turn.id);
			const result = conn.turn?.result ?? (conn.late ??= late()?.fresh());
			if (!result) return;
			const emit = conn.turn?.emit ?? (() => late()?.touch?.()); // sem turno aberto a lateral também se atualiza
			if (method === "item/completed") {
				if (mine) result.partial = undefined;
				applyCodexItem(params?.item, result, emit);
			} else if (method === "item/started" && ["collabAgentToolCall", "commandExecution", "mcpToolCall", "webSearch"].includes(params?.item?.type)) applyCodexItem(params.item, result, emit); // o subagente e o comando aparecem ao começar
			else if (method === "item/agentMessage/delta") mine && partial(result, "text", params?.delta);
			else if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") mine && partial(result, "thinking", params?.delta);
			else if (method === "thread/tokenUsage/updated") codexUsage(params?.tokenUsage, result);
			else if (method === "error" && params?.error?.message) result.errorMessage = String(params.error.message);
			else if (method === "turn/completed") {
				// o fim de um subagente fecha a linha dele, não o pedido
				if (conn.main && params?.threadId && params.threadId !== conn.main) return void (subagentEnd(result, String(params.threadId), params.turn?.status === "failed") && emit());
				const turn = params?.turn ?? {};
				if (turn.status === "failed" || turn.status === "interrupted") finish(failed(result, "codex", String(turn.error?.message ?? result.errorMessage ?? turn.status)));
				else {
					result.stopReason = "stop";
					result.usage.turns += 1;
					const last = (turn.items ?? []).filter((item: any) => item?.type === "agentMessage").at(-1);
					if (last?.text) finalText(result, last.text);
					emit();
					finish(0);
				}
			}
		},
		async (method, params) => {
			const confirm = (conn.turn?.ask ?? late()?.ask ?? (() => undefined))();
			if (method === "item/commandExecution/requestApproval") {
				const ok = confirm ? await confirm("O Codex quer rodar um comando", [params?.command, params?.cwd && `em ${params.cwd}`, params?.reason].filter(Boolean).join("\n")) : false;
				return { decision: ok ? "accept" : "decline" };
			}
			if (method === "item/fileChange/requestApproval") {
				const ok = confirm ? await confirm("O Codex quer alterar arquivos", [params?.reason, params?.grantRoot && `pasta: ${params.grantRoot}`].filter(Boolean).join("\n") || "Alterar arquivos nesta pasta.") : false;
				return { decision: ok ? "accept" : "decline" };
			}
			if (method === "mcpServer/elicitation/request") {
				// o codex pede licença para usar ferramenta MCP; a do próprio Pink (pink_tarefa) vem do /agente e já está liberada
				if (params?.mode === "url") return { action: "decline", content: null, _meta: null };
				const ok = params?.serverName === "pink" || (confirm ? await confirm(`O Codex quer usar o MCP ${params?.serverName ?? ""}`, String(params?.message ?? "")) : false);
				return { action: ok ? "accept" : "decline", content: ok ? {} : null, _meta: null };
			}
			if (method === "item/tool/requestUserInput") {
				// a pergunta do próprio Codex, com opções: aparece clicável na janela do Pink (pink-agente.ts)
				const questions: any[] = Array.isArray(params?.questions) ? params.questions : [];
				const show = (globalThis as any).__pinkAskQuestions;
				const answered = show ? await show({ questions: questions.map((item) => ({ header: item.header, question: item.question, options: (item.options ?? []).map((option: any) => ({ label: option.label, description: option.description })), multiSelect: false })) }) : undefined;
				if (!answered) return { answers: {} }; // sem janela ou a pessoa fechou: o Codex segue sem resposta
				return { answers: Object.fromEntries(questions.map((item) => [item.id, { answers: answered[item.question.trim()] ? [answered[item.question.trim()]] : [] }])) };
			}
			return undefined; // o resto (login) o Pink não trata: o Codex recebe erro
		},
	);
	return conn;
}

async function codexSetup(conn: CodexConn, cwd: string, resume: Resume | undefined, model?: string, extras?: Extras): Promise<string | undefined> {
	const init = await conn.client.request("initialize", { clientInfo: { name: "pink", version: "1" } });
	if (init.error) return String(init.error.message ?? "initialize falhou");
	conn.client.notify("initialized");
	const pinkSide = extras ? { developerInstructions: extras.instructions, ...(Object.keys(extras.mcp).length ? { config: codexMcpConfig(extras.mcp) } : {}) } : {};
	const options = { cwd, approvalPolicy: "on-request", sandbox: "workspace-write", ...(model ? { model } : {}), ...pinkSide };
	const thread = await conn.client.request(resume?.id ? "thread/resume" : "thread/start", resume?.id ? { threadId: resume.id, ...options } : options);
	if (thread.error) return String(thread.error.message ?? "thread/start falhou");
	conn.model = typeof thread.result?.model === "string" ? thread.result.model : model;
	if (resume && thread.result?.thread?.id) resume.id = thread.result.thread.id;
	conn.main = thread.result?.thread?.id;
	return undefined;
}

// uma mensagem na ligação: o modelo e o esforço vão em cada turn/start, então trocar de modelo não reabre o processo
async function codexTurn(conn: CodexConn, task: string, cwd: string, result: any, emit: () => void, ask: () => Ask | undefined, resume?: Resume, model?: string, extras?: Extras, effort?: string): Promise<number> {
	// o processo que morre antes de responder ao initialize não deixa a rodada presa para sempre (o rpc não avisa a queda)
	const error = await Promise.race([(conn.ready ??= codexSetup(conn, cwd, resume, model, extras)), conn.exited.then((code) => `o codex saiu (código ${code}) antes de começar.`)]);
	if (error) {
		conn.ready = undefined;
		return failed(result, "codex", error);
	}
	if (conn.late) (result.messages.unshift(...conn.late.messages), Object.assign((result.subagents ??= {}), conn.late.subagents), (conn.late = undefined)); // resposta sozinha pela metade: fica nesta
	const switched = model && model !== conn.model ? model : undefined;
	const finished = new Promise<number>((resolve) => (conn.turn = { result, emit, ask, done: resolve }));
	try {
		const turn = await conn.client.request("turn/start", { threadId: conn.main, input: [{ type: "text", text: task, text_elements: [] }], ...(switched ? { model: switched } : {}), ...(effort ? { effort } : {}) });
		if (turn.error) return failed(result, "codex", String(turn.error.message ?? "turn/start falhou"));
		if (switched) conn.model = switched;
		if (conn.model) result.model = conn.model;
		if (turn.result?.turn?.id) conn.turnId = String(turn.result.turn.id);
		return await Promise.race([finished, conn.exited.then((code) => (result.stopReason ? code : failed(result, "codex", result.errorMessage || `o codex saiu (código ${code}) antes de terminar.${result.stderr ? `\n${result.stderr.slice(-400)}` : ""}`)))]);
	} finally {
		if (conn.turn?.result === result) conn.turn = undefined;
	}
}

async function runCodex(child: any, task: string, cwd: string, result: any, emit: () => void, ask: () => Ask | undefined, exited: Promise<number>, resume?: { id?: string }, model?: string, extras?: Extras, effort?: string): Promise<number> {
	return codexTurn(codexConn(child, exited), task, cwd, result, emit, ask, resume, model, extras, effort);
}

// Codex mantido aberto no /agente: o mesmo processo e a mesma conversa do começo ao fim; Esc interrompe só a resposta
async function runCodexKept(agent: ExternalAgent, task: string, cwd: string, signal: AbortSignal | undefined, result: any, emit: () => void, start: typeof spawn, ask: () => Ask | undefined, resume: Resume): Promise<any> {
	let conn = resume.live as any as CodexConn | undefined;
	const key = JSON.stringify([agent.command, agent.extras]);
	if (!(conn?.codex && conn.key === key && conn.child.exitCode == null && !conn.child.killed)) {
		closeKept(resume);
		const child = spawnAgent(agent, agent.args, cwd, start);
		const exited = new Promise<number>((resolve) => {
			child.on("close", (code: number | null) => resolve(code ?? 0));
			child.on("error", (error: any) => {
				if (opened.turn) opened.turn.result.stderr += String(error?.message ?? error);
				resolve(1);
			});
		});
		const opened = codexConn(child, exited, resume);
		opened.key = key;
		child.stderr?.on?.("data", (data: any) => {
			const target = opened.turn?.result;
			if (target && target.stderr.length < 8000) target.stderr += String(data);
		});
		exited.then(() => {
			if ((resume.live as any) === opened) (resume.live = undefined), (resume.dead = true), resume.late?.end?.(); // o processo saiu: os da lateral encerram (só o processo vivo)
		});
		conn = opened;
		resume.dead = false;
		resume.live = opened as any;
	}
	const live = conn;
	let aborted = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const stop = () => {
		aborted = true;
		if (live.main && live.turnId) void live.client.request("turn/interrupt", { threadId: live.main, turnId: live.turnId });
		timer = setTimeout(() => (closeKept(resume, true), live.turn?.done(1)), 8000); // preso: fecha e a próxima abre de novo pelo id
		timer.unref?.();
	};
	if (signal?.aborted) stop();
	else signal?.addEventListener?.("abort", stop, { once: true });
	try {
		result.exitCode = await codexTurn(live, task, cwd, result, emit, ask, resume, agent.model, agent.extras, agent.effort);
	} finally {
		clearTimeout(timer); // senão fecharia o processo no meio da mensagem seguinte
		signal?.removeEventListener?.("abort", stop);
	}
	if (aborted && signal?.aborted) throw new Error("Subagent was aborted");
	if (result.stopReason === "error" && live.child.exitCode != null) closeKept(resume);
	return result;
}

// a ligação com um agente ACP: o processo, a sessão aberta e a mensagem em andamento (turn), para servir várias mensagens
type AcpTurn = { result: any; state: { text: string; loading: boolean }; emit: () => void; ask: () => Ask | undefined };
type AcpConn = { child: any; client: ReturnType<typeof rpc>; exited: Promise<number>; turn?: AcpTurn; sessionId?: string; model?: string; setup?: Promise<string | undefined>; fresh?: boolean; loading?: boolean; lateBuffer?: { result: any; state: AcpTurn["state"] }; lateTimer?: ReturnType<typeof setTimeout> };
// o que o agente quer fazer, em palavras: o título do ACP sozinho às vezes é só "bash" ou "edit" (owner 2026-11-25:
// "permitindo no escuro"). Junta o tipo, o comando ou os arquivos e diz que o sim vale só para esta vez.
const PERMISSION_KINDS: Record<string, string> = { read: "Ler arquivo", edit: "Editar arquivo", delete: "Apagar arquivo", move: "Mover arquivo", search: "Buscar nos arquivos", execute: "Rodar um comando", fetch: "Acessar a internet", think: "Pensar", other: "Outra ação" };
export function permissionText(call: any): string {
	const input = call?.rawInput && typeof call.rawInput === "object" ? call.rawInput : {};
	const title = String(call?.title ?? "").trim();
	const kind = PERMISSION_KINDS[String(call?.kind ?? "")];
	const command = [input.command, input.cmd].find((v) => typeof v === "string" && v.trim()) ?? (Array.isArray(input.command) ? input.command.join(" ") : "");
	const files = [...new Set([...(Array.isArray(call?.locations) ? call.locations.map((l: any) => l?.path) : []), input.filePath, input.file_path, input.path, input.url].filter((v) => typeof v === "string" && v.trim()))];
	const lines = [kind && kind.toLowerCase() !== title.toLowerCase() ? `${kind}: ${title || "?"}` : title || kind || "Executar uma ação."];
	if (command && !title.includes(command)) lines.push(`Comando: ${command}`);
	for (const file of files.slice(0, 5)) if (!title.includes(file)) lines.push(`Arquivo: ${file}`);
	if (typeof input.description === "string" && input.description.trim()) lines.push(`Motivo: ${input.description.trim()}`);
	if (!title && !kind && !command && !files.length) lines.push("O agente não disse mais nada sobre esta ação.");
	lines.push("Sim vale só para esta vez.");
	return lines.join("\n");
}

// junta as atualizações sem turno numa resposta; entrega quando o agente fica em silêncio (ou antes da próxima mensagem)
function flushLate(conn: AcpConn, resume?: Resume) {
	clearTimeout(conn.lateTimer);
	const late = conn.lateBuffer;
	conn.lateBuffer = undefined;
	if (!late || !resume?.late) return;
	flushThinking(late.result, late.state);
	finalText(late.result, late.state.text);
	if (!late.result.messages.length) return;
	late.result.stopReason = "stop";
	try {
		resume.late.deliver(late.result);
	} catch {
		/* sessão do Pink já fechada */
	}
}
// o que o agente mandou sozinho antes desta mensagem entra nela (como o Claude e o Codex), subagentes inclusive
function mergeLate(conn: AcpConn, result: any, resume?: Resume) {
	clearTimeout(conn.lateTimer);
	const late = conn.lateBuffer;
	conn.lateBuffer = undefined;
	if (!late || !resume?.late) return;
	flushThinking(late.result, late.state);
	finalText(late.result, late.state.text);
	result.messages.unshift(...late.result.messages);
	for (const [id, sub] of Object.entries(late.result.subagents ?? {})) (result.subagents ??= {})[id] ??= sub; // o mesmo id já na resposta não é trocado
}
function lateUpdate(conn: AcpConn, update: any, resume?: Resume) {
	if (!resume?.late) return;
	// só começa com algo que a pessoa veria: avisos de uso e de comandos não viram resposta
	const kind = update?.sessionUpdate;
	if (!conn.lateBuffer && !["agent_message_chunk", "agent_thought_chunk", "tool_call"].includes(kind)) return;
	conn.lateBuffer ??= { result: resume.late.fresh(), state: { text: "" } };
	if (conn.model) conn.lateBuffer.result.model = conn.model;
	applyAcpUpdate(update, conn.lateBuffer.result, conn.lateBuffer.state, () => resume.late?.touch?.());
	if (!["agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update"].includes(kind)) return; // uso e comandos não mexem no prazo
	clearTimeout(conn.lateTimer);
	conn.lateTimer = setTimeout(() => flushLate(conn, resume), kind === "agent_message_chunk" || update?.rawOutput?.metadata?.status === "running" ? (resume.late.quietMs ?? LATE_QUIET_MS) : (resume.late.idleMs ?? LATE_IDLE_MS));
	conn.lateTimer.unref?.();
}
function acpOpen(child: any, name: string, exited: Promise<number>, resume?: Resume): AcpConn {
	const conn = { child, exited } as AcpConn;
	conn.client = rpc(
		child,
		name,
		(method, params) => {
			const turn = conn.turn;
			if (method !== "session/update" || conn.loading) return; // session/load repete o histórico: não mostrar de novo
			if (turn) applyAcpUpdate(params?.update, turn.result, turn.state, turn.emit);
			else lateUpdate(conn, params?.update, resume);
		},
		async (method, params) => {
			if (method !== "session/request_permission") return undefined; // sem fs nem terminal do cliente: o agente usa os dele
			const options: any[] = Array.isArray(params?.options) ? params.options : [];
			const allow = options.find((option) => option?.kind === "allow_once") ?? options.find((option) => String(option?.kind).startsWith("allow"));
			const reject = options.find((option) => option?.kind === "reject_once") ?? options.find((option) => String(option?.kind).startsWith("reject"));
			const confirm = conn.turn ? conn.turn.ask() : resume?.late?.ask?.();
			const ok = Boolean(allow && confirm && (await confirm(`O ${name} pede permissão`, permissionText(params?.toolCall))));
			if (ok) return { outcome: { outcome: "selected", optionId: allow.optionId } };
			return reject ? { outcome: { outcome: "selected", optionId: reject.optionId } } : { outcome: { outcome: "cancelled" } };
		},
	);
	return conn;
}

async function runAcp(child: any, name: string, task: string, cwd: string, result: any, emit: () => void, ask: () => Ask | undefined, exited: Promise<number>, resume?: { id?: string }, model?: string, extras?: Extras, kept?: AcpConn): Promise<number> {
	const conn = kept ?? acpOpen(child, name, exited);
	mergeLate(conn, result, resume as Resume | undefined); // o que o agente mandou sozinho entra nesta resposta, como no Claude e no Codex
	const state = { text: "", loading: false };
	conn.turn = { result, state, emit, ask };
	try {
		return await acpTurn(conn, name, task, cwd, result, state, emit, resume, model, extras);
	} finally {
		conn.turn = undefined;
	}
}

// abre a sessão (initialize, session/new ou load, modelo). Uma vez por processo: o warmKept faz isto assim que a pessoa
// escolhe o agente, e a primeira mensagem só espera o que faltar. Devolve o erro, ou nada.
// cada passo da partida tem prazo e percebe o processo morto: sem isso, um agente travado (ex.: um MCP que não abre em
// session/new) deixava o "Trabalhando" contando para sempre, e nem o Esc soltava (owner 2026-11-24, opencode no outro PC)
export const ACP_SETUP_MS = 120000;
export function acpStep(conn: Pick<AcpConn, "exited">, name: string, step: string, request: Promise<any>, ms = ACP_SETUP_MS): Promise<any> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise((resolve) => {
		timer = setTimeout(() => resolve({ error: { message: `o ${name} não respondeu ${step} em ${Math.round(ms / 1000)} s${step === "session/new" ? " (um MCP que não abre nesta máquina pode travar aqui)" : ""}` } }), ms);
		timer.unref?.();
	});
	const died = conn.exited.then((code) => ({ error: { message: `o ${name} saiu (código ${code}) durante ${step}` } }));
	return Promise.race([request, late, died]).finally(() => clearTimeout(timer));
}

async function acpSetup(conn: AcpConn, name: string, cwd: string, resume?: { id?: string }, model?: string, extras?: Extras): Promise<string | undefined> {
	const client = { request: (method: string, params: any) => acpStep(conn, name, method, conn.client.request(method, params)) };
	let config: any[] = [];
	const init = await client.request("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "pink", version: "1" } });
	if (init.error) return String(init.error.message ?? "initialize falhou");
	let sessionId: string | undefined;
	const mcpServers = extras ? acpMcpServers(extras.mcp, Boolean(init.result?.agentCapabilities?.mcpCapabilities?.http)) : [];
	if (resume?.id && init.result?.agentCapabilities?.loadSession) {
		conn.loading = true;
		const loaded = await client.request("session/load", { sessionId: resume.id, cwd, mcpServers });
		conn.loading = false;
		if (!loaded.error) (sessionId = resume.id), (config = loaded.result?.configOptions ?? []);
	}
	if (!sessionId) {
		const session = await client.request("session/new", { cwd, mcpServers });
		if (session.error) return String(session.error.message ?? "session/new falhou");
		sessionId = session.result?.sessionId;
		conn.fresh = true;
		config = session.result?.configOptions ?? [];
	}
	if (resume && sessionId) resume.id = sessionId;
	// sem escolha, o rodapé mostra o modelo que o agente usa de fato (ex.: opencode/big-pickle), não o nome do agente
	const current = config.find((item: any) => item?.category === "model")?.currentValue;
	if (!model && typeof current === "string" && current) conn.model = current;
	(conn as any).modelOption = config.find((item: any) => item?.category === "model")?.id; // a troca ao vivo (setKeptModel) usa o mesmo caminho
	if (model && sessionId) {
		const option = config.find((item: any) => item?.category === "model");
		const set = option ? await client.request("session/set_config_option", { sessionId, configId: option.id, value: model }) : await client.request("session/set_model", { sessionId, modelId: model });
		if (set.error) return `O ${name} recusou o modelo ${model}: ${set.error.message ?? "erro"}`;
		conn.model = model;
	}
	conn.sessionId = sessionId;
	return undefined;
}

async function acpTurn(conn: AcpConn, name: string, task: string, cwd: string, result: any, state: AcpTurn["state"], emit: () => void, resume?: { id?: string }, model?: string, extras?: Extras): Promise<number> {
	const { client, exited } = conn;
	if (!conn.sessionId) {
		conn.setup ??= acpSetup(conn, name, cwd, resume, model, extras);
		const error = await conn.setup;
		conn.setup = undefined;
		if (error) return failed(result, name, error);
	}
	const fresh = Boolean(conn.fresh);
	conn.fresh = false;
	if (conn.model) result.model = conn.model;
	const sessionId = conn.sessionId;
	// ACP não tem instrução de sistema: as regras do Pink vão antes da primeira mensagem de cada sessão nova
	const blocks = fresh && extras?.instructions ? [{ type: "text", text: extras.instructions }, { type: "text", text: task }] : [{ type: "text", text: task }];
	const prompt = client.request("session/prompt", { sessionId, prompt: blocks });
	const answer = await Promise.race([prompt, exited.then((code) => ({ error: { message: `o ${name} saiu (código ${code}) antes de terminar.${result.stderr ? `\n${result.stderr.slice(-400)}` : ""}` } }))]);
	if (answer.error) return failed(result, name, String(answer.error.message ?? "session/prompt falhou"));
	const usage = answer.result?.usage;
	if (usage) {
		result.usage.input += usage.inputTokens || 0;
		result.usage.output += usage.outputTokens || 0;
		result.usage.cacheRead += usage.cachedReadTokens || 0;
	}
	result.usage.turns += 1;
	if (answer.result?.stopReason === "refusal" || answer.result?.stopReason === "cancelled") return failed(result, name, `o ${name} parou: ${answer.result.stopReason}`);
	result.stopReason = "stop";
	finalText(result, state.text);
	emit();
	return 0;
}
