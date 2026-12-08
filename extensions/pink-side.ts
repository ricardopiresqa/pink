// owner 2026-12-08: /side e /btw: pergunta rápida em paralelo ao turno. Não entra no histórico da sessão e não interrompe o agente.
import { t } from "./pink-i18n.ts";

const MAX_QUESTION = 2000; // caracteres da pergunta
const MAX_ANSWER = 6000; // resposta maior que isso vai cortada
const MAX_CONTEXT_TURNS = 6; // últimos turnos enviados como contexto
const MAX_TURN = 500; // cada turno do contexto vai cortado nesse tamanho
const TIMEOUT_MS = 60_000; // shortcut: timeout fixo; subir se modelos lentos forem comuns

let busy = false; // uma pergunta paralela por vez

const textOf = (content: any) => (typeof content === "string" ? content : (content ?? []).filter((part: any) => part?.type === "text").map((part: any) => part.text).join("\n")).trim();
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

// Últimos turnos só como texto; nada disso é gravado na sessão.
function recentTurns(ctx: any): string {
	const entries: any[] = ctx.sessionManager?.getBranch?.() ?? ctx.sessionManager?.getEntries?.() ?? [];
	return entries
		.filter((entry) => entry?.type === "message" && (entry.message?.role === "user" || entry.message?.role === "assistant"))
		.slice(-MAX_CONTEXT_TURNS)
		.map((entry) => `${entry.message.role === "user" ? t("Pessoa", "Persona", "User") : "Pink"}: ${cut(textOf(entry.message.content), MAX_TURN)}`)
		.join("\n");
}

// Chamada direta ao modelo do Pink, sem ferramentas e sem a sessão: o registro de modelos cuida da autenticação.
async function ask(ctx: any, question: string): Promise<string> {
	const system = t(
		"Você responde uma pergunta rápida, em paralelo a outro trabalho. Responda em português, de forma curta. Você não tem ferramentas: não diga que vai executar nada.",
		"Respondes una pregunta rápida, en paralelo a otro trabajo. Responde en español, de forma breve. No tienes herramientas: no digas que vas a ejecutar nada.",
		"You answer a quick question, in parallel to other work. Answer in English, briefly. You have no tools: do not say you will run anything.",
	);
	const turns = recentTurns(ctx);
	const body = `${turns ? `${t("Contexto recente da conversa:", "Contexto reciente de la conversación:", "Recent conversation context:")}\n${turns}\n\n` : ""}${t("Pergunta:", "Pregunta:", "Question:")}\n${question}`;
	const controller = new AbortController();
	let timer: any;
	// limite duro: modelo que ignora o signal não pode deixar o /side preso em "ocupado" (achado da Tifa)
	const limit = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			controller.abort();
			reject(new Error("timeout"));
		}, TIMEOUT_MS);
	});
	try {
		const result: any = await Promise.race([ctx.modelRegistry.complete(ctx.model, { systemPrompt: system, messages: [{ role: "user", content: body, timestamp: Date.now() }] }, { signal: controller.signal }), limit]);
		if (result?.stopReason === "error" || result?.errorMessage) throw new Error(result.errorMessage ?? "model error");
		const answer = textOf(result?.content);
		if (!answer) throw new Error("empty answer");
		return cut(answer, MAX_ANSWER);
	} finally {
		clearTimeout(timer);
	}
}

