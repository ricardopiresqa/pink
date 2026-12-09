// /automacao com arquivo que não se consegue ler (EISDIR/EACCES) e duas janelas do Pink na mesma pasta
// (extensions/pink-automacao.ts: readAutomations devolve blocked; runDue relê o arquivo antes de disparar).
// Relógio e timers falsos, pink falso, ctx falso. Uso: node aut_leitura_driver.mjs <pink root> <pasta base>.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
const auto = await import(pathToFileURL(path.join(root, "extensions", "pink-automacao.ts")).href);
const out = {};

const T0 = new Date(2026, 11, 7, 9, 0, 0).getTime();
const MIN = 60_000;
const proj = path.join(base, "proj");
fs.mkdirSync(proj, { recursive: true });
const file = path.join(base, "automacoes.json");
const item = (over = {}) => ({ id: "aaa111", name: "Teste", prompt: "resuma", cwd: proj, schedule: { kind: "every", seconds: 1800 }, enabled: true, nextRun: T0, ...over });
const writeList = (list) => fs.writeFileSync(file, JSON.stringify({ automacoes: list }, null, 2));
const readList = () => JSON.parse(fs.readFileSync(file, "utf8")).automacoes;

// rig: relógio e timers próprios por janela; o arquivo é compartilhado
function rig(clock) {
	let timers = [];
	const setTimer = (fn, ms) => { const h = { fn, at: clock.t + ms }; timers.push(h); return h; };
	const clearTimer = (h) => { timers = timers.filter((x) => x !== h); };
	const advance = (ms) => {
		const target = clock.t + ms;
		for (;;) {
			const due = timers.filter((h) => h.at <= target).sort((a, b) => a.at - b.at)[0];
			if (!due) break;
			timers = timers.filter((h) => h !== due);
			clock.t = due.at;
			due.fn();
		}
		clock.t = target;
	};
	const sent = [];
	const notes = [];
	const pink = { sendUserMessage: (text, opts) => sent.push({ text, opts }), sendMessage: () => {} };
	const ctx = { hasUI: true, cwd: proj, isIdle: () => true, hasPendingMessages: () => false, ui: { notify: (text, level) => notes.push({ text, level }), input: async () => undefined, select: async () => undefined, confirm: async () => true } };
	const a = auto.createAutomations(pink, { now: () => clock.t, setTimer, clearTimer, file });
	return { a, advance, sent, notes, ctx };
}

// 1. arquivo que não existe é lista vazia, não bloqueio
out.r1_missing = (() => { const r = auto.readAutomations(path.join(base, "nao-existe.json")); return { items: r.items.length, blocked: r.blocked ?? null }; })();

// 2. arquivo que não se consegue ler (aqui: um diretório, EISDIR) bloqueia a leitura, não vira lista vazia
const dirAsFile = path.join(base, "e-um-diretorio.json");
fs.mkdirSync(dirAsFile, { recursive: true });
out.r2_blocked = auto.readAutomations(dirAsFile).blocked ?? null;
out.r2_dir_still_dir = fs.statSync(dirAsFile).isDirectory();

// 3. instância com o arquivo bloqueado: avisa e não grava (o diretório continua no lugar, nada é escrito por cima)
{
	const clock = { t: T0 };
	const r = rig(clock);
	const b = auto.createAutomations({ sendUserMessage: () => {}, sendMessage: () => {} }, { now: () => clock.t, setTimer: setTimeout, clearTimer: clearTimeout, file: dirAsFile });
	b.start(r.ctx);
	b.shutdown();
	out.r3_notes = r.notes.map((n) => n.text).join("\n");
	out.r3_dir_still_dir = fs.statSync(dirAsFile).isDirectory();
}

// 4. duas janelas na mesma pasta: a que roda primeiro grava o próximo horário; a outra relê e não dispara de novo
writeList([item({ nextRun: T0 })]);
{
	const clock = { t: T0 };
	const A = rig(clock);
	const B = rig(clock);
	A.a.start(A.ctx);
	B.a.start(B.ctx); // as duas leram o arquivo com a execução vencida
	A.advance(10_000); // A dispara e grava o próximo horário
	out.r4_a_sent = A.sent.length;
	const onDisk = readList()[0].nextRun;
	out.r4_disk_next_moved = onDisk > T0;
	B.advance(10_000); // B antes relia só o próprio estado; agora relê o arquivo e vê o horário novo
	out.r4_b_sent = B.sent.length;
	A.a.shutdown();
	B.a.shutdown();
}

console.log(JSON.stringify(out));
