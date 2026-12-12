// /goal (extensions/pink-goal.ts) com relógio e timers falsos, pink falso e check injetado; runCheck real em um caso.
// Uso: node goal_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";

delete process.env.PINK_SUBAGENT; // um /goal de subagente herdado não muda o cenário
register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
const { createGoal, parseGoal, runCheck } = await import(pathToFileURL(path.join(root, "extensions", "pink-goal.ts")).href);
const out = {};
const T0 = 1_000_000_000_000;
const MIN = 60_000;
const flush = () => new Promise((r) => setImmediate(r));

// rig: relógio, timers falsos, pink e ctx falsos
function rig() {
	const r = { clock: { t: T0 }, timers: [], sent: [], notes: [], idle: true, pending: false };
	r.setTimer = (fn, ms) => { const h = { fn, at: r.clock.t + ms }; r.timers.push(h); return h; };
	r.clearTimer = (h) => { r.timers = r.timers.filter((x) => x !== h); };
	r.advance = (ms) => {
		const target = r.clock.t + ms;
		for (;;) {
			const due = r.timers.filter((h) => h.at <= target).sort((a, b) => a.at - b.at)[0];
			if (!due) break;
			r.timers = r.timers.filter((h) => h !== due);
			r.clock.t = due.at;
			due.fn();
		}
		r.clock.t = target;
	};
	r.pink = { sendMessage: (msg, opts) => r.sent.push({ msg, opts }) };
	r.aborts = 0;
	r.ctx = {
		hasUI: true,
		isIdle: () => r.idle,
		hasPendingMessages: () => r.pending,
		ui: { notify: (text, level) => r.notes.push({ text, level }), setWidget: () => {} },
	};
	r.ctx.abort = () => { r.aborts += 1; };
	return r;
}
const make = (r, check = async () => ({ code: 1, tail: "" })) =>
	createGoal(r.pink, { now: () => r.clock.t, setTimer: r.setTimer, clearTimer: r.clearTimer, check, cwd: () => base });
const lastNote = (r) => r.notes.at(-1) ?? {};

// 1. parse das opções
out.parse_full = parseGoal('testes verdes --check "npm test" --turns 30 --minutes 90');
out.parse_plain = parseGoal("build passa");
out.parse_err_turns0 = parseGoal("x --turns 0").error ?? null;
out.parse_err_turns201 = parseGoal("x --turns 201").error ?? null;
out.parse_err_minutes = parseGoal("x --minutes 1441").error ?? null;
out.parse_err_nan = parseGoal("x --turns abc").error ?? null;
out.parse_err_empty = parseGoal('--check "npm test"').error ?? null;
out.parse_single_quote = parseGoal("x --check 'npm test'").check ?? null;

// 2. sem --check: goal_report sem evidência não conta; com evidência encerra
{
	const r = rig();
	const g = make(r);
	g.start("build passa", r.ctx);
	out.g2_sent_after_start = r.sent.length;
	const refused = await g.reportTool.execute("1", { met: true, evidence: "   " });
	out.g2_refused_is_error = refused.isError === true;
	g.settled(false);
	out.g2_pending_round = g.state()?.round ?? null;
	out.g2_pending_last = g.state()?.last?.verdict ?? null;
	r.advance(1);
	out.g2_sent_after_pending = r.sent.length;
	const ok = await g.reportTool.execute("2", { met: true, evidence: "npm run build -> exit 0" });
	out.g2_accept_is_error = ok.isError === true;
	g.settled(false);
	out.g2_met_state_cleared = g.state() === undefined;
	out.g2_met_note = lastNote(r).text ?? null;
}

// 3. --check com código 0 encerra; código 1 continua
{
	const r = rig();
	const calls = [];
	const g = make(r, async (cmd) => { calls.push(cmd); return { code: 0, tail: "ok" }; });
	g.start('testes verdes --check "npm test"', r.ctx);
	g.settled(false);
	await flush();
	out.g3_check_calls = calls;
	out.g3_met_state_cleared = g.state() === undefined;
	out.g3_met_note = lastNote(r).text ?? null;
}
{
	const r = rig();
	const g = make(r, async () => ({ code: 1, tail: "FAIL x" }));
	g.start('testes verdes --check "npm test"', r.ctx);
	g.settled(false);
	await flush();
	out.g4_running_after_fail = g.state()?.running ?? null;
	out.g4_last_verdict = g.state()?.last?.verdict ?? null;
	out.g4_last_evidence = g.state()?.last?.evidence ?? null;
	r.advance(1);
	out.g4_sent_next_round = r.sent.length;
	g.settled(false);
	await flush();
	g.start("cancelar", r.ctx);
}

