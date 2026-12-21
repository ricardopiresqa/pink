// Retomada aninhada (Pink, card 1dfwh7kh4bu): originalAsk e resumeText sobre texto já retomado.
// Uso: node retomada_driver.mjs <pink root>. Mesmo carregamento do queda_driver.mjs, sem sessão.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "retomada-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const stubFile = path.join(scratch, "external.mjs");
fs.writeFileSync(stubFile, "import { DatabaseSync } from \"node:sqlite\";\nexport const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, viaAgent = () => undefined, warmKept = () => {}, setKeptModel = () => false, remoteDb = (file) => ({ prepare: (sql) => ({ all: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).all(...p); } finally { d.close(); } }, get: async (...p) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare(sql).get(...p) ?? undefined; } finally { d.close(); } } }), close() {} });\n");
register(new URL("./saida_hooks.mjs", import.meta.url), { data: { stub: stubFile } });
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);

const out = {};
out.simples = mod.originalAsk("faça X");
const queda = mod.resumeText("faça X", true);
out.umaQueda = mod.originalAsk(queda);
out.umaQuedaRetomada = mod.resumeText(queda, true);
out.umaQuedaPedidos = (out.umaQuedaRetomada.match(/Pedido: /g) ?? []).length;
// três retomadas aninhadas, queda e trava misturadas (a pedido original é "sim")
const trava = mod.resumeText("sim", false);
const aninhada1 = mod.resumeText("sim", true);
const aninhada2 = mod.resumeText(aninhada1, true);
const aninhada3 = mod.resumeText(aninhada2, false);
out.aninhadaOriginal = mod.originalAsk(aninhada3);
out.aninhadaTrava = mod.originalAsk(mod.resumeText(trava, true));
out.aninhadaPedidos = (mod.resumeText(aninhada3, true).match(/Pedido: /g) ?? []).length;
out.aninhadaFim = mod.resumeText(aninhada3, true).endsWith("Pedido: sim");
out.aninhadaEspaco = (aninhada3.match(/\n\n(?:Pedido|Request): /g) ?? []).length;

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
