// Recap (extensions/pink-recap.ts) e /side (extensions/pink-side.ts) rodados com um host falso, sem agente de verdade.
// Relógio controlado por Date.now; o host registra on/registerCommand/ui e o modelo é um complete falso.
// Uso: node recap_side_driver.mjs <pink root>. Saída: uma linha JSON com o que foi observado em cada cenário.
import { pathToFileURL } from "node:url";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "recap-side-"));
const agentDir = path.join(scratch, "agent");
fs.mkdirSync(agentDir, { recursive: true });
fs.writeFileSync(path.join(agentDir, "idioma"), "pt");
process.env.PINK_CODING_AGENT_DIR = agentDir;

const clock = { t: 1_000_000_000 };
Date.now = () => clock.t;
const advance = (seconds) => { clock.t += seconds * 1000; };
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));
let seq = 0;
const load = (name) => import(pathToFileURL(path.join(root, "extensions", name)).href + `?v=${++seq}`);
const out = {};

// ---------- recap ----------
async function recapRig() {
	const mod = await load("pink-recap.ts");
	const handlers = {}, commands = {}, notes = [], inputs = [];
	mod.default({ on: (event, fn) => ((handlers[event] ??= []).push(fn)), registerCommand: (name, def) => (commands[name] = def) });
	const ctx = { mode: "tui", ui: { notify: (text, level) => notes.push({ text, level }), onTerminalInput: (fn) => (inputs.push(fn), () => {}) } };
	const emit = async (event, payload) => { for (const fn of handlers[event] ?? []) await fn(payload, ctx); };
	await emit("session_start", { reason: "startup" });
	const key = (data) => { for (const fn of inputs) fn(data); };
	const recap = () => commands.recap.handler("", ctx);
	const write = (file, isError = false) => emit("tool_result", { toolName: "write", input: { path: file }, isError });
	return { emit, key, notes, recap, write, last: () => notes.at(-1) };
}
const LOSE = "\x1b[O", GAIN = "\x1b[I";

// R1: fora menos de 120 s com mudança: nada aparece
{
	const r = await recapRig();
	r.key(LOSE); await r.write("src/a.ts"); advance(50); r.key(GAIN);
	out.r1_foraCurtaComMudanca = r.notes.length;
}
// R2: fora 120 s ou mais com mudança: uma nota; a seguir sem mudança não repete
{
	const r = await recapRig();
	r.key(LOSE); advance(10); await r.write("src/a.ts"); advance(130); r.key(GAIN);
	const first = r.last()?.text ?? null;
	r.key(LOSE); advance(200); r.key(GAIN);
	out.r2_notaUmaVez = { count: r.notes.length, level: r.last()?.level ?? null, hasFile: /1 arquivo\(s\) alterado\(s\): a\.ts/.test(first ?? ""), hasHeader: /Enquanto você esteve fora/.test(first ?? "") };
}
// R3: fora 120 s ou mais sem mudança: nada aparece
{
	const r = await recapRig();
	r.key(LOSE); advance(200); r.key(GAIN);
	out.r3_foraSemMudanca = r.notes.length;
}
// R4: /recap sem mudança diz que nada mudou
{
	const r = await recapRig();
	await r.recap();
	out.r4_recapVazio = r.last()?.text ?? null;
}
// R5: /recap com mudança mostra o resumo e não zera (chamar de novo mostra de novo)
{
	const r = await recapRig();
	await r.write("src/a.ts");
	await r.recap(); const a = r.last()?.text ?? null;
	await r.recap(); const b = r.last()?.text ?? null;
	out.r5_recapComMudanca = { same: a === b, hasFile: /src|a\.ts/.test(a ?? "") || /a\.ts/.test(a ?? ""), text: a };
}
// R6: escrita com erro não conta como arquivo; o erro conta
{
	const r = await recapRig();
	await r.write("src/a.ts", true);
	await r.recap();
	out.r6_erroNaoEhArquivo = r.last()?.text ?? null;
}
// R7: o mesmo arquivo conta uma vez
{
	const r = await recapRig();
	await r.write("src/a.ts"); await r.write("src/a.ts");
	await r.recap();
	out.r7_arquivoUmaVez = r.last()?.text ?? null;
}
// R8: subagente, job e agent_end com erro aparecem no resumo
{
	const r = await recapRig();
	await r.emit("message_end", { message: { role: "custom", customType: "subagent-result", details: {} } });
	await r.emit("message_end", { message: { role: "custom", customType: "background-shell", details: {} } });
	await r.emit("agent_end", { messages: [{ role: "assistant", stopReason: "error", content: [] }] });
	await r.recap();
	out.r8_subagenteJobErro = r.last()?.text ?? null;
}
// R9: agent_end abortado não muda o desfecho
{
	const r = await recapRig();
	await r.emit("agent_end", { messages: [{ role: "assistant", stopReason: "aborted", content: [{ type: "text", text: "x" }] }] });
	await r.recap();
	out.r9_abortadoIgnorado = r.last()?.text ?? null;
}
// R10: sem foco reportado (terminal sem CSI I/O): o intervalo entre duas teclas conta
{
	const r = await recapRig();
	await r.write("src/a.ts");
	advance(200); r.key("a");
	out.r10_semFocoIntervalo = { count: r.notes.length, hasFile: /a\.ts/.test(r.last()?.text ?? "") };
}