// 4. teto de turnos: --turns 2 para depois da 2ª rodada com aviso
{
	const r = rig();
	const g = make(r, async () => ({ code: 1, tail: "" }));
	g.start('x --check "c" --turns 2', r.ctx);
	g.settled(false);
	await flush();
	r.advance(1);
	g.settled(false);
	await flush();
	r.advance(10 * MIN);
	out.g5_state_cleared = g.state() === undefined;
	out.g5_sent_total = r.sent.length;
	out.g5_note_level = lastNote(r).level ?? null;
	out.g5_note_text = lastNote(r).text ?? null;
}

// 5. teto de tempo: checado ao fim da rodada
{
	const r = rig();
	const g = make(r, async () => ({ code: 1, tail: "" }));
	g.start('x --check "c" --minutes 1', r.ctx); // rodada 1 começa com o agente livre
	r.idle = false; // agente ocupado: o watchdog não interfere
	r.clock.t += 2 * MIN; // rodada demorou 2 min, sem avançar timers
	g.settled(false);
	await flush();
	out.g6_state_cleared = g.state() === undefined;
	out.g6_note_text = lastNote(r).text ?? null;
}

// 6. risco: rodada que nunca termina não tem teto de tempo enquanto roda
{
	const r = rig();
	const g = make(r, async () => ({ code: 1, tail: "" }));
	g.start('x --check "c" --minutes 1', r.ctx);
	r.idle = false;
	r.clock.t += 3 * 60 * MIN;
	r.advance(0);
	out.g7_running_after_3h_no_settle = g.state()?.running === true;
	g.shutdown?.();
	g.start?.("cancelar", r.ctx);
}

// 7. cancelar durante a verificação, nova meta, e o resultado antigo chega
{
	const r = rig();
	const resolvers = [];
	const g = make(r, () => new Promise((res) => resolvers.push(res)));
	g.start('a --check "c1"', r.ctx);
	g.settled(false); // rodada 1 verificando
	g.start("cancelar", r.ctx);
	g.start('b --check "c2"', r.ctx); // nova meta, rodada 1
	resolvers[0]({ code: 0, tail: "ok" }); // resultado da meta antiga
	await flush();
	out.g8_new_goal_still_active = g.state() !== undefined;
	out.g8_state_condition = g.state()?.condition ?? null;
}

// 8. Esc pausa; nova mensagem sua para; mensagem de extensão e comando não param
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	g.settled(true);
	out.g9_esc_cleared = g.state() === undefined;
	out.g9_esc_note = lastNote(r).text ?? null;
}
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	g.userInput({ source: "extension", text: "oi" });
	out.g10_extension_keeps = g.state() !== undefined;
	g.userInput({ source: "user", text: "/goal status" });
	out.g10_command_keeps = g.state() !== undefined;
	g.userInput({ source: "user", text: "oi, pare" });
	out.g10_user_stops = g.state() === undefined;
}

// 9. segunda meta enquanto há uma ativa é recusada
{
	const r = rig();
	const g = make(r);
	g.start("a", r.ctx);
	g.start("b", r.ctx);
	out.g11_condition_kept = g.state()?.condition ?? null;
	out.g11_note_level = lastNote(r).level ?? null;
}

// 10. rodada que não começa (sem agent_settled e agente livre) é encerrada pelo watchdog
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	r.advance(10_000);
	out.g12_watchdog_cleared = g.state() === undefined;
	out.g12_note_text = lastNote(r).text ?? null;
}

// 11. agente ocupado ou com mensagem na fila: espera, não empilha
{
	const r = rig();
	r.idle = false;
	const g = make(r);
	g.start("x", r.ctx);
	r.advance(5000);
	out.g13_sent_while_busy = r.sent.length;
	r.idle = true;
	r.pending = true;
	r.advance(5000);
	out.g13_sent_with_pending_msg = r.sent.length;
	r.pending = false;
	r.advance(5000);
	out.g13_sent_when_free = r.sent.length;
}

// 12. goal_report sem meta ativa
{
	const r = rig();
	const g = make(r);
	const res = await g.reportTool.execute("1", { met: true, evidence: "x" });
	out.g14_report_without_goal_is_error = res.isError === true;
}

