// Revisão final (owner 2026-12-11): fim da rodada dos processos (Claude, Codex, ACP), subagente sem falha, histórico do OpenCode
// num SQLite de verdade, prova do /goal, lateral do mux. Processos falsos (EventEmitter). Uso: node revisao_final_driver.mjs <raiz do Pink> <pasta base>.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

process.env.PINK_DEPS_DIR = process.env.PINK_DEPS_DIR || "C:\\Users\\rixar\\.thoth\\pink\\node_modules"; // o equipe_hooks lê no import
register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root, base] = process.argv.slice(2);
const at = (file) => pathToFileURL(path.join(root, file)).href;
const ext = await import(at("extensions/pink-external-agents.ts"));
const sess = await import(at("extensions/pink-sessoes-externas.ts"));
const goal = await import(at("extensions/pink-goal.ts"));
const mux = await import(at("mux/pink.mjs"));
const out = {};
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const within = (promise, ms = 4000) => Promise.race([promise, tick(ms).then(() => "timeout")]);

// processo falso: stdin/stdout/stderr e close no comando do teste
function fakeChild() {
	const child = new EventEmitter();
	child.stdin = { written: [], write(s) { this.written.push(String(s)); return true; }, end() {} };
	child.stdout = new EventEmitter();
	child.stdout.setEncoding = () => {};
	child.stderr = new EventEmitter();
	child.pid = 4242;
	child.exitCode = null;
	child.killed = false;
	child.kill = () => {
		child.killed = true;
		setTimeout(() => child.emit("close", 1), 5); // o processo de verdade fecha depois do kill
		return true;
	};
	return child;
}
// o fim da mensagem enxerga o fim do processo pelo late (lateTurn de pink-agente), que aqui só conta
const lateTurn = () => {
	const late = { ends: 0, fresh: () => ({ messages: [], subagents: {} }), deliver() {}, touch() {}, end() { late.ends++; } };
	return late;
};
const extras = { mcp: {}, instructions: "regras de teste" };
const claude = { name: "claude", external: "claude", command: "claude", args: [], extras, single: true };
const codex = { name: "codex", external: "codex", command: "codex", args: [], extras, single: true };
const acp = { name: "opencode", external: "opencode", command: "opencode", args: ["acp"], extras, single: true };

// 1) fechamento do processo liga o late.end (e marca processo morto), no Claude, no Codex e no ACP
{
	const late = lateTurn();
	const resume = { late, keep: true };
	const child = fakeChild();
	ext.openClaude(claude, base, () => child, resume);
	child.emit("close", 0);
	out.claudeClose = { ends: late.ends, dead: resume.dead === true, live: resume.live === undefined };
}
{
	const late = lateTurn();
	const resume = { late, keep: true };
	const child = fakeChild();
	setTimeout(() => child.emit("close", 1), 30);
	const result = { messages: [], subagents: {}, stderr: "" };
	const done = await within(ext.runExternal(codex, "oi", base, undefined, result, () => {}, () => child, undefined, resume));
	out.codexClose = { finished: done !== "timeout", ends: late.ends, dead: resume.dead === true };
}
{
	const late = lateTurn();
	const resume = { late, keep: true };
	const child = fakeChild();
	ext.warmKept(acp, base, resume, () => child);
	child.emit("close", 0);
	await tick();
	out.acpClose = { ends: late.ends, dead: resume.dead === true };
}

// 2) subagente de segundo plano: rodada ok não marca falha; rodada abortada marca
const subagents = () => ({ b: { agent: "tifa", task: "Gherkin", started: Date.now(), state: "running", background: true } });
{
	const result = { messages: [], subagents: subagents(), stderr: "" };
	const child = fakeChild();
	setTimeout(() => child.emit("close", 0), 20);
	await within(ext.runExternal(claude, "oi", base, undefined, result, () => {}, () => child, undefined, undefined));
	out.subagentOk = result.subagents.b.state;
}
{
	const controller = new AbortController();
	const result = { messages: [], subagents: subagents(), stderr: "" };
	const child = fakeChild();
	setTimeout(() => controller.abort(), 20);
	let threw = null;
	try {
		await within(ext.runExternal(claude, "oi", base, controller.signal, result, () => {}, () => child, undefined, undefined));
	} catch (error) {
		threw = String(error?.message ?? error);
	}
	out.subagentAborted = { state: result.subagents.b.state, threw };
}

