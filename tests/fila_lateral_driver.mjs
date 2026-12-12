// fila da lateral (1.0.94; 1.0.98: ver não muda a ordem): sessão que terminou, perguntou ou deu erro sobe, a mais recente em cima. Uso: node fila_lateral_driver.mjs <pink root>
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
out.vistaNaoMudaOrdem = ordem([make(1), make(2, { attention: false, surfaced: 100 }), make(3), make(4, { attention: true, surfaced: 200 })]);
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
out.vistaSoTiraDestaque = seen.attention === false && seen.surfaced === 100;

// fila com o contador real do mux (onSignal/surface): 2 conclui, depois 3, depois 1 => 1, 3, 2
const [s1, s2, s3, s4] = [make(1), make(2), make(3), make(4)];
const concluiu = (session, isActive = false) => { session.working = true; mux.onSignal(session, "idle", isActive); };
concluiu(s2); concluiu(s3); concluiu(s1);
const antes = ordem([s1, s2, s3, s4]);
out.filaReal = antes;
const posicaoAntes = s1.surfaced;
mux.markSeen(s1); // ver a sessão do topo: só tira o destaque
out.filaVerNaoMuda = ordem([s1, s2, s3, s4]);
out.filaVerTiraDestaque = s1.attention === false && s1.surfaced === posicaoAntes;
concluiu(s2); // nova conclusão de outra sessão sobe acima
out.filaNovaSobe = ordem([s1, s2, s3, s4]);
concluiu(s3); // e a seguinte empilha por cima das outras
out.filaEmpilha = ordem([s1, s2, s3, s4]);
concluiu(s4, true); // sessão ativa que termina não sobe (a pessoa já está vendo)
out.filaAtivaNaoSobe = ordem([s1, s2, s3, s4]);
console.log(JSON.stringify(out));
