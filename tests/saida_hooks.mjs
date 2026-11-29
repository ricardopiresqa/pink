import { pathToFileURL } from "node:url";
export async function resolve(specifier, context, next) {
  if (specifier.endsWith("subagent/external.ts")) return { url: pathToFileURL(process.env.SAIDA_STUB).href, shortCircuit: true };
  return next(specifier, context);
}
