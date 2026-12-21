// Rastro de etapas: dirige extensions/pink-ui.ts sem o runtime do Pi e imprime os fatos (JSON).
// tests/test_etapas.py faz as asserções. Argumento: <pink-ui.ts>.
import { pathToFileURL } from "node:url";
import fs from "node:fs";

const file = process.argv[2];
// o módulo é TypeScript: carrega uma cópia temporária .mjs ao lado, como o driver do f50
const copy = file.replace(/\.ts$/, ".etapas.driver.mts");
fs.copyFileSync(file, copy);
let ui;
try {
  ui = await import(pathToFileURL(copy).href);
} finally {
  fs.rmSync(copy, { force: true });
}

// tema que emite códigos de cor (como o real), para provar que NO_COLOR tira os das etapas
const colored = { fg: (_n, text) => `\x1b[2m${text}\x1b[22m`, bg: (_n, text) => text };
const out = {};

// -- stageOf
const cases = {
	grep: ui.stageOf("grep", { pattern: "TODO" }),
	find: ui.stageOf("find", { path: "src" }),
	ls: ui.stageOf("ls", { path: "src" }),
	read: ui.stageOf("read", { path: "C:\\proj\\src\\app.py" }),
	edit: ui.stageOf("edit", { path: "src/a.ts" }),
	write: ui.stageOf("write", { path: "src/b.ts" }),
	bashTest: ui.stageOf("bash", { command: "npm test" }),
	bashPytest: ui.stageOf("bash", { command: "pytest -q" }),
	bashGit: ui.stageOf("bash", { command: "git status" }),
	unknown: ui.stageOf("ferramenta_x", {}),
};
out.stageOf = cases;

// -- pushStage
const once = ui.pushStage([], { key: "map", detail: "a" });
const same = ui.pushStage(once, { key: "map", detail: "b" });
const sameTwice = ui.pushStage(same, { key: "map", detail: "c" });
out.sameStage = { lines: sameTwice.length, detail: sameTwice[0].detail, count: sameTwice[0].count };

let trail = [];
const keys = ["map", "investigate", "build", "validate", "command", "answer", "map", "build", "investigate"];
for (const key of keys) trail = ui.pushStage(trail, { key, detail: key });
out.limitLines = trail.length;
out.limitLast = trail.at(-1).key;

// -- stageLines
const sample = [
	{ key: "map", detail: "TODO", count: 1 },
	{ key: "investigate", detail: "app.py", count: 2 },
	{ key: "build", detail: "a.ts", count: 1 },
];
const width = 60;
out.animNow1 = ui.stageLines(colored, sample, { now: 0, width });
out.animNow2 = ui.stageLines(colored, sample, { now: 110, width });
out.stillNow1 = ui.stageLines(colored, sample, { now: 0, still: true, width });
out.stillNow2 = ui.stageLines(colored, sample, { now: 1100, still: true, width });
out.reducedEnv = (() => {
	process.env.PINK_REDUCED_MOTION = "1";
	const lines = ui.stageLines(colored, sample, { now: 0, width: 60, still: !!process.env.PINK_REDUCED_MOTION });
	const again = ui.stageLines(colored, sample, { now: 1100, width: 60, still: !!process.env.PINK_REDUCED_MOTION });
	delete process.env.PINK_REDUCED_MOTION;
	return { same: lines.at(-1) === again.at(-1), lines };
})();

// NO_COLOR: a cor das etapas vem de rgb(), que lê o ambiente na hora da chamada
process.env.NO_COLOR = "1";
out.noColor = ui.stageLines(colored, sample, { now: 0, width });
delete process.env.NO_COLOR;

const long = [{ key: "investigate", detail: "x".repeat(200), count: 1 }, { key: "build", detail: "y".repeat(200), count: 1 }];
out.widths = ui.stageLines(colored, long, { now: 0, width: 40 }).map((line) => ui.visible(line));
out.width = 40;

// -- respiração, brilho e fechamento (Renoir)
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
out.breathe0 = ui.breathe(0);
out.breathe1600 = ui.breathe(1600);
out.breathe800 = ui.breathe(800);
out.breathe80 = ui.breathe(80);
out.shimmerPlain = strip(ui.shimmer("Executando comando", [255, 170, 140], 0));
out.shimmer0 = ui.shimmer("Executando comando", [255, 170, 140], 0);
out.shimmer166 = ui.shimmer("Executando comando", [255, 170, 140], 166);

const doneState = { at: 1000, summary: "3 s · 120 tokens" };
out.doneAt = ui.stageLines(colored, sample, { now: 1000, done: doneState, width: 80 }).map(strip);
out.doneMid = ui.stageLines(colored, sample, { now: 1060, done: doneState, width: 80 }).map(strip);
out.doneAfter = ui.stageLines(colored, sample, { now: 3000, done: doneState, width: 80 }).map(strip);
out.doneStill = ui.stageLines(colored, sample, { now: 1060, still: true, done: doneState, width: 80 }).map(strip);

// caixa: barra com barRgb e a cor accent do tema sem barRgb
const accentTheme = { fg: (name, text) => (name === "accent" ? `<accent>${text}</>` : text), bg: (_n, text) => text };
const boxRgb = ui.inputBox({ theme: accentTheme, content: ["abc"], width: 60, label: "x", hints: "", barRgb: [1, 2, 3] });
const boxAccent = ui.inputBox({ theme: accentTheme, content: ["abc"], width: 60, label: "x", hints: "" });
out.barRgbRows = boxRgb.filter((line) => line.includes("▌"));
out.barAccentRows = boxAccent.filter((line) => line.includes("▌"));

// código de saída diferente de 0 é falha (owner 2026-11-29); a etapa atual leva o status e não repete o comando
out.exitFailed = ["x\nExit code: 1", "ok\nExit code: 0", "exit status 2", "fala de exit code 1 no meio\nmais", ""].map(ui.exitFailed);
out.trailFailed = ui.trailOf({ messages: [{ content: [{ type: "toolCall", name: "bash", arguments: { command: "npm test" }, output: "falhou\nExit code: 1" }] }] }).at(-1).failed === true;
out.liveStatus = ui.stageLines(colored, sample, { now: 0, width: 80, status: "15s · ↓ 739 tokens" }).map(strip);

// /efeitos: grava num diretório isolado e troca as variáveis que os efeitos já leem
{
  const env = { PINK_CODING_AGENT_DIR: fs.mkdtempSync((await import("node:os")).default.tmpdir() + "/pink-efeitos-") };
  out.effects = [ui.saveEffects("simples", env), env.PINK_REDUCED_MOTION, env.NO_COLOR, ui.saveEffects("completo", env), env.PINK_REDUCED_MOTION ?? null, env.NO_COLOR ?? null, ui.saveEffects("nada", env), JSON.parse(fs.readFileSync(ui.effectsFile(env), "utf8")).effects];
  fs.rmSync(env.PINK_CODING_AGENT_DIR, { recursive: true, force: true });
}process.stdout.write(JSON.stringify(out) + "\n");
