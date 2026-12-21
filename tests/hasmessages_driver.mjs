// hasMessages(ctx) de extensions/pink-ui.ts com sessões falsas. Uso: node hasmessages_driver.mjs <pink-ui.ts>.
import { pathToFileURL } from "node:url";
import fs from "node:fs";

const file = process.argv[2];
const copy = file.replace(/\.ts$/, ".hasmessages.driver.mts");
fs.copyFileSync(file, copy);
let ui;
try {
  ui = await import(pathToFileURL(copy).href);
} finally {
  fs.rmSync(copy, { force: true });
}

const ctxWith = (entries) => ({ sessionManager: { getEntries: () => entries } });
const out = {};
out.empty = ui.hasMessages(ctxWith([]));
out.onlyModel = ui.hasMessages(ctxWith([{ type: "model_change", id: "m" }]));
out.otherCustom = ui.hasMessages(ctxWith([{ type: "custom_message", customType: "outra-coisa" }]));
out.pedido = ui.hasMessages(ctxWith([{ type: "custom_message", customType: "pink-agente-pedido" }]));
out.message = ui.hasMessages(ctxWith([{ type: "message", message: { role: "assistant" } }]));
out.getEntriesThrows = ui.hasMessages({ sessionManager: { getEntries: () => { throw new Error("ctx is stale"); } } });
out.pinkAgenteOnly = ui.hasMessages(ctxWith([{ type: "custom_message", customType: "pink-agente" }]));

process.stdout.write(JSON.stringify(out) + "\n");
