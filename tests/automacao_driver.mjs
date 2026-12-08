// /automacao (extensions/pink-automacao.ts) com relógio e timers falsos, pink falso e arquivo em pasta temporária.
// Uso: node automacao_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

// pacotes que o repo não instala (typebox) saem da pasta de dependências do Pink instalado (PINK_DEPS_DIR)
register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
const auto = await import(pathToFileURL(path.join(root, "extensions", "pink-automacao.ts")).href);
const out = {};

const T0 = new Date(2026, 11, 7, 9, 0, 0).getTime(); // segunda 09:00 (hora local)
const MIN = 60_000;
const scenario = (name) => { const dir = path.join(base, name); fs.mkdirSync(dir, { recursive: true }); return { dir, file: path.join(dir, "automacoes.json") }; };
const readFile = (file) => JSON.parse(fs.readFileSync(file, "utf8")).automacoes;
const writeFile = (file, list) => fs.writeFileSync(file, JSON.stringify({ automacoes: list }, null, 2));
const item = (over = {}) => ({ id: "aaa111", name: "Teste", prompt: "resuma", cwd: "C:\\proj", schedule: { kind: "every", seconds: 1800 }, enabled: true, nextRun: T0 + 30 * MIN, ...over });

// rig: relógio, timers falsos, pink falso e ctx falso
function rig({ file, cwd = "C:\\proj", list, pinkMode = "both", idle = true, pending = false, hasUI = true }) {
	const clock = { t: T0 };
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
	if (list) writeFile(file, list);
	const sent = [];
	const pink = {};
	if (pinkMode !== "msgOnly") pink.sendUserMessage = (text, opts) => { sent.push({ kind: "user", text, opts, nextRunOnDisk: readFile(file)[0]?.nextRun }); };
	if (pinkMode !== "userOnly") pink.sendMessage = (msg, opts) => { sent.push({ kind: "msg", text: msg.content, opts }); };
	const notes = [];
	const pick = [];
	const inputs = [];
	const ctx = {
		hasUI, cwd,
		isIdle: () => idle,
		hasPendingMessages: () => pending,
		ui: {
			notify: (text, level) => notes.push({ text, level }),
			input: async () => inputs.shift(),
			select: async (title, labels) => { const want = pick.shift(); return labels.find((l) => want && l.includes(want)); },
			confirm: async () => confirmAnswer,
		},
	};
	let confirmAnswer = true;
	const createAuto = (over) => auto.createAutomations(pink, { now: () => clock.t, setTimer, clearTimer, file, ...over });
	return { clock, sent, notes, ctx, pick, inputs, advance, timers: () => timers.length, createAuto, setConfirm: (v) => (confirmAnswer = v) };
}

