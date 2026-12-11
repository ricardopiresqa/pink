// fila da lateral (1.0.94): sessão que terminou, perguntou ou deu erro sobe, a mais recente em cima. Uso: node fila_lateral_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import path from "node:path";

const [root] = process.argv.slice(2);
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const make = (n, extra = {}) => ({ title: `pink - sessao${n} - pasta${n}`, started: Date.parse("2026-12-11T10:00:00"), cwd: `C:\\proj\\pasta${n}`, ...extra });
const ordem = (sessions, active = 0) => {
	const { lines } = mux.sidebar({ sessions, active, width: 30, rows: 60 });
	return [...strip(lines.join("\n")).matchAll(/(?:sessao|pasta)(\d)/g)].map((m) => Number(m[1])).filter((n, i, all) => all.indexOf(n) === i);
};
const out = {};
out.semAviso = ordem([make(1), make(2), make(3), make(4)]);
out.doisAvisos = ordem([make(1), make(2, { attention: true, surfaced: 100 }), make(3), make(4, { attention: true, surfaced: 200 })]);
out.erroMaisRecente = ordem([make(1), make(2, { attention: true, surfaced: 100 }), make(3, { program: { state: "error" }, surfaced: 300 }), make(4, { attention: true, surfaced: 200 })]);
out.vistaVoltaAoLugar = ordem([make(1), make(2, { attention: false, surfaced: 100 }), make(3), make(4, { attention: true, surfaced: 200 })]);
out.agenteFicaNoGrupoDele = ordem([make(1), make(2, { agent: "claude", attention: true, surfaced: 500 }), make(3), make(4, { attention: true, surfaced: 200 })]);
out.fechadaNaoSobe = ordem([make(1), make(2, { attention: true, surfaced: 100, exited: true }), make(3)]);
const s = { working: true };
mux.onSignal(s, "idle", false);
out.onSignalMarca = s.attention === true && typeof s.surfaced === "number";
const b = {};
mux.onSignal(b, "bell", false);
out.bellMarca = b.attention === true && typeof b.surfaced === "number";
const bg = { subagents: 1 };
mux.onBackground(bg, { kind: "subagents", count: 0 }, false);
out.backgroundMarca = bg.attention === true && typeof bg.surfaced === "number";
const seen = { attention: true, surfaced: 100 };
mux.markSeen(seen);
out.vistaLimpaAviso = seen.attention === false && seen.surfaced === undefined;
console.log(JSON.stringify(out));
