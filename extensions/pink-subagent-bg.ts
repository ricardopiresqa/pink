// Subagentes em segundo plano (owner 2026-11-18, card 1dfwh7kfzfa), como no Claude Code: com background:true a ferramenta
// subagent devolve na hora um id, a conversa segue livre e o resultado chega depois como mensagem que abre um novo turno.
// Uma linha acima do campo de texto mostra quem está rodando; /subagentes lista e cancela. Ao fechar, trocar ou recarregar
// a sessão (session_shutdown) os filhos são abortados e nada é entregue: o resultado nunca cai em outra conversa.
// Copiado para examples/extensions/subagent/background.ts pelo build (rebrand.json); o index.ts do subagente o importa.

import { type Choice, choose, completeFrom, t, unknown } from "./pink-i18n.ts";
export const MAX_BACKGROUND = 4;
const OUTPUT_CAP = 50 * 1024;
const WIDGET = "pink-subagents";

type Item = { agent: string; task: string; cwd?: string };
type Outcome = { failed: boolean; text: string };
type Job = { id: number; agent: string; task: string; started: number; controller: AbortController; tokens: number };
type Run = (item: Item, signal: AbortSignal, onTokens: (output: number) => void) => Promise<Outcome>;
const tokens = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`);

const oneLine = (text: string, max: number) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const clock = (ms: number) => {
	const s = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
// a lateral SESSÕES do mux (pink/mux) lê a contagem deste aviso; fora do mux não escreve nada
const muxWrite = (text: string) => {
	if (process.env.PINK_MUX_CHILD === "1" && process.stdout.isTTY) process.stdout.write(text);
};

const RING = ["◜", "◝", "◞", "◟"]; // o mesmo anel girando da lateral (pink-ui), no lugar do ⏳ parado

// Subagente que falha volta com status (card 1dfwh7kj9v8, mecanismo do OpenBot): em vez do erro cru ou de nada, o
// orquestrador recebe "Status: blocked", o motivo e o último passo, escritos pelo Pink, e decide o que fazer.
// Subagente sem nenhuma mensagem por PINK_SUBAGENT_IDLE_MIN minutos (padrão 30) é encerrado e volta como blocked.
// shortcut: o vigia só vê mensagem completa (message_end/tool_result_end); ferramenta que roda calada mais que isso é cortada; com eventos de ferramenta, rearmar neles
export const idleLimitMs = (env = process.env) => (Number(env.PINK_SUBAGENT_IDLE_MIN) > 0 ? Number(env.PINK_SUBAGENT_IDLE_MIN) : 30) * 60_000;

type Result = { agent: string; task?: string; exitCode: number; messages: any[]; stderr: string; stopReason?: string; errorMessage?: string; [k: string]: any };

const lastText = (messages: any[]) => {
	for (let i = messages.length - 1; i >= 0; i--)
		if (messages[i]?.role === "assistant") for (const part of messages[i].content ?? []) if (part?.type === "text" && part.text?.trim()) return part.text;
	return "";
};

export function blockedReason(result: Result): string {
	const error = String(result.errorMessage ?? "");
	const detail = oneLine(`${error} ${result.stderr ?? ""}`, 400);
	const with_ = (text: string) => (detail ? `${text}: ${detail}` : text);
	if (result.stopReason === "timeout") {
		const min = Math.round((result.idleMs ?? idleLimitMs()) / 60_000);
		return t(`nenhuma mensagem por ${min} min, encerrado pelo Pink (PINK_SUBAGENT_IDLE_MIN muda o tempo)`, `ningún mensaje por ${min} min, terminado por Pink (PINK_SUBAGENT_IDLE_MIN cambia el tiempo)`, `no message for ${min} min, stopped by Pink (PINK_SUBAGENT_IDLE_MIN changes the time)`);
	}
	if (/context (length|window)|maximum context|token limit|too many tokens|prompt is too long|context_length_exceeded|janela de contexto/i.test(detail)) return with_(t("contexto estourado", "contexto desbordado", "context overflow"));
	// códigos HTTP só no erro do provedor: no stderr inteiro um "500" pode ser linha, porta ou contagem
	if (/model.*(not found|does not exist|unavailable|not available)|unknown model|no api key|ECONNREFUSED|fetch failed|rate limit|overloaded|quota/i.test(detail) || /\b(401|403|404|429|500|502|503)\b/.test(error))
		return with_(t("modelo fora do ar ou indisponível", "modelo caído o no disponible", "model down or unavailable"));
	if (result.stopReason === "aborted") return with_(t("interrompido", "interrumpido", "aborted"));
	if (result.stopReason === "empty" || (result.exitCode === 0 && result.stopReason !== "error" && !lastText(result.messages))) return t("resposta vazia: o subagente terminou sem texto", "respuesta vacía: el subagente terminó sin texto", "empty response: the subagent finished without text");
	return with_(t("erro", "error", "error"));
}

export function lastStep(messages: any[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i];
		if (msg?.role !== "assistant") continue;
		const parts = msg.content ?? [];
		const call = [...parts].reverse().find((p: any) => p?.type === "toolCall");
		if (call) return oneLine(`${call.name} ${JSON.stringify(call.arguments ?? {})}`, 200);
		const text = parts.find((p: any) => p?.type === "text" && p.text?.trim());
		if (text) return oneLine(text.text, 200);
	}
	return t("nenhum (falhou antes do primeiro passo)", "ninguno (falló antes del primer paso)", "none (failed before the first step)");
}

// o texto que o orquestrador recebe no lugar da saída do subagente que falhou
export function blockedNote(result: Result): string {
	return [
		t("[Nota do Pink, não do subagente]", "[Nota de Pink, no del subagente]", "[Pink note, not from the subagent]"),
		"Status: blocked",
		`${t("Agente", "Agente", "Agent")}: ${result.agent}`,
		`${t("Motivo", "Motivo", "Reason")}: ${blockedReason(result)}`,
		`${t("Último passo", "Último paso", "Last step")}: ${lastStep(result.messages ?? [])}`,
		t("Decida você: tente outro modelo ou outro agente, ou avise a pessoa. Não espere por este subagente.", "Decide tú: prueba otro modelo u otro agente, o avisa a la persona. No esperes a este subagente.", "Your call: try another model or another agent, or tell the person. Do not wait for this subagent."),
	].join("\n");
}

// vigia de inatividade: cada evento do subagente (alive) rearma o relógio; parado demais, aborta e devolve timeout
export async function watchSubagent<R extends Result>(signal: AbortSignal | undefined, run: (inner: AbortSignal, alive: (r?: R) => void) => Promise<R>, fallback: R, idleMs = idleLimitMs()): Promise<R> {
	const inner = new AbortController();
	let idle = false;
	let last: R | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const arm = () => {
		clearTimeout(timer);
		timer = setTimeout(() => ((idle = true), inner.abort()), idleMs);
		(timer as any).unref?.();
	};
	const onAbort = () => inner.abort();
	if (signal?.aborted) inner.abort();
	else signal?.addEventListener("abort", onAbort, { once: true });
	arm();
	const timedOut = (r: R | undefined): R => ({ ...(r ?? fallback), exitCode: 1, stopReason: "timeout", idleMs });
	try {
		const result = await run(inner.signal, (r) => {
			if (r) last = r;
			arm();
		});
		if (idle) return timedOut(result);
		// terminou sem texto: só aqui, no fim, vira "empty"; durante a execução a tela não marca falha
		if (result.exitCode === 0 && result.stopReason !== "error" && result.stopReason !== "aborted" && !lastText(result.messages)) return { ...result, stopReason: "empty" };
		return result;
	} catch (error) {
		if (idle) return timedOut(last);
		throw error; // cancelado pela pessoa: segue como antes
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

export function createBackground(pink: any, { now = Date.now, write = muxWrite } = {}) {
	const jobs = new Map<number, Job>();
	let next = 1;
	let closed = false;
	let ui: any;
	let timer: ReturnType<typeof setInterval> | undefined;
	let shown = 0;
	(globalThis as any).__pinkSubagentJobs = jobs; // a seção SUBAGENTES da lateral lê daqui

	const lines = () => [
		...[...jobs.values()].map((job) => `${RING[Math.floor(now() / 125) % RING.length]} #${job.id} ${job.agent} · ${oneLine(job.task, 60)} · ${clock(now() - job.started)} · ↓ ${tokens(job.tokens)} tokens`),
		t("   /subagentes para listar ou cancelar", "   /subagentes para listar o cancelar", "   /subagentes to list or cancel"),
	];
	const refresh = () => {
		try {
			// embaixo da caixa de texto, como o painel do Claude Code (owner 2026-11-20, card 1dfwh7kg4g2)
			// com a lateral visível (pink-ui), eles aparecem na seção SUBAGENTES de lá
			ui?.setWidget(WIDGET, jobs.size && !closed && !(globalThis as any).__pinkRightOn ? lines() : undefined, { placement: "belowEditor" });
		} catch {
			/* tela já fechada */
		}
		const count = closed ? 0 : jobs.size;
		if (count !== shown) {
			shown = count; // só quando muda: o relógio redesenha a cada segundo, o aviso ao mux não
			try {
				write(`\x1b]9;pink-subagents=${count}\x07`);
			} catch {
				/* terminal fechado */
			}
		}
		if (jobs.size && !closed && !timer) {
			timer = setInterval(refresh, 125); // o relógio de cada linha e o anel girando
			timer.unref?.();
		} else if ((!jobs.size || closed) && timer) {
			clearInterval(timer);
			timer = undefined;
		}
	};

	const finish = (job: Job, outcome: Outcome) => {
		if (!jobs.delete(job.id) || closed) return; // sessão encerrada: nada é entregue
		refresh();
		const cancelled = job.controller.signal.aborted;
		const verb = cancelled ? t("foi cancelado", "fue cancelado", "was cancelled") : outcome.failed ? t("falhou", "falló", "failed") : t("terminou", "terminó", "finished");
		const body = outcome.text.length > OUTPUT_CAP ? `${outcome.text.slice(0, OUTPUT_CAP)}\n\n${t(`[saída cortada em ${OUTPUT_CAP} caracteres]`, `[salida cortada en ${OUTPUT_CAP} caracteres]`, `[output cut at ${OUTPUT_CAP} characters]`)}` : outcome.text;
		pink.sendMessage(
			{
				customType: "subagent-result",
				display: true,
				content: `${t("Subagente em segundo plano", "Subagente en segundo plano", "Background subagent")} #${job.id} (${job.agent}) ${verb}.\n\n${body || t("(sem saída)", "(sin salida)", "(no output)")}`,
				details: { id: job.id, agent: job.agent, failed: outcome.failed, cancelled, blocked: outcome.failed && !cancelled }, // blocked: a nota do Pink veio no lugar da saída
			},
			// cancelado pela pessoa: o modelo fica sabendo no próximo turno, sem abrir um sozinho
			cancelled ? { deliverAs: "nextTurn" } : { triggerTurn: true, deliverAs: "followUp" },
		);
	};

	function start(items: Item[], chain: boolean, run: Run, ctx: any): { text: string; error: boolean } {
		if (chain) return { text: t("background não vale no modo chain (cada passo depende do anterior). Use single ou tasks.", "background no sirve en modo chain (cada paso depende del anterior). Usa single o tasks.", "background does not work in chain mode (each step depends on the previous one). Use single or tasks."), error: true };
		if (jobs.size + items.length > MAX_BACKGROUND)
			return { text: t(`Limite de ${MAX_BACKGROUND} subagentes em segundo plano (rodando: ${jobs.size}). Espere um terminar ou rode sem background.`, `Límite de ${MAX_BACKGROUND} subagentes en segundo plano (en ejecución: ${jobs.size}). Espera a que uno termine o ejecuta sin background.`, `Limit of ${MAX_BACKGROUND} background subagents (running: ${jobs.size}). Wait for one to finish or run without background.`), error: true };
		ui = ctx.ui;
		const started = items.map((item) => {
			const job: Job = { id: next++, agent: item.agent, task: item.task, started: now(), controller: new AbortController(), tokens: 0 };
			jobs.set(job.id, job);
			run(item, job.controller.signal, (output) => {
				job.tokens = Math.max(job.tokens, Number(output) || 0); // o relógio de 1 s redesenha
			})
				.then(
					(outcome) => finish(job, outcome),
					(error) => finish(job, { failed: true, text: String(error?.message ?? error) }),
				)
				.catch(() => {}); // erro ao entregar não pode derrubar o Pink (unhandledRejection)
			return job;
		});
		refresh();
		const ids = started.map((job) => `#${job.id} (${job.agent})`).join(", ");
		return {
			text: `Iniciado em segundo plano: ${ids}. O resultado chega sozinho como mensagem quando terminar; siga com outra coisa, não espere nem consulte.`,
			error: false,
		};
	}

	function cancel(which: string): number {
		const targets = which === "todos" || which === "all" ? [...jobs.values()] : [jobs.get(Number(which.replace(/^#/, "")))].filter(Boolean) as Job[];
		for (const job of targets) job.controller.abort();
		return targets.length;
	}

	const none = () => t("Nenhum subagente em segundo plano. Peça ao agente para rodar um subagente em segundo plano.", "No hay subagentes en segundo plano. Pide al agente que ejecute un subagente en segundo plano.", "No background subagents. Ask the agent to run a background subagent.");
	const options = (): Choice[] => [
		{ value: "listar", description: jobs.size ? t("mostra os que estão rodando", "muestra los que están corriendo", "shows the running ones") : t("nada rodando agora", "nada corriendo ahora", "nothing running now") },
		...(jobs.size ? [{ value: "cancelar todos", description: t("cancela todos", "cancela todos", "cancels all") }] : []),
		...[...jobs.keys()].map((id) => ({ value: `cancelar ${id}` })),
	];
	pink.registerCommand("subagentes", {
		description: t("Subagentes em segundo plano: lista; 'cancelar <n>' ou 'cancelar todos'", "Subagentes en segundo plano: lista; 'cancelar <n>' o 'cancelar todos'", "Background subagents: list; 'cancel <n>' or 'cancel all'"),
		getArgumentCompletions: completeFrom(options),
		handler: async (args: string, ctx: any) => {
			if (!args.trim() && jobs.size) {
				const choice = await choose(ctx, "/subagentes", options());
				if (choice === undefined) return;
				args = choice;
			}
			const [verb, target] = args.trim().split(/\s+/);
			if (verb && !["listar", "list", "cancelar", "cancel"].includes(verb)) return unknown(ctx, "/subagentes", args.trim(), options());
			if ((verb === "cancelar" || verb === "cancel") && !jobs.size) return void ctx.ui.notify(none(), "warning");
			if (verb === "cancelar" || verb === "cancel") {
				const count = target ? cancel(target) : 0;
				if (!count) return unknown(ctx, "/subagentes", args.trim(), options());
				ctx.ui.notify(t(`Cancelando ${count} subagente(s).`, `Cancelando ${count} subagente(s).`, `Cancelling ${count} subagent(s).`), "info");
				return;
			}
			ctx.ui.notify(jobs.size ? lines().slice(0, -1).join("\n") : none(), "info");
		},
	});

	pink.on("session_shutdown", () => {
		closed = true;
		for (const job of jobs.values()) job.controller.abort();
		jobs.clear();
		refresh();
	});

	return { start, cancel, jobs };
}