// A1: intervalo mínimo 5 min e máximo 24 h
out.a1_intervalo = ["4m", "5m", "30s", "2h", "24h", "25h", "xx"].map((v) => { const s = auto.parseSchedule("every", v); return { v, ok: s !== undefined }; });
// A2: horário HH:MM validado
out.a2_horario = ["09:00", "9:05", "25:00", "09:60", "23:59", "00:00", "nada"].map((v) => ({ v, daily: auto.parseSchedule("daily", v) !== undefined, weekdays: auto.parseSchedule("weekdays", v) !== undefined }));
// A3: dias úteis pula fim de semana (sexta 17:00 -> segunda 09:00)
{
	const fri = new Date(2026, 11, 11, 17, 0).getTime();
	const at = new Date(auto.nextSlot({ kind: "weekdays", hh: 9, mm: 0 }, fri));
	out.a3_diasUteis = { day: at.getDate(), dow: at.getDay(), hh: at.getHours() };
}
// A4: 21ª automação recusada (criar pelo assistente)
{
	const s = scenario("a4");
	const list = Array.from({ length: 20 }, (_, i) => item({ id: `id${i}`, name: `n${i}` }));
	const r = rig({ file: s.file, list });
	const a = r.createAuto();
	await a.command("nova", r.ctx);
	out.a4_limite21 = { count: readFile(s.file).length, refused: r.notes.some((n) => /Limite de 20/.test(n.text)), sent: r.sent.length };
}
// A5: assistente cria a automação com a agenda certa, na pasta de quem criou
{
	const s = scenario("a5");
	const r = rig({ file: s.file });
	r.pick.push("A cada intervalo");
	r.inputs.push("Build", "resuma o build", "30m");
	const a = r.createAuto();
	await a.command("nova", r.ctx);
	const saved = readFile(s.file)[0];
	out.a5_cria = { count: readFile(s.file).length, every: saved?.schedule.seconds, nextOk: saved?.nextRun === T0 + 30 * MIN, cwdOk: saved?.cwd === "C:\\proj", name: saved?.name };
}
// A6: intervalo fora da faixa é recusado no assistente (4m)
{
	const s = scenario("a6");
	const r = rig({ file: s.file });
	r.pick.push("A cada intervalo");
	r.inputs.push("X", "y", "4m");
	await r.createAuto().command("nova", r.ctx);
	out.a6_minimo = { count: fs.existsSync(s.file) ? readFile(s.file).length : 0, warned: r.notes.some((n) => /Valor inválido/.test(n.text) && n.level === "warning") };
}
// A7: listar, pausar (grava), retomar recalcula a partir de agora
{
	const s = scenario("a7");
	const r = rig({ file: s.file, list: [item({ id: "p1" })] });
	const a = r.createAuto();
	await a.command("listar", r.ctx);
	out.a7_listar = { showsId: r.notes.at(-1).text.includes("p1"), showsName: r.notes.at(-1).text.includes("Teste") };
	await a.command("pausar p1", r.ctx);
	out.a7_pausar = { disk: readFile(s.file)[0].enabled };
	r.advance(60 * MIN); // ficou pausada uma hora
	await a.command("retomar p1", r.ctx);
	const next = readFile(s.file)[0].nextRun;
	out.a7_retomar = { recomputedFromNow: next === r.clock.t + 30 * MIN, notFromPastSlot: next > r.clock.t };
}
// A8: remover pede confirmação; sem UI avisa
{
	const s = scenario("a8");
	const r = rig({ file: s.file, list: [item({ id: "r1" })] });
	const a = r.createAuto();
	r.setConfirm(false);
	await a.command("remover r1", r.ctx);
	const kept = readFile(s.file).length;
	r.setConfirm(true);
	await a.command("remover r1", r.ctx);
	out.a8_remover = { keptAfterNo: kept, goneAfterYes: readFile(s.file).length };
	const r2 = rig({ file: s.file, list: [item({ id: "r2" })], hasUI: false });
	await r2.createAuto().command("remover r2", r2.ctx);
	out.a8_semUi = { warned: r2.notes.some((n) => n.level === "warning"), kept: readFile(s.file).length };
}
// A9: rodar enfileira; não manda na hora; dispara no próximo tique; não mexe no próximo horário
{
	const s = scenario("a9");
	const r = rig({ file: s.file, list: [item({ id: "q1", nextRun: T0 + 60 * MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	await a.command("rodar q1", r.ctx);
	const beforeTick = r.sent.length;
	r.advance(10_000);
	out.a9_rodar = { beforeTick, afterTick: r.sent.length, nextUnchanged: readFile(s.file)[0].nextRun === T0 + 60 * MIN, text: r.sent[0]?.text };
	a.shutdown();
}
// A10: outra pasta não dispara; pasta igual (maiúsculas) dispara (Windows)
{
	const s = scenario("a10");
	const r = rig({ file: s.file, cwd: "C:\\PROJ", list: [item({ id: "o1", cwd: "C:\\outra", nextRun: T0 - MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	r.advance(20_000);
	const sentOther = r.sent.length;
	const r2 = rig({ file: scenario("a10b").file, cwd: "C:\\proj", list: [item({ id: "c1", cwd: "c:\\PROJ", nextRun: T0 - MIN })] });
	const a2 = r2.createAuto();
	a2.start(r2.ctx);
	r2.advance(20_000);
	out.a10_pasta = { otherFolderSent: sentOther, sameFolderCaseInsensitiveSent: r2.sent.length };
	a.shutdown(); a2.shutdown();
}
// A11: tique de 10 s ligado no start e desligado no shutdown (sem timers pendentes)
{
	const s = scenario("a11");
	const r = rig({ file: s.file, list: [item({ id: "t1", nextRun: T0 + 9999 * MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	const onStart = r.timers();
	r.advance(10_000);
	const afterOneTick = r.timers();
	a.shutdown();
	out.a11_tique = { onStart, afterOneTick, afterShutdown: r.timers() };
}
// A12: só dispara com ocioso e sem mensagem pendente
{
	const s = scenario("a12");
	const due = item({ id: "d1", nextRun: T0 - MIN });
	const busyR = rig({ file: s.file, list: [due], idle: false });
	const a1 = busyR.createAuto(); a1.start(busyR.ctx); busyR.advance(20_000);
	const pendR = rig({ file: scenario("a12b").file, list: [item({ id: "d2", nextRun: T0 - MIN })], pending: true });
	const a2 = pendR.createAuto(); a2.start(pendR.ctx); pendR.advance(20_000);
	const freeR = rig({ file: scenario("a12c").file, list: [item({ id: "d3", nextRun: T0 - MIN })] });
	const a3 = freeR.createAuto(); a3.start(freeR.ctx); freeR.advance(20_000);
	out.a12_ocioso = { busySent: busyR.sent.length, pendingSent: pendR.sent.length, freeSent: freeR.sent.length };
	a1.shutdown(); a2.shutdown(); a3.shutdown();
}
// A13: uma execução por vez: a segunda espera o agent_settled
{
	const s = scenario("a13");
	const r = rig({ file: s.file, list: [item({ id: "x1", nextRun: T0 - MIN }), item({ id: "x2", nextRun: T0 - MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	r.advance(10_000);
	const firstOnly = r.sent.length;
	r.advance(10_000);
	const stillWaiting = r.sent.length;
	a.settled();
	r.advance(10_000);
	out.a13_umaPorVez = { firstOnly, stillWaiting, afterSettled: r.sent.length };
	a.shutdown();
}
// A14: watchdog de 10 s marca falha se a execução não começa
{
	const s = scenario("a14");
	const r = rig({ file: s.file, list: [item({ id: "w1", nextRun: T0 - MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	r.advance(10_000);
	r.advance(10_500);
	const disk = readFile(s.file)[0];
	out.a14_watchdog = { lastErrorSet: /não começou/.test(disk.lastError ?? ""), warned: r.notes.some((n) => n.level === "warning" && /falhou/.test(n.text)) };
	a.shutdown();
}
// A15: nextRun gravado ANTES do envio
{
	const s = scenario("a15");
	const r = rig({ file: s.file, list: [item({ id: "g1", nextRun: T0 - MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	r.advance(10_000);
	out.a15_gravaAntes = { nextRunOnDiskAtSend: r.sent[0]?.nextRunOnDisk, advanced: (r.sent[0]?.nextRunOnDisk ?? 0) > T0 };
	a.shutdown();
}
// A16: não repete ao reabrir (a execução já foi marcada no arquivo)
{
	const s = scenario("a16");
	const r = rig({ file: s.file, list: [item({ id: "n1", nextRun: T0 - MIN })] });
	const a = r.createAuto();
	a.start(r.ctx);
	r.advance(10_000);
	a.settled();
	a.shutdown();
	const sentBefore = r.sent.length;
	const r2 = rig({ file: s.file, list: undefined });
	const b = r2.createAuto({ file: s.file });
	b.start(r2.ctx);
	r2.advance(20_000);
	out.a16_naoRepete = { firstRun: sentBefore, afterReopen: r2.sent.length };
	b.shutdown();
}
// A17: Pink fechado por N execuções roda uma vez e avisa (singular e plural)
{
	const s = scenario("a17");
	const r = rig({ file: s.file, list: [item({ id: "m3", nextRun: T0 - 95 * MIN })] });
	const a = r.createAuto(); a.start(r.ctx); r.advance(10_000);
	const plural = r.notes.find((n) => /perdeu/.test(n.text))?.text ?? "";
	out.a17_perdeuPlural = { sent: r.sent.length, text: plural };
	a.shutdown();
	const s2 = scenario("a17b");
	const r2 = rig({ file: s2.file, list: [item({ id: "m1", nextRun: T0 - 35 * MIN })] });
	const b = r2.createAuto(); b.start(r2.ctx); r2.advance(10_000);
	out.a17_perdeuSingular = { sent: r2.sent.length, text: r2.notes.find((n) => /perdeu/.test(n.text))?.text ?? "" };
	b.shutdown();
}
// A18: envio por sendUserMessage; sem ele, cai no sendMessage com triggerTurn
{
	const s = scenario("a18");
	const r = rig({ file: s.file, list: [item({ id: "e1", nextRun: T0 - MIN })] });
	const a = r.createAuto(); a.start(r.ctx); r.advance(10_000);
	out.a18_envioUser = { kind: r.sent[0]?.kind, text: r.sent[0]?.text };
	a.shutdown();
	const s2 = scenario("a18b");
	const r2 = rig({ file: s2.file, list: [item({ id: "e2", nextRun: T0 - MIN })], pinkMode: "msgOnly" });
	const b = r2.createAuto(); b.start(r2.ctx); r2.advance(10_000);
	out.a18_fallbackMsg = { kind: r2.sent[0]?.kind, triggerTurn: r2.sent[0]?.opts?.triggerTurn === true };
	b.shutdown();
}
// A19: prompt que começa com "/" via sendUserMessage: o host só roda comando de extensão com expandPromptTemplates
{
	const s = scenario("a19");
	const r = rig({ file: s.file, list: [item({ id: "s1", prompt: "/automacao listar", nextRun: T0 - MIN })] });
	const a = r.createAuto(); a.start(r.ctx); r.advance(10_000);
	out.a19_barra = { sent: r.sent.length, optsPassed: r.sent[0]?.opts ?? null, expandFlag: r.sent[0]?.opts?.expandPromptTemplates === true };
	a.shutdown();
}
// A20: pausar e remover durante a execução
{
	const s = scenario("a20");
	const r = rig({ file: s.file, list: [item({ id: "b1", nextRun: T0 - MIN }), item({ id: "b2", name: "Outra", nextRun: T0 + 5 * MIN })] });
	const a = r.createAuto(); a.start(r.ctx); r.advance(10_000);
	await a.command("pausar b1", r.ctx);
	const pausedWhileRunning = readFile(s.file).find((x) => x.id === "b1").enabled === false;
	await a.command("remover b2", r.ctx);
	a.settled();
	r.advance(60 * MIN);
	out.a20_duranteExecucao = { pausedWhileRunning, sentAfterPause: r.sent.length, removedOk: !readFile(s.file).some((x) => x.id === "b2") };
	a.shutdown();
}
// A21: JSON corrompido é guardado à parte, com aviso, e a lista fica vazia
{
	const s = scenario("a21");
	fs.writeFileSync(s.file, "{ isto nao e json");
	const r = rig({ file: s.file });
	const a = r.createAuto(); a.start(r.ctx);
	const asides = fs.readdirSync(s.dir).filter((f) => f.startsWith("automacoes.json.corrompido-"));
	const kept = asides.length ? fs.readFileSync(path.join(s.dir, asides[0]), "utf8") : null;
	out.a21_corrompido = { asideCount: asides.length, keepsContent: kept === "{ isto nao e json", warned: r.notes.some((n) => /corrompida/.test(n.text) && n.level === "warning"), listEmpty: a.state().length === 0 };
	a.shutdown();
}
// A22: se não der para mover o corrompido, o aviso não pode dizer que foi guardado
{
	const s = scenario("a22");
	fs.writeFileSync(s.file, "{ quebrado");
	const realNow = Date.now;
	const fixed = 1_765_000_000_000;
	Date.now = () => fixed;
	fs.mkdirSync(`${s.file}.corrompido-${fixed}.json`, { recursive: true }); // bloqueia o destino do rename
	try {
		const r = rig({ file: s.file });
		const a = r.createAuto(); a.start(r.ctx);
		const claim = r.notes.find((n) => /corrompida/.test(n.text))?.text ?? "";
		out.a22_moverFalha = { claimsSaved: /guardada em/.test(claim), movedFileExists: fs.existsSync(s.file) === false, text: claim };
		a.shutdown();
	} finally {
		Date.now = realNow;
	}
}
// A23: item inválido no arquivo some sem aviso e o próximo salvar apaga do disco
{
	const s = scenario("a23");
	writeFile(s.file, [item({ id: "ok1" }), item({ id: "ruim", schedule: { kind: "every", seconds: 60 } })]);
	const r = rig({ file: s.file });
	const a = r.createAuto(); a.start(r.ctx);
	await a.command("pausar ok1", r.ctx);
	out.a23_invalidoSomeSemAviso = { loaded: a.state().length, warned: r.notes.some((n) => n.level === "warning" && /ruim|inválid/.test(n.text)), diskCountAfterSave: readFile(s.file).length };
	a.shutdown();
}
// A24: pelo default export: eventos e comandos registrados
{
	const s = scenario("a24");
	process.env.PINK_CODING_AGENT_DIR = s.dir;
	const handlers = {}, commands = {};
	auto.default({ on: (e, f) => ((handlers[e] ??= []).push(f)), registerCommand: (n, d) => (commands[n] = d) });
	out.a24_registro = { events: Object.keys(handlers).sort(), commands: Object.keys(commands).sort() };
}

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
