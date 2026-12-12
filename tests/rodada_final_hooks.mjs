// Hook de teste (rodada final): só o pink-roteamento.mjs enxerga um node:fs cujo linkSync falha, para forçar a cópia sem hard link.
export async function resolve(specifier, context, next) {
	if (specifier === "node:fs" && context.parentURL?.endsWith("/extensions/pink-roteamento.mjs")) {
		return { url: new URL("./rodada_final_fs_sem_link.mjs", import.meta.url).href, shortCircuit: true };
	}
	return next(specifier, context);
}
