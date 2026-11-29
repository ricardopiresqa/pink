// Logo com degradê, barra de baixo com modelo e etapa com falha: dirige extensions/pink-ui.ts sem o runtime do Pi.
// Uso: node layout_driver.mjs <pink-ui.ts>. Quem chama controla NO_COLOR no ambiente do processo.
import { pathToFileURL } from "node:url";
import fs from "node:fs";

const file = process.argv[2];
const copy = file.replace(/\.ts$/, ".layout.driver.mjs");
fs.copyFileSync(file, copy);
const ui = await import(pathToFileURL(copy).href);
fs.unlinkSync(copy);

const plain = { fg: (_n, text) => text, bg: (_n, text) => text };
const out = { noColorSet: process.env.NO_COLOR !== undefined };

// logo: sem sweep, com sweep 0.5 e 0
out.logoPlain = ui.logoLines(plain, 100).join("\n");
out.logoSweep = ui.logoLines(plain, 100, 0.5).join("\n");
out.logoSweep0 = ui.logoLines(plain, 100, 0).join("\n");
out.logoVisibleSweep = ui.logoLines(plain, 100, 0.5).map(ui.visible);
out.logoVisiblePlain = ui.logoLines(plain, 100).map(ui.visible);

// barra de baixo
const data = { agent: "build", model: "claude-x-1", folder: "C:\\proj", branch: "main" };
out.bottom90 = ui.bottomBar({ theme: plain, width: 90, rows: 1, data }).map((l) => l.trimEnd()).join("\n");
out.bottom80 = ui.bottomBar({ theme: plain, width: 80, rows: 1, data }).map((l) => l.trimEnd()).join("\n");

// etapas com falha
const failTrail = [{ key: "map", detail: "TODO", count: 1, failed: true }, { key: "build", detail: "a.ts", count: 1 }];
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
out.failDone = ui.stageLines(plain, failTrail, { now: 500, done: { at: 0, summary: "x" }, width: 80 }).map(strip);
out.failRunning = ui.stageLines(plain, failTrail, { now: 0, width: 80 }).map(strip);

process.stdout.write(JSON.stringify(out) + "\n");