// 13. evidência do modelo não é verificada: texto qualquer conta
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	const res = await g.reportTool.execute("1", { met: true, evidence: "acho que sim" });
	g.settled(false);
	out.g17_vague_evidence_accepted = res.isError !== true && g.state() === undefined;
}

// 14. shutdown cancela o watchdog
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	out.g18_timers_before_shutdown = r.timers.length;
	g.shutdown();
	out.g18_timers_after_shutdown = r.timers.length;
	out.g18_state_after_shutdown = g.state() === undefined;
}

// 16. mensagem sua durante a rodada: para a meta e chama ctx.abort; esperando (sem rodada) não aborta; Esc não chama abort
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx); // rodada 1 em andamento
	g.userInput({ source: "user", text: "pare agora" });
	out.g19_abort_calls_running = r.aborts;
	out.g19_state_cleared = g.state() === undefined;
}
{
	const r = rig();
	r.idle = false; // meta esperando o agente: nenhuma rodada em andamento
	const g = make(r);
	g.start("x", r.ctx);
	g.userInput({ source: "user", text: "oi" });
	out.g20_abort_calls_waiting = r.aborts;
	out.g20_state_cleared = g.state() === undefined;
}
{
	const r = rig();
	const g = make(r);
	g.start("x", r.ctx);
	g.settled(true); // Esc: o host já aborta o turno
	out.g21_abort_calls_on_esc = r.aborts;
}

// 17. deadline no meio da rodada: agente travado (sem agent_settled) passa do limite de minutos; aborta e para
{
	const r = rig();
	const g = make(r);
	g.start('x --check "c" --minutes 1', r.ctx); // rodada 1 começa
	r.idle = false; // o watchdog não interfere
	r.advance(MIN);
	out.g22_abort_calls = r.aborts;
	out.g22_state_cleared = g.state() === undefined;
	out.g22_note = lastNote(r).text ?? null;
	out.g22_note_level = lastNote(r).level ?? null;
}

// 18. rodada que termina antes do prazo: o deadline é cancelado, nada dispara depois
{
	const r = rig();
	const g = make(r, async () => ({ code: 0, tail: "ok" }));
	g.start('x --check "c" --minutes 1', r.ctx);
	g.settled(false);
	await flush();
	const before = r.aborts;
	r.advance(2 * MIN);
	out.g23_abort_after_done = r.aborts - before;
	out.g23_timers_left = r.timers.length;
	out.g23_state_cleared = g.state() === undefined;
}

// 15. runCheck real: código de saída e cauda; comando inexistente não lança
out.runcheck_zero = (await runCheck('node -e "process.exit(0)"', base)).code;
const boom = await runCheck('node -e "console.log(\'boom-linha\'); process.exit(3)"', base);
out.runcheck_three = boom.code;
out.runcheck_tail_has_output = boom.tail.includes("boom-linha");
try {
	const missing = await runCheck("comando-que-nao-existe-xyz-123", base);
	out.runcheck_missing_code = missing.code;
} catch (error) {
	out.runcheck_missing_threw = String(error);
}

