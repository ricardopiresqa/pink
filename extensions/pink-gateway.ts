// Modelos do gateway Thoth sem editar arquivo (card 1dfwh7kh7q3): ao abrir, pergunta ao provedor "thoth" do models.json
// quais modelos ele serve (GET <baseUrl>/models) e registra todos. O gateway é quem manda: thoth-pro aparece quando a VPS o liga.
// Sem rede, resposta ruim ou provedor ausente: nada muda e vale o models.json. A chave nunca é lida aqui: o mesmo texto
// ($VAR, !comando) volta para o Pink resolver. Desligar: PINK_GATEWAY_MODELS=0.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROVIDER = "thoth";
const TIMEOUT_MS = 3000;
const agentDir = (env = process.env) => env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent");

// ids novos viram cópia do primeiro modelo conhecido do provedor (mesmas capacidades); os que já existem ficam como estão
export function mergeModels(known, ids) {
	const base = known[0] ?? { id: "", name: "", input: ["text"] };
	const out = [...known];
	for (const id of ids) {
		if (typeof id !== "string" || !/^[A-Za-z0-9._:/-]{1,80}$/.test(id) || out.some((m) => m.id === id)) continue;
		out.push({ ...base, id, name: id, reasoning: true }); // reasoning: liga o seletor de esforço, que o gateway lê como perfil
	}
	return out;
}

export function parseModelIds(body) {
	return Array.isArray(body?.data) ? body.data.map((m) => m?.id).filter((id) => typeof id === "string") : [];
}

export default async function (pink, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
	if (env.PINK_GATEWAY_MODELS === "0") return;
	try {
		const cfg = JSON.parse(fs.readFileSync(path.join(agentDir(env), "models.json"), "utf8"))?.providers?.[PROVIDER];
		if (!cfg?.baseUrl || !Array.isArray(cfg.models) || !cfg.models.length) return;
		let key = typeof cfg.apiKey === "string" ? cfg.apiKey : "";
		// só leitura do que o próprio Pink resolveria: $VAR; !comando e literal ficam para o Pink (sem /models autenticado)
		const m = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(key);
		key = m ? env[m[1]] ?? "" : "";
		const res = await fetchImpl(`${String(cfg.baseUrl).replace(/\/+$/, "")}/models`, {
			headers: key ? { Authorization: `Bearer ${key}` } : {},
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) return;
		const models = mergeModels(cfg.models, parseModelIds(await res.json()));
		if (models.length === cfg.models.length) return;
		pink.registerProvider(PROVIDER, { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, ...(cfg.headers ? { headers: cfg.headers } : {}), api: cfg.api ?? "openai-completions", models });
	} catch {
		// gateway fora do ar: segue com o models.json
	}
}
