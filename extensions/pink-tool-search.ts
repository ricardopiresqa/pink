// Ferramentas sob demanda para modelo pequeno (card 1dfwh7kj9va, mecanismo do OpenBot): com janela de contexto até
// PINK_TOOL_SEARCH_CTX (padrão 32768) o prompt leva só as essenciais e find_tools; find_tools devolve nome e assinatura
// das que casam com o termo e as carrega para a próxima chamada. Modelo grande fica como sempre. PINK_TOOL_SEARCH=1 liga
// sempre, =0 desliga. Nome de ferramenta errado: o motor responde "use find_tools" (patch no rebrand.json, lê o
// globalThis.__pinkToolSearch daqui).
export const SEARCH = "find_tools";
export const ESSENTIALS = ["read", "bash", "powershell", "edit", "write"];
const DEFAULT_CTX = 32768;
const LIMIT = 6;

export function isSmall(model: any, env = process.env): boolean {
	if (env.PINK_TOOL_SEARCH === "1") return true;
	if (env.PINK_TOOL_SEARCH === "0") return false;
	const ctx = Number(model?.contextWindow);
	return Number.isFinite(ctx) && ctx > 0 && ctx <= (Number(env.PINK_TOOL_SEARCH_CTX) > 0 ? Number(env.PINK_TOOL_SEARCH_CTX) : DEFAULT_CTX);
}

const typeOf = (p: any): string => (Array.isArray(p?.enum) ? p.enum.map((v: any) => JSON.stringify(v)).join("|") : p?.type === "array" ? `${typeOf(p.items)}[]` : (p?.type ?? (p?.anyOf ? "any" : "object")));

// nome(param: tipo, opcional?: tipo) — o bastante para o modelo chamar certo, sem o esquema inteiro
export function signature(tool: any): string {
	const props = tool?.parameters?.properties ?? {};
	const required = new Set(tool?.parameters?.required ?? []);
	const args = Object.entries(props).map(([k, p]) => `${k}${required.has(k) ? "" : "?"}: ${typeOf(p)}`);
	return `${tool.name}(${args.join(", ")})`;
}

const words = (text: string) =>
	String(text ?? "")
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9À-ɏ]+/)
		.filter((w) => w.length > 1);

// pontua por palavra: no nome vale mais que na descrição ou num parâmetro
export function rank(tools: any[], query: string, limit = LIMIT): any[] {
	const terms = [...new Set(words(query))];
	if (!terms.length) return [];
	return tools
		.map((tool) => {
			const name = words(tool.name);
			const rest = new Set([...words(tool.description), ...Object.keys(tool?.parameters?.properties ?? {}).flatMap(words)]);
			const score = terms.reduce((s, t) => s + (name.some((n) => n.startsWith(t) || t.startsWith(n)) ? 3 : 0) + (rest.has(t) ? 1 : 0), 0);
			return { tool, score };
		})
		.filter((r) => r.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map((r) => r.tool);
}

// caracteres de esquema que vão ao modelo (nome, descrição, parâmetros): para medir antes e depois
export const schemaChars = (tools: any[]) => tools.reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length, 0);

// estado da sessão: zerado a cada session_start (/new, /resume e troca), para não herdar o conjunto da sessão anterior
const fresh = () => ({ on: false, full: null as string[] | null, loaded: new Set<string>() });
export const state = () => ((globalThis as any).__pinkToolSearch ??= fresh());
export const reset = () => ((globalThis as any).__pinkToolSearch = fresh());

export function apply(pink: any, model: any, env = process.env) {
	if (env.PINK_SUBAGENT === "1") return; // subagente já recebe a lista enxuta do agente (--tools); não mexer
	const s = state();
	const active: string[] = pink.getActiveTools();
	if (isSmall(model, env)) {
		if (!s.on) s.full = active.filter((n) => n !== SEARCH); // o conjunto de antes, para voltar se o modelo crescer
		const known = new Set([...(s.full ?? []), ...active]);
		// só as essenciais, o que a busca carregou e a busca: o que outra extensão ativar depois não vaza para o prompt
		const next = [...ESSENTIALS.filter((n) => known.has(n)), ...[...s.loaded].filter((n) => known.has(n) || active.includes(n)), SEARCH];
		s.on = true;
		pink.setActiveTools([...new Set(next)]);
	} else if (s.on) {
		const registered = new Set(pink.getAllTools().map((t: any) => t.name));
		// volta o de antes mais o que entrou no meio (MCP que conectou tarde, o que a busca carregou), sem a busca
		const back = [...new Set([...(s.full ?? []), ...active])].filter((n) => n !== SEARCH && registered.has(n));
		Object.assign(s, fresh());
		pink.setActiveTools(back);
	}
}

export default function (pink: any, { env = process.env } = {}) {
	pink.registerTool({
		name: SEARCH,
		label: SEARCH,
		description: `Find tools that are not loaded yet (for example: subagent, web search and fetch, memory, todo list, questions to the user). Give a term; returns name and signature of the matches and loads them for your next call.`,
		parameters: { type: "object", properties: { query: { type: "string", description: "What the tool should do, in a few words" } }, required: ["query"] },
		defaultActive: false,
		async execute(_id: string, { query }: { query: string }) {
			const active: string[] = pink.getActiveTools();
			const candidates = pink.getAllTools().filter((t: any) => t.name !== SEARCH && t.exposure !== "hidden" && !active.includes(t.name));
			const ranked = rank(candidates, String(query ?? ""));
			if (ranked.length) pink.setActiveTools([...active, ...ranked.map((t: any) => t.name)]);
			const now: string[] = pink.getActiveTools();
			const found = ranked.filter((t: any) => now.includes(t.name)); // só o que o Pink aceitou ativar (allowlist de MCP pode recusar)
			for (const t of found) state().loaded.add(t.name);
			const text = found.length
				? `Loaded ${found.length} tool(s), callable from your next call:\n${found.map((t: any) => `- ${signature(t)}: ${String(t.description ?? "").trim().split(/\r?\n/)[0]}`).join("\n")}`
				: `No tool matches "${query}". Tools you can load: ${candidates.map((t: any) => t.name).join(", ") || "none"}.`;
			return { content: [{ type: "text", text }], details: { loaded: found.map((t: any) => t.name) } };
		},
	});
	const sync = (model: any) => {
		try {
			apply(pink, model, env);
		} catch {
			/* sem sessão ainda: a próxima pergunta aplica */
		}
	};
	pink.on("session_start", (_event: any, ctx: any) => {
		reset();
		sync(ctx?.model);
	});
	pink.on("before_agent_start", (_event: any, ctx: any) => sync(ctx?.model));
	pink.on("model_select", (event: any, ctx: any) => sync(event?.model ?? ctx?.model));
}
