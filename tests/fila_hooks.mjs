// Hook de resolução só do driver da fila (fila_ctrl_enter_driver.mjs): o pink-agente.ts importa arquivos de
// examples/extensions/subagent/, que só existem no pacote construído. Na árvore-fonte, cada um aponta para o arquivo
// que o build copia (rebrand.json, add_files). Não grava nada no produto.
import { pathToFileURL } from "node:url";
import path from "node:path";

const COPIAS = {
	"subagent/external.ts": "extensions/pink-external-agents.ts",
	"subagent/background.ts": "extensions/pink-subagent-bg.ts",
};

export async function resolve(specifier, context, next) {
	const raiz = process.env.FILA_PINK_ROOT;
	const chave = Object.keys(COPIAS).find((k) => specifier.endsWith(k));
	if (chave && raiz) return { url: pathToFileURL(path.join(raiz, COPIAS[chave])).href, shortCircuit: true, format: undefined };
	return next(specifier, context);
}
