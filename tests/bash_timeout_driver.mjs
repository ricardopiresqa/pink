// Executa a ferramenta bash do PACOTE CONSTRUIDO (chunk que exporta createBashTool) e imprime o resultado em JSON.
// tests/test_bash_timeout_1118.py faz as asserções. Argumentos: <chunk.js do pacote> <pasta de trabalho> <json>.
// json: { command, timeout?, fastMs?, fastTo? }. fastMs: o timer de ESSE valor (em ms) é encurtado para fastTo ms,
// e o driver anota o atraso pedido; assim o limite padrão (120 s) é provado sem esperar 120 s. Sem fastMs, nada é trocado.
import { pathToFileURL } from "node:url";

const [chunk, cwd, raw] = process.argv.slice(2);
// o json vai em base64 (prefixo "b64:") para não depender de aspas do shell
const spec = JSON.parse(raw.startsWith("b64:") ? Buffer.from(raw.slice(4), "base64").toString("utf8") : raw);
const mod = await import(pathToFileURL(chunk).href);
const tool = mod.createBashTool(cwd);

const pedidos = [];
const realSetTimeout = globalThis.setTimeout;
if (spec.fastMs) {
	globalThis.setTimeout = (fn, ms, ...rest) => {
		if (ms >= 1000) pedidos.push(ms);
		if (ms === spec.fastMs) return realSetTimeout(fn, spec.fastTo ?? 1000, ...rest);
		return realSetTimeout(fn, ms, ...rest);
	};
}

const params = { command: spec.command };
if (spec.timeout !== undefined) params.timeout = spec.timeout;
const t0 = Date.now();
let text = null, erro = null;
try {
	const res = await tool.execute("tifa-1", params, undefined, () => {}, undefined);
	text = (res?.content ?? []).map((c) => c.text ?? "").join("\n");
} catch (e) {
	erro = String(e?.message ?? e);
}
const decorrido = Date.now() - t0;
const schema = JSON.stringify(tool.parameters ?? null);
process.stdout.write(JSON.stringify({ decorridoMs: decorrido, texto: text, erro, descricao: tool.description, schema, pedidos }) + "\n");
process.exit(0);
