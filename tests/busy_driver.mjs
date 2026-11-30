// Agente que trabalha na lateral (pink-ui, 1.0.42): o quadro animado no lugar do "●"; equipe (◆) não anima.
// Uso: node busy_driver.mjs <extensions dir>
import { pathToFileURL } from "node:url";
import path from "node:path";

const dir = process.argv[2];
const ui = await import(pathToFileURL(path.join(dir, "pink-ui.ts")).href);
const plain = { fg: (_n, text) => text, bg: (_n, text) => text, bold: (text) => text };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const agents = [
	{ slug: "revisor", name: "Revisor", description: "revisa", model: "p/x", color: "rosa" },
	{ slug: "tradutor", name: "Tradutor", description: "traduz", model: "x/y", color: "ceu" },
	{ slug: "equipe:time", name: "Time", description: "equipe", model: "p/x", color: "rosa", team: true },
];
const line = (busy, now) => ui.ownAgentLines({ theme: plain, agents, open: true, width: 40, busy, now }).map(strip);
const mark = (text) => text.slice(0, 1); // linha da lista: o ponto vem na primeira coluna
const colMark = (text) => text.slice(2, 3); // linha da coluna: "│ " antes do ponto
const out = {};
const idle = line(undefined, 0);
out.idleDots = [mark(idle[1]), mark(idle[2])];
const busyA = line(new Set(["revisor"]), 0);
const busyB = line(new Set(["revisor"]), 125);
out.busyMarkNow0 = mark(busyA[1]);
out.busyMarkNow125 = mark(busyB[1]);
out.busyExpectedNow0 = ui.agentMark(undefined, 0);
out.busyExpectedNow125 = ui.agentMark(undefined, 125);
out.busyOthersDot = mark(busyA[2]);
out.teamDiamondWhenBusy = mark(line(new Set(["time"]), 0)[3]);
out.teamDiamondWhenBusyLater = mark(line(new Set(["time"]), 125)[3]);
// rightColumn monta o conjunto: sem marca ou "●" contam; ✓ e ✗ (DAG) não contam
const col = (list) => ui.rightColumn({ theme: plain, width: 40, height: 40, data: { input: 0, output: 0, cost: 0, now: 0, own: agents, ownOpen: true, agents: list, hits: {} } }).map(strip);
const revisorLine = (list) => col(list).find((l) => l.includes("Revisor")) ?? "";
out.colDotBusy = colMark(revisorLine([{ agent: "Revisor", task: "t", started: 0 }]));
out.colDotBusyWithMark = colMark(revisorLine([{ agent: "Revisor", task: "t", started: 0, mark: "●" }]));
out.colCheckNotBusy = colMark(revisorLine([{ agent: "Revisor", task: "t", started: 0, mark: "✓" }]));
out.colErrNotBusy = colMark(revisorLine([{ agent: "Revisor", task: "t", started: 0, mark: "✗" }]));
out.colCaseInsensitive = colMark(revisorLine([{ agent: "REVISOR", task: "t", started: 0 }]));
process.stdout.write(JSON.stringify(out) + "\n");
