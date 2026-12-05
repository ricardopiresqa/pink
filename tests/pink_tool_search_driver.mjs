// card 1dfwh7kj9va (Pink 1.0.58): ferramentas sob demanda. node --experimental-strip-types pink_tool_search_driver.mjs <raiz do repo>
// Lê extensions/pink-tool-search.ts direto do repo e roda contra um pink falso (getActiveTools/setActiveTools/getAllTools/
// registerTool/on). Devolve um JSON com o resultado de cada caso; o teste Python confere. Nada de rede, nada do ~/.pink.
import { pathToFileURL } from "node:url";
import path from "node:path";

const [root] = process.argv.slice(2);
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-tool-search.ts")).href);
const { SEARCH, ESSENTIALS, isSmall, signature, rank, schemaChars, apply, state, reset } = mod;

const tool = (name, description, properties = {}, required = [], extra = {}) => ({
	name, description, parameters: { type: "object", properties, required }, ...extra,
});
const CATALOG = [
	tool("read", "Read a file", { path: { type: "string" } }, ["path"]),
	tool("bash", "Run a shell command", { command: { type: "string" } }, ["command"]),
	tool("powershell", "Run PowerShell", { command: { type: "string" } }, ["command"]),
	tool("edit", "Edit a file", { path: { type: "string" } }, ["path"]),
	tool("write", "Write a file", { path: { type: "string" }, content: { type: "string" } }, ["path", "content"]),
	tool("subagent", "Delegate a task to a subagent", { agent: { type: "string" }, task: { type: "string" } }, ["agent", "task"]),
	tool("web_search", "Search the web for pages", { query: { type: "string" } }, ["query"]),
	tool("memory_save", "Save a note to project memory", { note: { type: "string" } }, ["note"]),
	tool("todowrite", "Keep a todo list", { todos: { type: "array", items: { type: "object" } } }, ["todos"]),
	tool("secret_hook", "Internal hook", {}, [], { exposure: "hidden" }),
];
const OTHER_EXT = tool("ext_status", "Status line from another extension", {}, []);
const LATE_MCP = tool("mcp_late", "Late MCP tool", {}, []);

// pink falso: estado de ativas, mesmo formato que o Pink usa. allow(name) recusa ativar (allowlist de MCP)
function fakePink(all, active, { refuse = [] } = {}) {
	const handlers = {};
	const state = { active: [...active], handlers, registered: null };
	const api = {
		getActiveTools: () => [...state.active],
		setActiveTools: (names) => { state.active = [...names].filter((n) => !refuse.includes(n)); },
		getAllTools: () => all.map((t) => ({ ...t })),
		registerTool: (def) => {
			all.push(def);
			if (def.defaultActive !== false) state.active.push(def.name);
			state.registered = def;
		},
		on: (event, fn) => { handlers[event] = fn; },
	};
	return { api, state, all };
}
const names = (list) => list.map((t) => t.name);
const sorted = (list) => [...list].sort();
const base = () => CATALOG.map((t) => t.name);
const out = {};

// isSmall: limiar, =1, =0, sem janela
out.isSmall = {
	atLimit: isSmall({ contextWindow: 32768 }, {}),
	overLimit: isSmall({ contextWindow: 32769 }, {}),
	small: isSmall({ contextWindow: 8192 }, {}),
	forceOnBig: isSmall({ contextWindow: 200000 }, { PINK_TOOL_SEARCH: "1" }),
	forceOffSmall: isSmall({ contextWindow: 8192 }, { PINK_TOOL_SEARCH: "0" }),
	noWindow: isSmall({}, {}),
	noModel: isSmall(undefined, {}),
	zeroWindow: isSmall({ contextWindow: 0 }, {}),
	stringWindow: isSmall({ contextWindow: "8192" }, {}),
	customLimit: isSmall({ contextWindow: 16000 }, { PINK_TOOL_SEARCH_CTX: "16000" }),
	customLimitOver: isSmall({ contextWindow: 16001 }, { PINK_TOOL_SEARCH_CTX: "16000" }),
};

// signature
out.signature = {
	required: signature(tool("t1", "", { a: { type: "string" } }, ["a"])),
	optional: signature(tool("t2", "", { a: { type: "string" }, b: { type: "integer" } }, ["a"])),
	enumArg: signature(tool("t3", "", { mode: { enum: ["fast", "slow"] } }, ["mode"])),
	arrayArg: signature(tool("t4", "", { ids: { type: "array", items: { type: "string" } } }, ["ids"])),
	none: signature(tool("t5", "", {}, [])),
};

// rank
out.rank = {
	nameWins: names(rank(CATALOG, "subagent")),
	webNamed: names(rank(CATALOG, "web")),
	memoryNamed: names(rank(CATALOG, "memory")),
	camelSplit: names(rank([tool("getUserName", "x")], "user")),
	emptyQuery: names(rank(CATALOG, "")),
	onlyShortWords: names(rank(CATALOG, "a")),
	noMatch: names(rank(CATALOG, "zzzqqq")),
	limit: rank(CATALOG, "file path edit write read bash command", 2).length,
};
out.schemaChars = { full: schemaChars(CATALOG), essentials: schemaChars(CATALOG.filter((t) => ESSENTIALS.includes(t.name))) };