// ---------- side ----------
async function sideRig(n, opts = {}) {
	const mod = await load("pink-side.ts");
	const commands = {}, notes = [], customs = [], writes = [], calls = [];
	mod.default({ registerCommand: (name, def) => (commands[name] = def) });
	const complete = opts.complete ?? (async () => ({ content: [{ type: "text", text: "resposta" }], stopReason: "stop" }));
	const ctx = {
		mode: "tui",
		model: opts.noModel ? undefined : { id: "m", provider: "p" },
		modelRegistry: { complete: (...args) => { calls.push(args); return complete(...args); } },
		sessionManager: { getBranch: () => [{ type: "message", message: { role: "user", content: "oi" } }] },
		appendEntry: (...args) => writes.push(["appendEntry", args]),
		sendMessage: (...args) => writes.push(["sendMessage", args]),
		sendUserMessage: (...args) => writes.push(["sendUserMessage", args]),
		ui: {
			notify: (text, level) => notes.push({ text, level }),
			custom: (factory, options) => {
				const comp = factory({}, { fg: (_name, text) => text }, {}, () => (comp.closedCalls = (comp.closedCalls ?? 0) + 1));
				customs.push({ comp, options });
				return Promise.resolve();
			},
		},
	};
	return { n, commands, notes, customs, writes, calls, ctx, side: (q) => commands.side.handler(q, ctx), last: () => notes.at(-1) };
}

{ // S1: vazio mostra o uso, sem chamar modelo
	const s = await sideRig(1);
	await s.side("   ");
	out.s1_vazio = { level: s.last().level, usage: /Uso:/.test(s.last().text), calls: s.calls.length };
}
{ // S2: acima de 2000 recusa, sem chamar modelo
	const s = await sideRig(2);
	await s.side("x".repeat(2001));
	out.s2_muitoLongo = { level: s.last().level, msg: s.last().text, calls: s.calls.length };
}
{ // S3: exatamente 2000 é aceito
	const s = await sideRig(3);
	await s.side("x".repeat(2000)); await flush();
	out.s3_limiteExato = { calls: s.calls.length, panels: s.customs.length };
}
{ // S4: sem modelo ativo: aviso
	const s = await sideRig(4, { noModel: true });
	await s.side("oi");
	out.s4_semModelo = { level: s.last().level, calls: s.calls.length };
}
{ // S5: sucesso mostra o painel; nada entra na sessão; esc fecha
	const s = await sideRig(5);
	await s.side("o que é X?"); await flush();
	const panel = s.customs[0];
	out.s5_sucesso = {
		panels: s.customs.length,
		overlay: panel?.options?.overlay === true,
		renderHasAnswer: panel ? panel.comp.render(60).some((line) => line.includes("resposta")) : false,
		writes: s.writes.length,
		notesDuringSuccess: s.notes.length,
	};
	if (panel) panel.comp.handleInput("\x1b");
	out.s5_esc = { closedCalls: panel?.comp.closedCalls ?? 0 };
}
{ // S6: falha do modelo não lança; vira aviso
	const s = await sideRig(6, { complete: async () => { throw new Error("boom"); } });
	let threw = false;
	try { await s.side("oi"); await flush(); } catch { threw = true; }
	out.s6_falhaNaoLanca = { threw, level: s.last().level, hasMsg: /boom/.test(s.last().text), panels: s.customs.length };
}
{ // S7: erro de cota vindo do modelo (stopReason error) vira aviso de cota
	const s = await sideRig(7, { complete: async () => ({ stopReason: "error", errorMessage: "rate limit 429" }) });
	await s.side("oi"); await flush();
	out.s7_erroDoModelo = { level: s.last().level, quota: /cota/.test(s.last().text), panels: s.customs.length };
}
{ // S8: um por vez: a segunda enquanto a primeira espera é recusada; depois da resposta a próxima passa
	let release;
	const s = await sideRig(8, { complete: () => new Promise((resolve) => (release = resolve)) });
	await s.side("primeira");
	await s.side("segunda");
	const second = { level: s.last().level, busy: /Já há uma pergunta paralela/.test(s.last().text), calls: s.calls.length };
	release({ content: [{ type: "text", text: "ok" }], stopReason: "stop" }); await flush();
	const panelsAfterFirst = s.customs.length;
	const third = s.side("terceira"); // a resposta já chegou: a fila libera
	release?.({ content: [{ type: "text", text: "ok2" }], stopReason: "stop" }); await flush(); await third;
	out.s8_umPorVez = { second, panelsAfterFirst, callsAfterThird: s.calls.length };
}
{ // S9: /btw é o mesmo comando
	const s = await sideRig(9);
	await s.commands.btw.handler("", s.ctx);
	out.s9_btwUso = { level: s.last().level, usage: /Uso:/.test(s.last().text), calls: s.calls.length };
}
{ // S10 (BUG esperado): modelo que ignora o abort prende a fila para sempre
	const realTimeout = globalThis.setTimeout;
	globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, ms === 60_000 ? 5 : ms, ...rest);
	try {
		const s = await sideRig(10, { complete: () => new Promise(() => {}) });
		await s.side("primeira"); await flush(); await flush();
		await s.side("segunda");
		out.s10_timeoutLiberaFila = { secondAccepted: s.calls.length === 2, lastBusy: /Já há uma pergunta paralela/.test(s.last().text) };
	} finally {
		globalThis.setTimeout = realTimeout;
	}
}

process.stdout.write(JSON.stringify(out) + "\n");