// 3) histórico do OpenCode num SQLite real: 2.x (session_message) e 1.x (message + part)
const dbFile = path.join(base, "opencode-2x.db");
const db = new DatabaseSync(dbFile);
db.exec(`CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, data TEXT);`);
const putMessage = db.prepare("INSERT INTO session_message (id, session_id, seq, type, data) VALUES (?, ?, ?, ?, ?)");
putMessage.run("r1", "s2", 1, "user", JSON.stringify({ text: "pergunta 1" }));
putMessage.run("r2", "s2", 2, "assistant", JSON.stringify({ content: [{ type: "text", text: "resposta 1" }] }));
putMessage.run("r3", "s2", 3, "user", JSON.stringify({ text: "A".repeat(250_000) })); // linha grande: não some, vem com "…"
putMessage.run("r4", "s2", 4, "assistant", JSON.stringify({ content: "resposta de texto puro" })); // content como texto
putMessage.run("r5", "s2", 5, "user", "{truncado"); // JSON quebrado: não derruba o histórico
db.close();

const dbFile1 = path.join(base, "opencode-1x.db");
const db1 = new DatabaseSync(dbFile1);
db1.exec(`CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, time_created INTEGER, data TEXT);`);
const putM = db1.prepare("INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)");
const putP = db1.prepare("INSERT INTO part (id, message_id, time_created, data) VALUES (?, ?, ?, ?)");
putM.run("m1", "s1", 1, JSON.stringify({ role: "user" }));
putM.run("m2", "s1", 2, JSON.stringify({ role: "assistant" }));
putM.run("m3", "s1", 3, JSON.stringify({ role: "user" }));
putP.run("p1", "m1", 10, JSON.stringify({ type: "text", text: "pergunta L" }));
putP.run("p2", "m1", 11, JSON.stringify({ type: "tool", output: "X".repeat(300_000) })); // ferramenta: fica fora do JOIN
putP.run("p3", "m1", 12, JSON.stringify({ type: "text", text: "ruido", synthetic: true }));
putP.run("b2", "m2", 20, JSON.stringify({ type: "text", text: "segundo" })); // mesmo horário: o desempate é o id
putP.run("a1", "m2", 20, JSON.stringify({ type: "text", text: "primeiro" }));
db1.close();

// o banco é aberto como o Pink abre (remoteDb): prepare(sql).all(...) assíncrono; conta as linhas que o JOIN devolve
const joinRows = [];
const open = (file) => {
	const real = new DatabaseSync(file, { readOnly: true });
	return {
		prepare(sql) {
			const statement = real.prepare(sql);
			return {
				all: async (...params) => {
					const rows = statement.all(...params);
					if (/LEFT JOIN part/.test(sql)) joinRows.push(rows.length);
					return rows;
				},
			};
		},
		close() { real.close(); },
	};
};
const turns2x = await sess.opencodeHistory(dbFile, "s2", 15, open);
out.ocV2 = turns2x.map((turn) => ({ askLen: turn.ask.length, askEnd: turn.ask.slice(-1), askStart: turn.ask.slice(0, 12), answer: turn.answer }));
out.ocV2Ask1 = turns2x[0]?.ask;
out.ocV2Count = turns2x.length;
const turns1x = await sess.opencodeHistory(dbFile1, "s1", 15, open);
out.ocV1 = turns1x;
out.ocJoinRows = joinRows.slice();

// 4) alinhamento do último pedido gravado (sincronizar ao reabrir)
const tu = (n) => ({ ask: `pergunta ${n}`, answer: `resposta ${n}` });
out.lastFound = sess.lastAskFound([tu(1), tu(2)], ["pergunta 1", "pergunta 2"]);
out.lastNotFound = sess.lastAskFound([tu(1)], ["pergunta 9"]);
out.lastNothingRecorded = sess.lastAskFound([tu(1)], []);

