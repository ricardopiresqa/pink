import { pathToFileURL } from "node:url";
let stub = process.env.SAIDA_STUB;
export function initialize(data) {
  if (data?.stub) stub = data.stub;
}
export async function resolve(specifier, context, next) {
  if (specifier.endsWith("subagent/external.ts")) return { url: pathToFileURL(stub).href, shortCircuit: true };
  if (specifier.endsWith("subagent/background.ts")) return { url: new URL("../extensions/pink-subagent-bg.ts", import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
