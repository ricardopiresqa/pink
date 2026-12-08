// Resumo ao voltar (owner 2026-12-08): quando a pessoa volta ao Pink depois de ficar fora (>= 2 min), uma nota curta
// do que aconteceu enquanto isso (agente terminou ou espera resposta, arquivos alterados, subagentes e jobs, erros).
// Sem modelo: só conta o que as próprias extensões já veem. Mostra uma vez por volta; /recap mostra a qualquer hora.
// Foco: o mux repassa CSI I/O só à sessão ativa; terminal que não avisa foco: o intervalo entre duas teclas conta.
import { noArgs, t } from "./pink-i18n.ts";
import { readFocus } from "./pink-notify.ts";

export const AWAY_MS = 120_000;

export type Recap = { files: Set<string>; done: number; jobs: number; errors: number; outcome?: "done" | "waiting" | "error" };
export const emptyRecap = (): Recap => ({ files: new Set(), done: 0, jobs: 0, errors: 0 });

// a nota, ou undefined quando nada mudou (nunca avisa à toa)
export function recapText(recap: Recap, ms: number): string | undefined {
	const names = [...recap.files].slice(0, 3).map((file) => file.split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g, " ") ?? "").join(", ");
	const more = recap.files.size > 3 ? "…" : "";
	const parts: string[] = [];
	if (recap.outcome === "error") parts.push(t("o agente parou com erro", "el agente se detuvo con error", "the agent stopped with an error"));
	else if (recap.outcome === "waiting") parts.push(t("está esperando sua resposta", "espera tu respuesta", "it is waiting for your answer"));
	else if (recap.outcome === "done") parts.push(t("o agente terminou", "el agente terminó", "the agent finished"));
	if (recap.files.size) parts.push(t(`${recap.files.size} arquivo(s) alterado(s): ${names}${more}`, `${recap.files.size} archivo(s) modificado(s): ${names}${more}`, `${recap.files.size} file(s) changed: ${names}${more}`));
	if (recap.done) parts.push(t(`${recap.done} subagente(s) terminaram`, `${recap.done} subagente(s) terminaron`, `${recap.done} subagent(s) finished`));
	if (recap.jobs) parts.push(t(`${recap.jobs} job(s) terminaram`, `${recap.jobs} job(s) terminaron`, `${recap.jobs} job(s) finished`));
	if (recap.errors) parts.push(t(`houve ${recap.errors} erro(s)`, `hubo ${recap.errors} error(es)`, `${recap.errors} error(s) happened`));
	if (!parts.length) return undefined;
	const min = Math.max(1, Math.round(ms / 60_000));
	return t(`Enquanto você esteve fora (${min} min): ${parts.join("; ")}.`, `Mientras estuviste fuera (${min} min): ${parts.join("; ")}.`, `While you were away (${min} min): ${parts.join("; ")}.`);
}

export default function (pink: any) {
	if (process.env.PINK_SUBAGENT) return;
	let recap = emptyRecap();
	let since = Date.now(); // quando a pessoa saiu (ou a última tecla, se o terminal não avisa foco)
	let focused = true;
	let focusKnown = false;
	let ui: any;
	let unsubscribe: (() => void) | undefined;
	const leave = () => { since = Date.now(); recap = emptyRecap(); };
	// volta: mostra a nota se ficou fora o bastante e algo mudou; zera para a próxima volta
	const back = () => {
		const away = Date.now() - since;
		const text = away >= AWAY_MS ? recapText(recap, away) : undefined;
		if (text) ui?.notify?.(text, "info");
		leave();
	};
	const onInput = (data: string) => {
		const { focus } = readFocus(data); // só lê; o pink-notify continua dono do consumo do foco
		if (focus === undefined) { if (!focusKnown) back(); return undefined; }
		focusKnown = true;
		if (focus && !focused) { focused = true; back(); }
		else if (!focus && focused) { focused = false; leave(); }
		return undefined;
	};
	pink.on("session_start", async (_event: any, ctx: any) => {
		if (ctx?.mode !== "tui" || unsubscribe) return;
		ui = ctx.ui;
		unsubscribe = ctx.ui?.onTerminalInput?.(onInput);
	});
	pink.on("session_shutdown", async () => { unsubscribe?.(); unsubscribe = undefined; });
	pink.on("tool_result", async (event: any) => {
		if (event?.isError) recap.errors++;
		if (event?.toolName === "subagent" && Array.isArray(event.details?.results)) recap.done += event.details.results.length;
		const file = String(event?.input?.path ?? event?.input?.file_path ?? "").replace(/^@/, "");
		if (!event?.isError && (event?.toolName === "write" || event?.toolName === "edit") && file) recap.files.add(file);
	});
	pink.on("message_end", async (event: any) => {
		const message = event?.message;
		if (message?.role !== "custom") return;
		if (message.customType === "subagent-result") { recap.done++; if (message.details?.failed) recap.errors++; }
		if (message.customType === "background-shell") recap.jobs++;
	});
	pink.on("agent_end", async (event: any) => {
		const last = [...(event?.messages ?? [])].reverse().find((message: any) => message?.role === "assistant");
		if (!last || last.stopReason === "aborted") return;
		const text = (Array.isArray(last.content) ? last.content : []).filter((part: any) => part?.type === "text").map((part: any) => String(part.text ?? "")).join("").trim();
		recap.outcome = last.stopReason === "error" ? "error" : text.endsWith("?") ? "waiting" : "done";
	});
	pink.on("ui_prompt_start", async () => { recap.outcome = "waiting"; }); // permissão ou escolha esperando a pessoa
	pink.registerCommand?.("recap", {
		description: t("Mostra o que aconteceu enquanto você estava fora desta sessão", "Muestra lo que pasó mientras estabas fuera de esta sesión", "Shows what happened while you were away from this session"),
		handler: noArgs("/recap", async (_args: any, ctx: any) => {
			ctx.ui?.notify?.(recapText(recap, Date.now() - since) ?? t("Nada mudou desde que você saiu.", "Nada cambió desde que saliste.", "Nothing changed since you left."), "info");
		}),
	});
}
