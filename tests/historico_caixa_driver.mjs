// Historico e caixa da tela inicial: dirige extensions/pink-ui.ts sem o runtime do Pi e imprime os fatos (JSON).
// tests/test_historico_caixa.py faz as asserções. Argumentos: <pink-ui.ts> <pasta temporária>.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";

const [file, scratch] = process.argv.slice(2);
// o módulo é TypeScript: carrega uma cópia temporária .mjs ao lado, como o driver do f50
const copy = file.replace(/\.ts$/, ".historico.driver.mts");
fs.copyFileSync(file, copy);
let ui;
try {
  ui = await import(pathToFileURL(copy).href);
} finally {
  fs.rmSync(copy, { force: true });
}

const plain = { fg: (_n, t) => t, bg: (_n, t) => t };
const out = {};

// -- histórico em disco
const dir = path.join(scratch, "nova", "pasta");
const f = path.join(dir, "historico.json");
out.savedOk = (() => { ui.saveHistory(["um", "dois"], f); return fs.existsSync(f); })();
out.roundtrip = ui.loadHistory(f);
out.mkdirCreated = fs.existsSync(dir);

const many = Array.from({ length: 150 }, (_, i) => `cmd ${i}`);
ui.saveHistory(many, f);
out.limitLoaded = ui.loadHistory(f).length;
out.limitValue = ui.HISTORY_MAX;
out.limitFirst = ui.loadHistory(f)[0];

out.missing = ui.loadHistory(path.join(scratch, "nao-existe.json"));
const corrupt = path.join(scratch, "corrompido.json");
fs.writeFileSync(corrupt, "{ isto não é json");
out.corrupt = ui.loadHistory(corrupt);
const notList = path.join(scratch, "objeto.json");
fs.writeFileSync(notList, JSON.stringify({ a: 1 }));
out.notList = ui.loadHistory(notList);
const mixed = path.join(scratch, "misto.json");
fs.writeFileSync(mixed, JSON.stringify(["ok", 7, null, "", "   ", { x: 1 }, "também"]));
out.filtered = ui.loadHistory(mixed);

// caminho segue PINK_CODING_AGENT_DIR (o ambiente é passado pelo teste)
out.pathFromEnv = ui.historyFile(process.env);
out.pathFallbackHasPink = ui.historyFile({}).includes(path.join(".pink", "agent"));

// -- caixa da tela inicial
const content = ["abc"];
const withMic = ui.inputBox({ theme: plain, content, width: 60, label: "thoth  provider", hints: "", mic: "MIC" });
const noMic = ui.inputBox({ theme: plain, content, width: 60, label: "thoth  provider", hints: "" });
const defaultHints = ui.inputBox({ theme: plain, content, width: 60, label: "thoth  provider" });
out.boxWithMic = withMic.map((line) => line.trimEnd());
out.boxNoMic = noMic.map((line) => line.trimEnd());
out.boxDefault = defaultHints.map((line) => line.trimEnd());
out.hintsLine = ui.hintsLine({ theme: plain, width: 400 });
out.boxHintsDefault = ui.BOX_HINTS;

process.stdout.write(JSON.stringify(out) + "\n");
