// Ressalvas da revisão (1.0.98): A2 closeKept encerra os subagentes de 2º plano (late.end); A4 isProof (agentVerdict do /goal).
// Sem PTY e sem processo real: o conn é um child falso. Uso: node ressalvas_driver.mjs <pink root>. Saída: uma linha JSON.
import { EventEmitter } from "node:events";
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";

delete process.env.PINK_SUBAGENT;
register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root] = process.argv.slice(2);
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const goal = await import(pathToFileURL(path.join(root, "extensions", "pink-goal.ts")).href);
const out = {};

// A2) closeKept: com a conexão viva, o fim dos subagentes de 2º plano sai junto com o processo
const fakeConn = () => {
	const child = new EventEmitter();
	child.pid = undefined; // sem pid: não passa pelo taskkill
	child.stdin = { end: () => { child.stdinEnded = true; } };
	child.kill = () => { child.killed = true; };
	return { child, lateTimer: undefined, lateBuffer: undefined };
};
{
	let ends = 0;
	const conn = fakeConn();
	const resume = { live: conn, late: { end: () => { ends += 1; } } };
	ext.closeKept(resume);
	const primeiro = { ends, live: resume.live === undefined, stdinEnded: conn.child.stdinEnded === true, killed: conn.child.killed === true };
	ext.closeKept(resume); // de novo: nada mais acontece
	out.closeKeptComConexao = { ...primeiro, endsDepois: ends };
}
{
	let ends = 0;
	const resume = { live: undefined, late: { end: () => { ends += 1; } } };
	ext.closeKept(resume);
	out.closeKeptSemConexao = { ends };
}
{
	// sem `late` nenhum: não quebra
	let erro = false;
	try { ext.closeKept({ live: fakeConn() }); } catch { erro = true; }
	out.closeKeptSemLate = { erro };
}

// A4) isProof via agentVerdict: prova real passa; placeholder e pontuação não
const verdict = (evidence) => goal.agentVerdict(`META ATINGIDA: ${evidence}`);
out.prova = {
	dozeDoze: verdict("[12/12 passed]")?.met === true,
	cem: verdict("[100%]")?.met === true,
	evidenciaEntreColchetes: verdict("[evidência].")?.met === false,
	prova: verdict("<prova>")?.met === false,
	reticencias: verdict("...")?.met === false,
	colcheteReticencias: verdict("[…]")?.met === false,
	travessao: verdict("—")?.met === false,
	ponto: verdict("·")?.met === false,
	textoReal: verdict("npm test passou (exit 0)")?.met === true,
	semEvidencia: verdict("")?.evidence === "sem evidência",
};

console.log(JSON.stringify(out));