// agente externo ligado (/agente): a rodada vai para o agente e fecha pelo evento pink:agent_settled com a linha META
{
	const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-goal.ts")).href);
	const sentToAgent = [];
	const sentToPink = [];
	const events = {};
	const commands = {};
	const fake = {
		registerTool() {},
		registerCommand: (name, def) => { commands[name] = def; },
		on() {},
		events: { on: (name, fn) => { events[name] = fn; } },
		sendMessage: (msg) => sentToPink.push(msg),
	};
	globalThis.__pinkAgentGoal = { active: () => true, busy: () => false, send: (text) => (sentToAgent.push(text), true), abort() {} };
	mod.default(fake);
	const notes = [];
	const ctx = { hasUI: true, isIdle: () => true, hasPendingMessages: () => false, ui: { notify: (t) => notes.push(t), setWidget() {} } };
	const wait = () => new Promise((r) => setTimeout(r, 40));
	await commands.goal.handler("fazer X", ctx);
	await wait();
	out.ext_sent_to_agent = sentToAgent.length;
	out.ext_sent_to_pink = sentToPink.length;
	out.ext_asks_meta_line = /META ATINGIDA/.test(sentToAgent[0] ?? "") && !/goal_report/.test(sentToAgent[0] ?? "");
	events["pink:agent_settled"]({ aborted: false, text: "feito\nMETA ATINGIDA: arquivo x.txt existe" });
	await wait();
	out.ext_met_ends_goal = notes.some((n) => /condição atingida|condition met|condición cumplida/.test(n));
	notes.length = 0;
	await commands.goal.handler("fazer Y", ctx);
	await wait();
	events["pink:agent_settled"]({ aborted: false, text: "ok\nMETA ATINGIDA:" });
	await wait();
	out.ext_no_evidence_keeps_going = sentToAgent.length === 3 && !notes.some((n) => /condição atingida|condition met/.test(n));
	await commands.goal.handler("cancelar", ctx);
	delete globalThis.__pinkAgentGoal;
}
// 19. /agente: o veredito é a ÚLTIMA linha; "NÃO" com espaços; placeholder <…> não é prova; só a última linha vale
{
	const sent = [];
	let free = true;
	globalThis.__pinkAgentGoal = { active: () => true, busy: () => false, send: (text) => { if (!free) return false; sent.push(text); return true; }, abort() {} };
	const scenario = () => {
		const r = rig();
		const g = make(r);
		g.start("x", r.ctx);
		return { r, g };
	};
	const turn = (r, g, event) => { g.agentSettled(event); };
	// "META NÃO ATINGIDA" com muitos espaços antes do NÃO: continua e o que falta vira a evidência
	{
		const { r, g } = scenario();
		turn(r, g, { aborted: false, text: "feito parcial\nMETA     NÃO     ATINGIDA: falta o teste" });
		out.ag_nao_round = g.state()?.round ?? null;
		out.ag_nao_last = g.state()?.last?.verdict ?? null;
		out.ag_nao_evidence = g.state()?.last?.evidence ?? null;
		out.ag_nao_sent_to_pink = r.sent.length;
	}
	// placeholder do próprio prompt repetido: não conta como prova
	{
		const { r, g } = scenario();
		turn(r, g, { aborted: false, text: "META ATINGIDA: <evidência>" });
		out.ag_placeholder_round = g.state()?.round ?? null;
		out.ag_placeholder_last = g.state()?.last?.verdict ?? null;
		out.ag_placeholder_evidence = g.state()?.last?.evidence ?? null;
	}
	// prova real na última linha, com a resposta antes: encerra
	{
		const { r, g } = scenario();
		turn(r, g, { aborted: false, text: "rodei os testes\n\n**META ATINGIDA: npm test -> 12 passed**\n" });
		out.ag_met_state = g.state() ?? null;
		out.ag_met_note = lastNote(r).text ?? null;
	}
	// só a ÚLTIMA linha não vazia vale: META antes de uma linha nova não encerra
	{
		const { r, g } = scenario();
		turn(r, g, { aborted: false, text: "META ATINGIDA: npm test -> 12 passed\nObs: mudei de ideia" });
		out.ag_last_only_round = g.state()?.round ?? null;
		out.ag_last_only_verdict = g.state()?.last?.verdict ?? null;
	}
	// linha gigante (3 MB) não trava: o tempo é medido e a prova sai cortada
	{
		const { r, g } = scenario();
		const huge = `META ATINGIDA: ${"x".repeat(3_000_000)}`;
		const t0 = Date.now();
		turn(r, g, { aborted: false, text: `${"a".repeat(3_000_000)}\n${huge}` });
		out.ag_giant_ms = Date.now() - t0;
		out.ag_giant_state = g.state() ?? null;
	}
	// erro do agente (sem texto): a meta para com o aviso do erro, sem repetir a rodada
	{
		const { r, g } = scenario();
		const sentBefore = sent.length;
		g.agentSettled({ aborted: false, error: "modelo fora do ar (429)", text: undefined });
		r.advance(1);
		out.ag_error_state = g.state() ?? null;
		out.ag_error_note = lastNote(r).text ?? null;
		out.ag_error_level = lastNote(r).level ?? null;
		out.ag_error_extra_sends = sent.length - sentBefore;
	}
	// agente ocupado: a rodada espera (reagenda), não conta como rodada e não cai no modelo do Pink
	{
		free = false;
		const r = rig();
		const g = make(r);
		const before = sent.length;
		g.start("y", r.ctx);
		out.ag_busy_round = g.state()?.round ?? null;
		out.ag_busy_sent_to_pink = r.sent.length;
		free = true;
		r.advance(5000);
		out.ag_busy_round_after_retry = g.state()?.round ?? null;
		out.ag_busy_sent_after_retry = sent.length - before;
		out.ag_busy_sent_to_pink_after_retry = r.sent.length;
	}
	globalThis.__pinkAgentGoal = undefined;
}
console.log(JSON.stringify(out));
