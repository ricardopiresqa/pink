// Hook de resolução só do driver de Meus agentes: pacotes que o repo não instala (typebox, pi-tui) saem da pasta de
// dependências do Pink instalado (PINK_DEPS_DIR), para o driver importar os módulos reais.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(pathToFileURL(`${process.env.PINK_DEPS_DIR}/index.js`).href);

export async function resolve(specifier, context, next) {
	if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("file:") || specifier.startsWith("node:")) return next(specifier, context);
	try {
		return await next(specifier, context);
	} catch {
		return { url: pathToFileURL(require.resolve(specifier)).href, shortCircuit: true, format: undefined };
	}
}