// 5) prova do /goal: placeholder com pontuação e espaços antes do corte não contam
const verdict = (text) => goal.agentVerdict(text);
out.goal = {
	dot: verdict("META ATINGIDA: <evidência>.")?.met,
	ticks: verdict("META ATINGIDA: `<evidência>`")?.met,
	parens: verdict("META ATINGIDA: (<comando e saída>)")?.met,
	dots: verdict("META ATINGIDA: ...")?.met,
	realProof: verdict("META ATINGIDA: npm test passou (exit 0)")?.met,
	realEvidence: verdict("META ATINGIDA: npm test passou (exit 0)")?.evidence,
	placeholderEvidence: verdict("META ATINGIDA: <evidência>.")?.evidence,
	spacesBefore: verdict(`${" ".repeat(600)}META ATINGIDA: npm test (exit 0)`)?.met,
	spacesPlaceholder: verdict(`${" ".repeat(600)}META ATINGIDA: <evidência>`)?.met,
	notMet: verdict("META NÃO ATINGIDA: <o que falta>.")?.met,
};

// 6) faixa de abas (1.0.122+): a ordem é fixa (criterio 4); erro não sobe a aba; ver tira só o destaque; bloqueio segue esperando
const ordem = (sessions) => mux.tabBand({ sessions, active: 0, width: 80, rows: 2 }).lines.map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")).join("\n");
const a = { title: "", attention: false, exited: false, program: { state: "idle" } };
const b = { title: "", attention: false, exited: false, program: { state: "idle" } };
// a faixa mostra "Sessão N" (o title nao aparece aqui): a ordem e a posicao de cada aba
const ord = (sessions) => { const t = ordem(sessions); return [t.indexOf("Sessão 1"), t.indexOf("Sessão 2")]; };
const antes = ord([a, b]);
b.program = { state: "error" }; b.attention = true;
const depois = ord([a, b]);
out.muxOrdemFixaComErro = antes[0] >= 0 && antes[0] < antes[1] && depois[0] >= 0 && depois[0] < depois[1] && antes[0] === depois[0] && antes[1] === depois[1];
out.muxBefore = mux.waitsForYou(b); // erro novo: a aba pede atenção
mux.markSeen(b);
out.muxAttentionSeen = b.attention; // false: o destaque saiu
out.muxSeen = mux.waitsForYou(b); // ver tirou o destaque, então não espera mais
out.muxIcon = mux.icon(b, 0);
b.program = { state: "blocked" };
b.attention = false;
out.muxNewBlock = mux.waitsForYou(b); // bloqueio novo: volta a esperar por você
mux.markSeen(b);
out.muxBlockedSeenWaits = mux.waitsForYou(b); // bloqueado segue mostrando a pergunta pendente
out.muxBlockedSeen = ord([a, b])[1] > ord([a, b])[0]; // ordem fixa mesmo com bloqueio
b.attention = true; // um sino novo
out.muxBell = mux.waitsForYou(b);

// 7) prazo da meta no meio da rodada: se o ctx lançar, o agente externo ainda é abortado (A7)
{
	const timers = [];
	const meta = goal.createGoal({ sendMessage() {} }, {
		now: () => 1_000_000,
		setTimer: (fn, ms) => { const handle = { fn, ms }; timers.push(handle); return handle; },
		clearTimer: () => {},
		check: async () => ({ code: 0, tail: "" }),
		cwd: () => base,
	});
	let abortCalls = 0;
	globalThis.__pinkAgentGoal = { active: () => true, send: () => true, busy: () => false, abort: () => { abortCalls++; } };
	const ctx = { hasUI: false, isIdle: () => true, abort: () => { throw new Error("sessão saindo"); } };
	meta.start("testes verdes --minutes 1", ctx);
	const deadline = timers.find((handle) => handle.ms === 60_000);
	deadline?.fn();
	out.goalDeadline = { found: Boolean(deadline), abortCalls, stopped: meta.state() === undefined };
	delete globalThis.__pinkAgentGoal;
}

console.log(JSON.stringify(out));
