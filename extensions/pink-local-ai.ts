// IA local sem editar arquivo (card 1dfwh7kj9v6): ao abrir, pergunta ao LM Studio (/api/v0/models) e ao Ollama (/api/tags)
// quais modelos eles têm e registra cada um com a janela de contexto que o próprio servidor informa. Sem resposta, nada
// muda e vale o models.json. Provedor já escrito no models.json: apiKey, headers e modelos de lá ficam; os detectados se somam.
// Desligar: PINK_LOCAL_AI=0. Outro endereço: LMSTUDIO_BASE_URL e OLLAMA_HOST (o mesmo do Ollama, com ou sem http://).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TIMEOUT_MS = 1500;
// shortcut: modelo não carregado no LM Studio só informa o máximo; o teto evita prometer 1M de contexto que o servidor não abre
const CONTEXT_CAP = 131072;
// Ollama sem num_ctx no modelo abre o padrão do servidor (OLLAMA_CONTEXT_LENGTH, senão 4096) e corta o resto em silêncio
const OLLAMA_DEFAULT_CTX = 4096;
const MAX_TOKENS = 16384;
const ID = /^[A-Za-z0-9._:/@-]{1,120}$/;
const agentDir = (env) => env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent");
const root = (url) => {
	const u = String(url).trim().replace(/\/+$/, "").replace(/\/v1$/, "");
	return (/^https?:\/\//.test(u) ? u : `http://${u}`).replace("//0.0.0.0", "//127.0.0.1"); // OLLAMA_HOST=0.0.0.0 é endereço de escuta, não de conexão
};
const positive = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

function model(id, contextWindow, input, reasoning) {
	return { id, name: `${id} (local)`, reasoning, input, contextWindow, maxTokens: Math.min(MAX_TOKENS, contextWindow), cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
}

export function parseLmStudio(body) {
	if (!Array.isArray(body?.data)) return [];
	return body.data.flatMap((m) => {
		if (typeof m?.id !== "string" || !ID.test(m.id) || (m.type !== "llm" && m.type !== "vlm")) return [];
		const loaded = m.state === "loaded" ? positive(m.loaded_context_length) : 0;
		const ctx = loaded || Math.min(positive(m.max_context_length) || CONTEXT_CAP, CONTEXT_CAP);
		return [model(m.id, ctx, m.type === "vlm" ? ["text", "image"] : ["text"], true)];
	});
}

// show = resposta do POST /api/show; num_ctx em parameters é o que o servidor abre de fato; sem ele vale o padrão do servidor, até o máximo do modelo
export function parseOllama(name, show, serverCtx = OLLAMA_DEFAULT_CTX) {
	if (typeof name !== "string" || !ID.test(name) || !show) return []; // sem /api/show não dá para saber se é embedding
	const caps = Array.isArray(show?.capabilities) ? show.capabilities : [];
	if (caps.includes("embedding") && !caps.includes("completion")) return [];
	const numCtx = positive(Number(/(?:^|\n)\s*num_ctx\s+(\d+)/.exec(String(show?.parameters ?? ""))?.[1]));
	const info = show?.model_info && typeof show.model_info === "object" ? show.model_info : {};
	const max = positive(Number(Object.entries(info).find(([k]) => k.endsWith(".context_length"))?.[1]));
	const ctx = numCtx || Math.min(max || serverCtx, serverCtx);
	return [model(name, ctx, caps.includes("vision") ? ["text", "image"] : ["text"], caps.includes("thinking"))];
}

// modelos do models.json primeiro; o mesmo id ganha só o contexto detectado; ids novos entram no fim
export function mergeModels(known, detected) {
	const out = known.map((k) => {
		const d = detected.find((m) => m.id === k.id);
		return d ? { ...k, contextWindow: d.contextWindow, maxTokens: Math.min(k.maxTokens ?? d.maxTokens, d.contextWindow) } : k;
	});
	for (const d of detected) if (!known.some((k) => k.id === d.id)) out.push(d);
	return out;
}

function register(pink, name, cfg, defaults, detected) {
	if (!detected.length) return;
	pink.registerProvider(name, {
		baseUrl: cfg.baseUrl ?? defaults.baseUrl,
		api: cfg.api ?? "openai-completions",
		apiKey: cfg.apiKey ?? defaults.apiKey,
		...(cfg.headers ? { headers: cfg.headers } : {}),
		models: mergeModels(Array.isArray(cfg.models) ? cfg.models : [], detected),
	});
}

async function getJson(fetchImpl, url, init = {}) {
	const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}

async function lmStudio(pink, env, fetchImpl, cfg) {
	const base = root(cfg.baseUrl || env.LMSTUDIO_BASE_URL || "http://localhost:1234"); // pergunta ao mesmo servidor que vai atender
	const detected = parseLmStudio(await getJson(fetchImpl, `${base}/api/v0/models`));
	register(pink, "lmstudio", cfg, { baseUrl: `${base}/v1`, apiKey: "lm-studio" }, detected);
}

async function ollama(pink, env, fetchImpl, cfg) {
	const base = root(cfg.baseUrl || env.OLLAMA_HOST || "http://localhost:11434");
	const serverCtx = positive(Number(env.OLLAMA_CONTEXT_LENGTH)) || OLLAMA_DEFAULT_CTX;
	const tags = await getJson(fetchImpl, `${base}/api/tags`);
	const names = Array.isArray(tags?.models) ? tags.models.map((m) => m?.name ?? m?.model) : [];
	const shows = await Promise.allSettled(names.map((n) => getJson(fetchImpl, `${base}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: n }) })));
	const detected = names.flatMap((n, i) => parseOllama(n, shows[i].status === "fulfilled" ? shows[i].value : null, serverCtx));
	register(pink, "ollama", cfg, { baseUrl: `${base}/v1`, apiKey: "ollama" }, detected);
}

export default async function (pink, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
	if (env.PINK_LOCAL_AI === "0") return;
	let providers = {};
	try {
		providers = JSON.parse(fs.readFileSync(path.join(agentDir(env), "models.json"), "utf8"))?.providers ?? {};
	} catch {
		// sem models.json: detecta assim mesmo
	}
	// servidor fora do ar ou resposta ruim: aquele provedor fica como está no models.json
	await Promise.allSettled([lmStudio(pink, env, fetchImpl, providers.lmstudio ?? {}), ollama(pink, env, fetchImpl, providers.ollama ?? {})]);
}