// Painel efêmero: esc fecha e a resposta some; sem UI de terminal cai no notify.
function show(ctx: any, question: string, answer: string) {
	if (typeof ctx.ui?.custom !== "function" || (ctx.mode && ctx.mode !== "tui")) return ctx.ui.notify(answer, "info");
	const lines = answer.split("\n");
	ctx.ui.custom((_screen: any, theme: any, _keys: any, done: (value: any) => void) => ({
		render(width: number) {
			const inner = Math.max(20, width - 4);
			const fit = (text: string) => (text.length > inner ? `${text.slice(0, inner - 1)}…` : text);
			const height = Math.max(6, Math.floor((process.stdout.rows || 30) * 0.6));
			return [
				theme.fg("accent", t("Pergunta paralela · esc fecha (não fica na conversa)", "Pregunta paralela · esc cierra (no queda en la conversación)", "Side question · esc closes (not kept in the conversation)")),
				theme.fg("muted", fit(question.replace(/\s+/g, " "))),
				theme.fg("borderMuted", "─".repeat(inner)),
				...lines.slice(0, height).map((line) => theme.fg("text", fit(line))),
			];
		},
		invalidate() {},
		handleInput(data: string) {
			if (data === "\x1b") done(undefined);
		},
	}), { overlay: true, overlayOptions: { anchor: "center", width: "80%", maxHeight: "80%" } });
}

function failure(error: any): string {
	const message = String(error?.message ?? error);
	if (error?.name === "AbortError" || /abort/i.test(message)) return t("Pergunta paralela: o modelo demorou demais e foi cancelada.", "Pregunta paralela: el modelo tardó demasiado y se canceló.", "Side question: the model took too long and was cancelled.");
	if (/quota|cota|rate|429|limit|limite/i.test(message)) return t("Pergunta paralela: cota ou limite do modelo atingido. Tente de novo depois ou troque de modelo.", "Pregunta paralela: cuota o límite del modelo alcanzado. Reintente luego o cambie de modelo.", "Side question: model quota or rate limit reached. Try again later or switch model.");
	return t(`Pergunta paralela falhou: ${message}`, `Pregunta paralela falló: ${message}`, `Side question failed: ${message}`);
}

export default function (pink: any) {
	const description = t("Pergunta rápida em paralelo ao turno, sem entrar na conversa: /side <pergunta> (ou /btw)", "Pregunta rápida en paralelo al turno, sin entrar en la conversación: /side <pregunta> (o /btw)", "Quick question in parallel to the turn, not kept in the conversation: /side <question> (or /btw)");
	const handler = async (args: string, ctx: any) => {
		const question = String(args ?? "").trim();
		if (!question) return ctx.ui.notify(t("Uso: /side <pergunta> (ou /btw <pergunta>). A resposta aparece num painel e não entra na conversa.", "Uso: /side <pregunta> (o /btw <pregunta>). La respuesta aparece en un panel y no entra en la conversación.", "Usage: /side <question> (or /btw <question>). The answer shows in a panel and is not added to the conversation."), "info");
		if (question.length > MAX_QUESTION) return ctx.ui.notify(t(`Pergunta grande demais (${question.length}/${MAX_QUESTION} caracteres).`, `Pregunta demasiado larga (${question.length}/${MAX_QUESTION} caracteres).`, `Question too long (${question.length}/${MAX_QUESTION} characters).`), "error");
		if (!ctx.model || typeof ctx.modelRegistry?.complete !== "function") return ctx.ui.notify(t("Sem modelo ativo para responder a pergunta paralela.", "Sin modelo activo para responder la pregunta paralela.", "No active model to answer the side question."), "warning");
		if (busy) return ctx.ui.notify(t("Já há uma pergunta paralela em andamento. Espere a resposta.", "Ya hay una pregunta paralela en curso. Espere la respuesta.", "A side question is already running. Wait for the answer."), "warning");
		busy = true;
		ctx.ui.notify(t("Pergunta paralela enviada: a resposta aparece num painel.", "Pregunta paralela enviada: la respuesta aparece en un panel.", "Side question sent: the answer shows in a panel."), "info");
		// sem await: o turno do agente segue; a resposta chega quando o modelo responder
		ask(ctx, question)
			.then((answer) => show(ctx, question, answer))
			.catch((error) => ctx.ui.notify(failure(error), "warning"))
			.finally(() => {
				busy = false;
			});
	};
	pink.registerCommand("side", { description, handler });
	pink.registerCommand("btw", { description, handler });
}