// apply: pequeno reduz; grande restaura
reset();
{
	const { api, state: ps } = fakePink(CATALOG.map((t) => ({ ...t })), base());
	apply(api, { contextWindow: 8192 }, {});
	out.applySmall = { active: sorted(ps.active), on: state().on };
	apply(api, { contextWindow: 200000 }, {});
	out.applyBackToBig = { active: sorted(ps.active), expected: sorted(base()), on: state().on };
}

// dois ciclos com reset: a sessão nova não herda o que a busca carregou
reset();
{
	const all = CATALOG.map((t) => ({ ...t }));
	const reg = fakePink(all, base());
	apply(reg.api, { contextWindow: 8192 }, {});
	mod.default(reg.api, { env: {} });
	await reg.state.registered.execute("c1", { query: "subagent" });
	out.cycle1Loaded = reg.state.active.includes("subagent");
	// sessão nova: o Pink monta o conjunto de novo (base), e o reset zera a memória da busca
	reset();
	const next = fakePink(CATALOG.map((t) => ({ ...t })), base());
	apply(next.api, { contextWindow: 8192 }, {});
	out.cycle2Inherited = next.state.active.includes("subagent");
	out.cycle2Loaded = [...state().loaded];
}

// subagente ignorado: PINK_SUBAGENT=1 não mexe em nada
reset();
{
	const { api, state: ps } = fakePink(CATALOG.map((t) => ({ ...t })), base());
	const before = sorted(ps.active);
	apply(api, { contextWindow: 8192 }, { PINK_SUBAGENT: "1" });
	out.subagentIgnored = { same: JSON.stringify(sorted(ps.active)) === JSON.stringify(before), on: state().on };
}

// ferramenta ativada por outra extensão não vaza para o prompt pequeno
reset();
{
	const { api, state: ps } = fakePink([...CATALOG.map((t) => ({ ...t })), { ...OTHER_EXT }], base());
	ps.active.push("ext_status");
	apply(api, { contextWindow: 8192 }, {});
	out.noLeak = { active: sorted(ps.active), leaked: ps.active.includes("ext_status") };
}

// volta ao grande traz o que entrou no meio (MCP que conectou tarde, sem find_tools); e o que sumiu do registro fica de fora
reset();
{
	const all = [...CATALOG.map((t) => ({ ...t })), { ...LATE_MCP }];
	const { api, state: ps, all: reg } = fakePink(all, base());
	apply(api, { contextWindow: 8192 }, {});
	ps.active.push("mcp_late"); // entrou enquanto o modelo era pequeno
	reg.splice(reg.findIndex((t) => t.name === "todowrite"), 1); // e o todowrite sumiu do registro
	apply(api, { contextWindow: 200000 }, {});
	out.backMidTool = { hasLate: ps.active.includes("mcp_late"), hasTodo: ps.active.includes("todowrite"), hasSearch: ps.active.includes(SEARCH), on: state().on };
}

// execute do find_tools
reset();
{
	const reg = fakePink(CATALOG.map((t) => ({ ...t })), base());
	apply(reg.api, { contextWindow: 8192 }, {});
	mod.default(reg.api, { env: {} });
	const find = reg.state.registered;
	const res = await find.execute("id1", { query: "subagent" });
	out.executeLoad = { text: res.content[0].text, loaded: res.details.loaded, activeHas: reg.state.active.includes("subagent"), stateLoaded: [...state().loaded] };
	apply(reg.api, { contextWindow: 8192 }, {});
	out.keepLoaded = { active: sorted(reg.state.active) };
	const miss = await find.execute("id2", { query: "zzzqqq" });
	out.executeMiss = { text: miss.content[0].text, loaded: miss.details.loaded };
	const hidden = await find.execute("id3", { query: "internal hook" });
	out.executeHidden = { loaded: hidden.details.loaded };
}

// allowlist recusa: só conta como carregada o que o Pink aceitou ativar
reset();
{
	const reg = fakePink(CATALOG.map((t) => ({ ...t })), base(), { refuse: ["subagent"] });
	mod.default(reg.api, { env: {} });
	const res = await reg.state.registered.execute("id4", { query: "subagent" });
	out.refused = { loaded: res.details.loaded, inState: [...state().loaded] };
}

// registro
reset();
{
	const reg = fakePink(CATALOG.map((t) => ({ ...t })), base());
	mod.default(reg.api, { env: {} });
	out.registration = { name: reg.state.registered.name, defaultActive: reg.state.registered.defaultActive, handlers: Object.keys(reg.state.handlers).sort() };
}
reset();
console.log(JSON.stringify(out));
