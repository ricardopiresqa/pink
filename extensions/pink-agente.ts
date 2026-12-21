// Sessão inteira num agente instalado (owner 2026-11-23, card 1dfwh7kgf8k), como o OpenBot faz: com /agente claude (ou
// codex, opencode, cline...), o que a pessoa digita vai para o programa oficial do agente, com o login, a cota e o
// histórico dele, e a resposta aparece no Pink. A conversa continua entre mensagens (claude --resume, codex
// thread/resume, ACP session/load). /agente off volta ao modelo do Pink, que vê a conversa (as mensagens ficam na sessão).
// O transporte é o mesmo dos subagentes externos (examples/extensions/subagent/external.ts, cards 1dfwh7kgf8g/h/j).
import { t, unknown } from "./pink-i18n.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeKept, externalAgents, listModels, pinkExtras, remoteDb, runExternal, setKeptModel, steerClaude, subagentEnd, viaAgent, warmKept } from "../examples/extensions/subagent/external.ts";
import { deleteExternal, freshModified, historyOfAny, inUse, LABELS, lastAskFound, listExternal, missingTurns, parseExternal, sessionInfo, type External } from "./pink-sessoes-externas.ts";
import { idleLimitMs } from "../examples/extensions/subagent/background.ts";
import { bulleted, elapsedLabel, fit, runLabel, shortModel, stallNote, streamedTokens, thinkingLabel, cleanLine as clean, tailLine, thinkingNow, stripThothRules, thothConfigured, toolSummary, userBarLines, BAR, workingLabel, clearDone, showDone, stageLines, trailOf, framedAsk, outputTail, tailRows, exitFailed, QUEUE_HINT, agentMark } from "./pink-ui.ts";

// reabrir o Pink volta ao último usado, modelo logado ou agente (owner 2026-11-28). O agente fica neste arquivo; o modelo
// logado o motor grava como padrão a cada troca (rebrand.json, remember-last-model-module)
export const lastFile = (dir = process.env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent")) => path.join(dir, "agente-ultimo.json");
export type LastAgent = { agent: string; model?: string; effort?: string };
export function readLast(file = lastFile()): LastAgent | undefined {
	return validLast(readJson(file));
}
// cada sessão do Pink guarda a própria escolha (null = modelo logado); o arquivo global só vale para sessão sem nada gravado
const CHOICE = "pink-agente-escolha";
export function sessionChoice(branch: any[] | undefined): LastAgent | null | undefined {
	const entry = [...(branch ?? [])].reverse().find((e: any) => e?.type === "custom" && e.customType === CHOICE);
	return entry ? (validLast(entry.data) ?? null) : undefined;
}
function validLast(data: any): LastAgent | undefined {
	const name = /^[\w./:@-]+$/; // a mesma regra do /agente: o modelo e o esforço vão para a linha de comando do agente
	if (typeof data?.agent !== "string" || !name.test(data.agent)) return undefined;
	if (data.model !== undefined && !(typeof data.model === "string" && name.test(data.model))) return undefined;
	if (data.effort !== undefined && !(typeof data.effort === "string" && /^[a-z]+$/.test(data.effort))) return undefined;
	return data;
}
export function writeLast(value: LastAgent | undefined, file = lastFile()) {
	try {
		if (!value) return fs.rmSync(file, { force: true });
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify(value));
	} catch {
		/* só conveniência: sem gravar, o Pink abre no modelo logado */
	}
}

// o Pink junto (card 1dfwh7kgfjx): MCPs do mcp.json, AGENTS.md e skills do Pink, mais o próprio Pink como MCP
function readJson(file: string) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch {
		return undefined;
	}
}
// pink_tela (owner 2026-11-24): o agente instalado usa a tela DESTE Pink, a que a pessoa ligou com /tela ligar, pelo MCP
// do Pink. Pipe local com uma chave aleatória (o nome do pipe outros usuários conseguem listar; a chave só vai nos argumentos
// do MCP, que só o próprio usuário lê). Cada pedido passa pelo execute da tela: desligada recusa, agir pede confirmação aqui.
// pink_pergunta (owner 2026-12-11: "era pra vc ter colocado as respostas clicáveis"): o claude -p não tem o AskUserQuestion,
// então a pergunta com opções vem pelo mesmo pipe e a pessoa escolhe na janela do Pink; "Outra resposta" abre o texto livre
export const PERGUNTA = "__pergunta";
// aprovação delegada (owner 2026-12-11: "funcionar como um agente nativo logado, encadear"): o claude -p não tem quem
// responda "posso rodar isto?" e recusava tudo. Com --permission-prompt-tool ele pergunta aqui, na janela do Pink, e segue
export const PERMISSAO = "__permissao";
// as perguntas do próprio agente (AskUserQuestion do Claude Code, owner 2026-12-11: "no /agente as perguntas clicáveis não
// aparecem"): no -p ele pede aprovação da ferramenta e só segue com as respostas em updatedInput.answers. Aqui a pessoa
// escolhe na janela do Pink e as respostas voltam no formato dele ({ "texto da pergunta": "rótulo" }, vários separados por vírgula)
export async function askQuestions(ctx: any, input: any) {
	const questions = (Array.isArray(input?.questions) ? input.questions : []).slice(0, 4);
	if (!questions.length || !ctx?.hasUI || typeof ctx.ui?.select !== "function") return undefined;
	const other = t("Outra resposta (escrever)", "Otra respuesta (escribir)", "Other answer (type it)");
	const done = t("Concluir", "Terminar", "Done");
	const answers: Record<string, string> = {};
	for (const item of questions) {
		const question = String(item?.question ?? "").trim();
		const labels = (Array.isArray(item?.options) ? item.options : []).map((option: any) => String(option?.label ?? "").trim()).filter(Boolean);
		if (!question) return undefined;
		const header = item?.header ? `${String(item.header)}: ${question}` : question;
		if (!labels.length) {
			// pergunta aberta (sem opções, como as do Codex): a pessoa escreve a resposta
			const typed = String((await ctx.ui.input?.(header, "")) ?? "").trim();
			if (!typed) return null;
			answers[question] = typed;
			continue;
		}
		const picked: string[] = [];
		for (;;) {
			const choice = await ctx.ui.select(item?.multiSelect && picked.length ? `${header} (${picked.join(", ")})` : header, [...labels.filter((label: string) => !picked.includes(label)), other, ...(item?.multiSelect && picked.length ? [done] : [])]);
			if (!choice) return null; // a pessoa fechou a pergunta
			if (choice === done) break;
			if (choice === other) {
				const typed = String((await ctx.ui.input?.(question, "")) ?? "").trim();
				if (!typed) return null;
				picked.push(typed);
			} else picked.push(String(choice));
			if (!item?.multiSelect) break;
		}
		answers[question] = picked.join(", ");
	}
	return answers;
}
export async function permission(args: any, ctx?: any) {
	const reply = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }], isError: false });
	const tool = String(args?.tool_name ?? "ferramenta");
	const input = args?.input && typeof args.input === "object" ? args.input : {};
	if (tool === "AskUserQuestion") {
		const answers = await askQuestions(ctx, input);
		if (answers === undefined) return reply({ behavior: "deny", message: "Sem janela do Pink para a pessoa responder: faça a pergunta em texto, com as opções numeradas." });
		if (answers === null) return reply({ behavior: "deny", message: "A pessoa fechou a pergunta sem responder. Não siga como se ela tivesse aceitado." });
		return reply({ behavior: "allow", updatedInput: { ...input, answers } });
	}
	const confirm = (globalThis as any).__pinkExternalAsk;
	if (!confirm) return reply({ behavior: "deny", message: "Sem janela do Pink para a pessoa aprovar; peça a ela o /permissoes ou rode no terminal." });
	const main = [input.command, input.file_path, input.path, input.url, input.pattern, input.prompt, input.description].find((value) => typeof value === "string" && value.trim());
	const body = String(main ?? JSON.stringify(input)).slice(0, 1500);
	const ok = await confirm(t(`O agente quer usar ${tool}`, `El agente quiere usar ${tool}`, `The agent wants to use ${tool}`), body);
	return reply(ok ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "A pessoa negou esta ação no Pink. Não tente de novo do mesmo jeito; pergunte o que ela prefere." });
}
export async function ask(ctx: any, args: any) {
	const reply = (text: string, isError = false) => ({ content: [{ type: "text", text }], isError });
	const question = String(args?.pergunta ?? "").trim();
	const options = (Array.isArray(args?.opcoes) ? args.opcoes : []).map((item: any) => String(item ?? "").trim()).filter(Boolean).slice(0, 6);
	if (!question || !options.length) return reply("Informe a pergunta e as opções.", true);
	if (!ctx?.hasUI || typeof ctx.ui?.select !== "function") return reply("Sem tela no Pink para a pessoa responder: faça a pergunta em texto, com as opções numeradas.", true);
	const other = t("Outra resposta (escrever)", "Otra respuesta (escribir)", "Other answer (type it)");
	const picked = await ctx.ui.select(question, [...options, other]);
	if (!picked) return reply("A pessoa fechou a pergunta sem responder. Não siga como se ela tivesse aceitado.");
	if (picked !== other) return reply(`A pessoa escolheu: ${picked}`);
	const typed = String((await ctx.ui.input?.(question, "")) ?? "").trim();
	return reply(typed ? `A pessoa respondeu: ${typed}` : "A pessoa fechou a pergunta sem responder. Não siga como se ela tivesse aceitado.");
}
export function telaBridge(getCtx: () => any, tela: () => any = () => Reflect.get(globalThis, "__pinkTela")) {
	const key = crypto.randomUUID();
	const id = crypto.randomUUID();
	const pipe = process.platform === "win32" ? `\\\\.\\pipe\\pink-agente-tela-${id}` : path.join(os.tmpdir(), `pink-agente-tela-${id}.sock`);
	const fail = (text: string) => ({ content: [{ type: "text", text }], isError: true });
	const answer = async (request: any) => {
		const given = Buffer.from(String(request?.key ?? ""));
		if (given.length !== key.length || !crypto.timingSafeEqual(given, Buffer.from(key))) return fail("Chave errada.");
		if (request?.action === PERGUNTA) return ask(getCtx(), request.args);
		if (request?.action === PERMISSAO) return permission(request.args, getCtx());
		const screen = tela();
		if (!screen?.execute) return fail(t("A tela do Pink não está disponível neste Pink.", "La pantalla de Pink no está disponible en este Pink.", "Pink's screen is not available in this Pink."));
		const args = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args : {};
		const done = await screen.execute("pink-agente", { action: String(request.action ?? ""), args }, undefined, undefined, getCtx() ?? { hasUI: false });
		return { content: done?.content ?? [], isError: Boolean(done?.isError) };
	};
	const server = net.createServer((socket) => {
		let buffer = "";
		socket.setEncoding("utf8");
		socket.on("error", () => undefined);
		socket.on("data", (chunk: string) => {
			buffer += chunk;
			if (buffer.length > 1_000_000) return void socket.destroy();
			const end = buffer.indexOf("\n");
			if (end < 0) return;
			let request: any;
			try {
				request = JSON.parse(buffer.slice(0, end));
			} catch {
				return void socket.destroy();
			}
			buffer = "";
			answer(request).then(
				(value) => socket.end(`${JSON.stringify(value)}\n`),
				(error) => socket.end(`${JSON.stringify(fail(String(error?.message ?? error)))}\n`),
			);
		});
	});
	server.on("error", () => undefined);
	server.listen(pipe);
	server.unref();
	return { pipe, key, close: () => server.close() };
}

export function gatherExtras(pink: any, dir = process.env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent"), tela?: { pipe: string; key: string }) {
	let rules = "";
	try {
		rules = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
		if (!thothConfigured()) rules = stripThothRules(rules);
	} catch {
		/* sem regras globais */
	}
	let skills: any[] = [];
	try {
		skills = (pink.getCommands?.() ?? []).filter((command: any) => command.source === "skill" && String(command.name).startsWith("skill:")).map((command: any) => ({ name: command.name.slice(6), description: command.description, path: command.sourceInfo?.path }));
	} catch {
		/* sem skills */
	}
	const server = { command: process.execPath, args: [path.join(path.dirname(fileURLToPath(import.meta.url)), "pink-mcp-server.mjs"), ...(tela ? ["--tela", tela.pipe, tela.key] : [])] };
	return pinkExtras({ mcp: readJson(path.join(dir, "mcp.json"))?.mcpServers ?? {}, rules, skills, server });
}

const STATUS = "pink-agente";
// subagentes do opencode (owner 2026-11-25: "ta usando subagente, mas eu não vejo"): pelo ACP só chega a chamada da
// ferramenta; cada subagente é uma sessão filha no banco do opencode, com a última mensagem dizendo se terminou
export function opencodeDb(env: NodeJS.ProcessEnv = process.env, home = os.homedir()) {
	return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "opencode", "opencode.db");
}
const tree = (table: string) => `WITH RECURSIVE tree(id, depth) AS (SELECT id, 1 FROM ${table} WHERE parent_id = ? UNION ALL SELECT s.id, depth + 1 FROM ${table} s JOIN tree ON s.parent_id = tree.id WHERE depth < 3)`;
// opencode 2.x: session_v2 diz o estado (ocupado, ocioso com o resultado, suspenso)
const CHILDREN_SQL = `${tree("session_v2")}
SELECT s.title, s.agent, s.time_created AS created, s.time_updated AS updated, s.time_busy AS busy, s.time_idle AS idle, s.idle_outcome AS outcome, s.time_suspended AS suspended
FROM session_v2 s JOIN tree ON s.id = tree.id WHERE s.time_updated > ? ORDER BY s.time_created`;
// opencode 1.x (até 14/10): a última mensagem diz se terminou
const LEGACY_SQL = `${tree("session")}
SELECT s.title, s.agent, s.time_created AS created, s.time_updated AS updated, (SELECT data FROM message m WHERE m.session_id = s.id ORDER BY m.time_created DESC LIMIT 1) AS last
FROM session s JOIN tree ON s.id = tree.id WHERE s.time_updated > ? ORDER BY s.time_created`;
// `external` é o transporte ("acp"), não o agente: olhar o nome e o executável (owner 2026-11-25, subagentes sumiam)
export const isOpencode = (agent: any) => /opencode/i.test(`${agent?.name ?? ""} ${agent?.bin ?? ""}`);
// o que o agente não viu: a conversa depois da última resposta dele (ou toda, se ele nunca falou nesta sessão), com o modelo
// do Pink e outros agentes; vai antes do pedido para ele continuar de onde o outro parou (owner 2026-11-26)
const textOfContent = (content: any) => (typeof content === "string" ? content : (content ?? []).filter((part: any) => part?.type === "text").map((part: any) => part.text).join("\n")).trim();
export function contextFor(entries: any[] | undefined, agent: string, max = 16000): string {
	const list = entries ?? [];
	let from = 0;
	list.forEach((entry, index) => {
		if (entry?.type === "custom_message" && entry.customType === "pink-agente" && entry.details?.agent === agent) from = index + 1;
	});
	const lines = list.slice(from).map((entry) => {
		if (entry?.type === "message" && entry.message?.role === "user") return `${t("Pessoa", "Persona", "User")}: ${textOfContent(entry.message.content)}`;
		if (entry?.type === "message" && entry.message?.role === "assistant") {
			const text = textOfContent(entry.message.content);
			return text ? `${t("Modelo do Pink", "Modelo de Pink", "Pink model")}${entry.message.model ? ` (${entry.message.model})` : ""}: ${text}` : "";
		}
		if (entry?.type === "custom_message" && entry.customType === "pink-agente-pedido") return `${t("Pessoa", "Persona", "User")} → ${entry.details?.agent}: ${entry.details?.text ?? ""}`;
		if (entry?.type === "custom_message" && entry.customType === "pink-agente") return `${entry.details?.agent}: ${textOfContent(entry.content)}`;
		if (entry?.type === "custom_message" && entry.customType === "pink-agente-trabalho") return `${entry.details?.agent}: ${textOfContent(entry.content)}`;
		return "";
	}).filter((line) => line.replace(/^[^:]*:\s*/, "").trim());
	if (!lines.length) return "";
	let body = lines.join("\n\n");
	if (body.length > max) body = `…${body.slice(body.length - max)}`; // shortcut: corta pelo começo; um resumo pelo modelo seria melhor em conversa muito longa
	return `${t("Contexto: antes deste pedido a conversa no Pink seguiu sem você. O que aconteceu:", "Contexto: antes de este pedido la conversación en Pink siguió sin ti. Lo que pasó:", "Context: before this request the conversation in Pink went on without you. What happened:")}\n\n${body}\n\n${t("Pedido atual:", "Pedido actual:", "Current request:")}`;
}

// o pedido que o agente largou ao trocarem o modelo, para o novo modelo do Pink continuar
export const handoffText = (agent: string, asks: string[]) =>
	`${t(`O ${agent} foi interrompido na troca de modelo. O que ele já fez está acima; continue este pedido:`, `${agent} fue interrumpido al cambiar de modelo. Lo que ya hizo está arriba; continúa este pedido:`, `${agent} was stopped by the model switch. What it already did is above; continue this request:`)}\n\n${asks.filter((ask) => ask.trim()).join("\n\n")}`;
export const CHILD_DONE_SHOWN_MS = 15000;
function childState(row: any, now: number): { state: "running" | "paused" | "done" | "failed" | "stopped"; end?: number } {
	if (row.last === undefined) {
		const busy = Number(row.busy) || 0;
		const idle = Number(row.idle) || 0;
		if (idle && idle >= busy) return { state: row.outcome === "failed" ? "failed" : row.outcome === "interrupted" ? "stopped" : "done", end: idle };
		// o opencode grava time_suspended também na sessão que está trabalhando (owner 2026-11-28: aparecia "pausado");
		// só vale como pausa se ela parou de gravar. shortcut: um comando mudo por mais de 5 min também aparece pausado
		if (row.suspended && Number(row.suspended) >= busy && now - Number(row.updated) > 5 * 60000) return { state: "paused" };
		return { state: "running" };
	}
	let last: any = {};
	try {
		last = row.last ? JSON.parse(row.last) : {};
	} catch {}
	if (last.error) return { state: "failed", end: Number(row.updated) };
	const done = last.role === "assistant" && Boolean(last.time?.completed) && Boolean(last.finish) && last.finish !== "tool-calls";
	return done ? { state: "done", end: Number(row.updated) } : { state: "running" };
}
const CHILD_MARK: Record<string, string | undefined> = { running: undefined, paused: "‖", done: "✓", failed: "✗", stopped: "−" };
export function childAgents(rows: any[], now: number) {
	const out: any[] = [];
	for (const row of rows ?? []) {
		const { state, end } = childState(row, now);
		if (end && now - end > CHILD_DONE_SHOWN_MS) continue; // terminou há tempo: sai da lista
		if (!end && now - Number(row.updated) > 10 * 60000) continue; // parado há 10 min: o processo morreu
		const title = String(row.title ?? "");
		const named = title.match(/^(.*?)\s*\(@([\w.-]+) subagent\)\s*$/);
		out.push({ agent: named?.[2] ?? (row.agent || "subagente"), task: (named?.[1] ?? title).trim(), started: Number(row.created), mark: CHILD_MARK[state], clock: end ? `${Math.round((end - Number(row.created)) / 1000)}s` : state === "paused" ? t("pausado", "pausado", "paused") : undefined, running: !end });
	}
	return out;
}
// o banco do opencode é lido fora do processo (remoteDb, ver pink-external-agents): as quatro leituras abaixo são assíncronas
export async function readChildren(file: string, rootId: string, now = Date.now(), open: (f: string) => any = remoteDb): Promise<any[]> {
	if (!rootId || !fs.existsSync(file)) return [];
	let db: any;
	try {
		db = open(file);
		const since = now - 10 * 60000;
		const has = async (table: string) => Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
		const rows = [...((await has("session_v2")) ? await db.prepare(CHILDREN_SQL).all(rootId, since) : []), ...((await has("session")) ? await db.prepare(LEGACY_SQL).all(rootId, since) : [])];
		return childAgents(rows, now);
	} catch {
		return []; // banco trancado, versão sem a tabela ou Node sem node:sqlite: só não mostra
	} finally {
		try {
			db?.close?.();
		} catch {}
	}
}

// subagentes em segundo plano do opencode (owner 2026-11-29: "o Cloud parou e o agente não continuou"): no terminal do
// opencode o pai retoma quando um filho termina; pelo ACP o turno já acabou e ninguém avisa. Filhos diretos das últimas
// 3 h, com a hora da última mensagem de cada um
export async function opencodeBackground(file: string, rootId: string, now = Date.now(), open: (f: string) => any = remoteDb): Promise<any[]> {
	if (!rootId || !fs.existsSync(file)) return [];
	let db: any;
	try {
		db = open(file);
		return await db.prepare("SELECT s.id, s.title, s.agent, s.time_busy AS busy, s.time_idle AS idle, s.idle_outcome AS outcome, (SELECT max(m.time_created) FROM session_message m WHERE m.session_id = s.id) AS last FROM session_v2 s WHERE s.parent_id = ? AND s.time_created > ?").all(rootId, now - 3 * 3600000) as any[];
	} catch {
		return [];
	} finally {
		try {
			db?.close?.();
		} catch {}
	}
}
export const CHILD_DEAD_MS = 10 * 60000;
// o que mudou desde a última olhada: `seen` guarda o estado de cada filho (running, done, failed, dead); devolve os que
// terminaram e os que morreram (ocupados sem mensagem nova há 10 min). Na primeira olhada (seen vazio) só o morto conta:
// o que terminou antes de o Pink abrir já foi entregue
export function backgroundChanges(rows: any[], seen: Map<string, string>, now = Date.now()) {
	const first = seen.size === 0;
	const finished: any[] = [];
	const dead: any[] = [];
	for (const row of rows) {
		const busy = Number(row.busy) || 0;
		const idle = Number(row.idle) || 0;
		const state = idle && idle >= busy ? (row.outcome === "failed" ? "failed" : "done") : busy && now - Number(row.last || busy) > CHILD_DEAD_MS ? "dead" : "running";
		const before = seen.get(row.id);
		seen.set(row.id, state);
		if (state === before) continue;
		if (state === "dead") dead.push(row);
		else if (state !== "running" && !first && before) finished.push({ ...row, state });
	}
	return { finished, dead };
}
const childName = (row: any) => `${row.agent ? `${row.agent}: ` : ""}${String(row.title ?? "").trim() || "subagente"}`;
export const backgroundText = (finished: any[], dead: any[]) =>
	[
		finished.length ? t(`Subagentes em segundo plano terminaram: ${finished.map((row) => `${childName(row)} (${row.state === "failed" ? "falhou" : "pronto"})`).join("; ")}. Leia o resultado deles e continue de onde parou.`, `Subagentes en segundo plano terminaron: ${finished.map((row) => `${childName(row)} (${row.state === "failed" ? "falló" : "listo"})`).join("; ")}. Lee su resultado y continúa desde donde quedaste.`, `Background subagents finished: ${finished.map((row) => `${childName(row)} (${row.state === "failed" ? "failed" : "done"})`).join("; ")}. Read their result and continue where you stopped.`) : "",
		dead.length ? t(`Estes subagentes estão parados há mais de 10 min sem nenhuma mensagem (o processo deles morreu): ${dead.map(childName).join("; ")}. Não espere por eles: confira o que já ficou feito (arquivos, testes) e relance só o que falta, ou faça você mesmo.`, `Estos subagentes están detenidos hace más de 10 min sin ningún mensaje (su proceso murió): ${dead.map(childName).join("; ")}. No los esperes: revisa lo que ya quedó hecho (archivos, pruebas) y relanza solo lo que falta, o hazlo tú.`, `These subagents have been stuck for over 10 min with no message (their process died): ${dead.map(childName).join("; ")}. Don't wait for them: check what is already done (files, tests) and relaunch only what is missing, or do it yourself.`) : "",
	].filter(Boolean).join("\n\n");

// o turno do opencode visto pelo banco dele (owner 2026-11-29: compactou e "não voltou"; na verdade um subagente falhou na hora
// e o opencode ficou esperando para sempre): compactando agora, compactações desde `since`, tempo sem novidade com a sessão
// ocupada, e se há ferramenta ou subagente ainda rodando (aí o silêncio é trabalho, não trava)
export async function opencodeTurn(file: string, id: string, since: number, now = Date.now(), open: (f: string) => any = remoteDb): Promise<any> {
	if (!id || !fs.existsSync(file)) return undefined;
	let db: any;
	try {
		db = open(file);
		const session = await db.prepare("SELECT time_compacting AS compacting, time_busy AS busy, time_idle AS idle FROM session_v2 WHERE id = ?").get(id);
		if (!session) return undefined;
		const compactions = Number((await db.prepare("SELECT count(*) AS n FROM session_message WHERE session_id = ? AND type = 'compaction' AND time_created > ?").get(id, since))?.n ?? 0);
		const last = await db.prepare("SELECT id, time_updated AS updated FROM session_message WHERE session_id = ? ORDER BY seq DESC LIMIT 1").get(id);
		const running = ((await db.prepare("SELECT data FROM session_part WHERE message_id = ?").all(last?.id ?? "")) as any[]).some((row) => {
			try {
				return ["running", "pending"].includes(JSON.parse(row.data)?.state?.status);
			} catch {
				return false;
			}
		});
		const child = Number((await db.prepare("SELECT count(*) AS n FROM session_v2 WHERE parent_id = ? AND time_busy IS NOT NULL AND (time_idle IS NULL OR time_idle < time_busy)").get(id))?.n ?? 0) > 0;
		const busy = Boolean(session.busy) && (!session.idle || session.idle < session.busy);
		return { compacting: Boolean(session.compacting), compactions, inFlight: running || child, quietMs: busy && last?.updated ? now - Number(last.updated) : undefined };
	} catch {
		return undefined; // banco trancado ou versão sem as tabelas: só não vigia
	} finally {
		try {
			db?.close?.();
		} catch {}
	}
}
export const STALL_MS = 3 * 60000;
// o último pedido ao agente que ficou sem a resposta gravada (a queda do processo cortou o turno no meio)
export function interruptedAsk(entries: any[] | undefined, name: string): string | undefined {
	for (const e of [...(entries ?? [])].reverse()) {
		if (e?.type !== "custom_message" || e.details?.agent !== name) continue;
		if (e.customType === "pink-agente") return undefined;
		if (e.customType === "pink-agente-pedido") return String(e.details?.text ?? "");
	}
	return undefined;
}
// o modelo do Pink parou no meio: a última mensagem é do usuário, resultado de ferramenta ou pedido de ferramenta
export function interruptedNative(entries: any[] | undefined): string | undefined {
	const messages = (entries ?? []).filter((e) => e?.type === "message" && e.message);
	const last = messages.at(-1)?.message;
	if (!last || !(last.role === "user" || last.role === "toolResult" || (last.role === "assistant" && last.stopReason === "toolUse"))) return undefined;
	const ask = [...messages].reverse().find((e) => e.message.role === "user")?.message;
	return ask ? textOfContent(ask.content) : undefined;
}
// o pedido de verdade dentro de uma retomada anterior (owner 2026-11-29: cada queda embrulhava a retomada de novo,
// "Pedido: O Pink caiu… Pedido: O Pink caiu… Pedido: sim"); o último "Pedido:"/"Request:" é o original
const RESUMED = /^(O Pink caiu|Pink se cayó|Pink crashed|Você parou sem terminar|Te detuviste sin terminar|You stopped without finishing)/;
export const originalAsk = (text: string) => (RESUMED.test(text.trim()) ? (text.split(/\n\n(?:Pedido|Request): /).at(-1) ?? text) : text);
export const resumeText = (raw: string, crashed = false, text = originalAsk(raw)) =>
	crashed
		? t(
				`O Pink caiu enquanto você trabalhava e reabriu esta sessão. Continue o pedido abaixo de onde parou. Antes de refazer qualquer coisa, confira o que já foi feito (arquivos, cards, comandos), para não duplicar.\n\nPedido: ${text}`,
				`Pink se cayó mientras trabajabas y reabrió esta sesión. Continúa el pedido de abajo desde donde quedó. Antes de rehacer algo, revisa lo que ya se hizo (archivos, tarjetas, comandos), para no duplicar.\n\nPedido: ${text}`,
				`Pink crashed while you were working and reopened this session. Continue the request below from where you stopped. Before redoing anything, check what is already done (files, cards, commands) so nothing is duplicated.\n\nRequest: ${text}`,
			)
		: t(
		`Você parou sem terminar: a resposta anterior ficou presa (um subagente ou ferramenta falhou e nada voltou), e eu a cancelei. Continue o pedido abaixo de onde parou. Antes de refazer qualquer coisa, confira o que já foi feito (arquivos, cards, comandos), para não duplicar.\n\nPedido: ${text}`,
		`Te detuviste sin terminar: la respuesta anterior quedó trabada (un subagente o herramienta falló y nada volvió), y la cancelé. Continúa el pedido de abajo desde donde quedó. Antes de rehacer algo, revisa lo que ya se hizo (archivos, tarjetas, comandos), para no duplicar.\n\nPedido: ${text}`,
		`You stopped before finishing: the previous answer got stuck (a subagent or tool failed and nothing came back), and I cancelled it. Continue the request below from where you stopped. Before redoing anything, check what is already done (files, cards, commands) so nothing is duplicated.\n\nRequest: ${text}`,
	);

// os subagentes que o próprio fluxo do agente contou (Claude, Codex e ACP: pink-external-agents marca início e fim)
export function liveAgents(result: any, now: number) {
	return Object.values(result?.subagents ?? {})
		.filter((item: any) => !item.end || now - item.end <= CHILD_DONE_SHOWN_MS)
		.map((item: any) => ({ agent: item.agent, task: item.task, started: item.started, mark: item.state === "failed" ? "✗" : item.end ? "✓" : undefined, clock: item.end ? `${Math.round((item.end - item.started) / 1000)}s` : undefined, running: !item.end }));
}

const WIDGET = "pink-agente-trabalhando";
const CHILDREN = "pink-agente-subagentes";
const QUEUE = "pink-agente-fila";
// o id da conversa do agente fica nos detalhes de cada resposta gravada na sessão do Pink: reabrir a sessão e escolher o
// mesmo agente retoma a conversa dele (claude --resume, codex thread/resume, ACP session/load)
export const lastAgentSession = (entries: any[] | undefined, name: string): string | undefined =>
	[...(entries ?? [])].reverse().find((e) => e?.type === "custom_message" && e.customType === "pink-agente" && e.details?.agent === name && typeof e.details?.session === "string" && e.details.session)?.details.session;
// fila como no Claude Code (owner 2026-11-24): cada mensagem esperando aparece em cinza acima da caixa, numa linha
export const queueLines = (queue: string[], width: number) => queue.map((text) => fit(`> ${String(text).replace(/\s+/g, " ").trim()}`, width));
const THOUGHT_MAX = 8000; // o pensamento guardado na sessão, por passo
// como o OpenCode: o trabalho antes da resposta vira uma linha "+ 4 comandos, 4 pensamentos" que abre com clique
export function workSummary(list: any[]) {
	const tools = list.filter((step) => step.kind === "tool").reduce((sum, step) => sum + (Number(String(step.line).match(/ ×(\d+)$/)?.[1]) || 1), 0);
	const thoughts = list.filter((step) => step.kind === "thinking").length;
	const parts = [];
	if (tools) parts.push(`${tools} ${tools === 1 ? t("comando", "comando", "command") : t("comandos", "comandos", "commands")}`);
	if (thoughts) parts.push(`${thoughts} ${thoughts === 1 ? t("pensamento", "pensamiento", "thought") : t("pensamentos", "pensamientos", "thoughts")}`);
	return parts.join(", ");
}
// a resposta final fica de fora do grupo; o que vem antes dela (pensamentos, ferramentas e textos do meio) entra
export function splitWork(list: any[]) {
	const last = list.map((step) => step.kind).lastIndexOf("text");
	return last < 0 ? { work: list, answer: [] } : { work: list.slice(0, last), answer: list.slice(last) };
}

const fresh = () => ({ messages: [] as any[], stderr: "", exitCode: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 } });

// nomes e argumentos de cada agente (Claude: Read/file_path, Glob...) viram os do Pink, para a linha sair igual à nativa
const NAMES: Record<string, string> = { multiedit: "edit", glob: "find", notebookedit: "edit" };
export function pinkTool(part: any, cwd = "") {
	// MCP no Claude e no codex vem como mcp__<servidor>__<ferramenta>: fica só a ferramenta
	const raw = String(part?.name ?? "tool").replace(/^mcp__.+?__/, "");
	const name = NAMES[raw.toLowerCase()] ?? raw.toLowerCase();
	const args = { ...(part?.arguments ?? {}) };
	// pink_tela: a linha diz o que fez na tela (tela · click 120, 340), não só o nome da ferramenta repetido
	if (name === "pink_tela") return tela(args.action, args.args);
	const file = args.path ?? args.file_path ?? args.filePath ?? args.notebook_path;
	if (file) args.path = cwd && path.isAbsolute(String(file)) ? path.relative(cwd, String(file)) || "." : String(file);
	// o "execute" do opencode roda código que chama ferramentas MCP (tools.pink.pink_tela(...)): mostra as ferramentas
	const code = String(args.code ?? "");
	const actions = [...code.matchAll(/action["']?\s*:\s*["']([\w-]+)["']/g)].map((match) => match[1]);
	if (actions.length && /pink_tela\s*\(/.test(code)) return tela(actions.join(", "));
	const called = [...new Set([...code.matchAll(/tools\.[\w$-]+\.([\w$-]+)\s*\(/g)].map((match) => match[1]))];
	if (called.length) return called.join(", ");
	const line = toolSummary(name, args);
	return line === name && args.title ? String(args.title) : line;
}

function tela(action: unknown, args: any = {}) {
	const a = args && typeof args === "object" ? args : {};
	const what = a.text !== undefined ? `"${String(a.text).slice(0, 40)}"` : a.key ?? (Array.isArray(a.keys) ? a.keys.join("+") : a.x !== undefined ? `${a.x}, ${a.y}` : a.name ?? a.direction ?? "");
	return ["tela ·", String(action || "?"), what].filter(Boolean).join(" ");
}

// arquivos que o agente editou ou criou nesta resposta, para ALTERAÇÕES (mesmos nomes de ferramenta de pinkTool)
export function fileChanges(result: any, cwd = "") {
	const out: { path: string; status: string }[] = [];
	for (const message of result.messages) {
		for (const part of message.content ?? []) {
			if (part.type !== "toolCall") continue;
			const raw = String(part.name ?? "").toLowerCase();
			const args = part.arguments ?? {};
			const file = args.path ?? args.file_path ?? args.filePath ?? args.notebook_path;
			if (!file || !["edit", "write"].includes(NAMES[raw] ?? raw)) continue;
			out.push({ path: cwd && path.isAbsolute(String(file)) ? path.relative(cwd, String(file)) : String(file), status: args.created ? "novo" : "editado" });
		}
	}
	return out;
}

// SESSÃO e ALTERAÇÕES com o agente ligado: os turnos dele nesta sessão mais o que está em andamento
export function agentPanel(entries: any[] | undefined, name: string, model = "", live?: any, session = "", cwd = "") {
	const turns = (entries ?? []).filter((entry) => entry?.type === "custom_message" && entry.customType === "pink-agente" && entry.details?.agent === name).map((entry) => entry.details);
	if (live) turns.push({ usage: live.usage, model: live.model, session });
	// o codex informa o total da conversa inteira (vale o último de cada uma); os outros, só o de cada resposta
	const usages = name === "codex" ? [...new Map(turns.filter((turn) => turn.usage?.input || turn.usage?.output).map((turn) => [turn.session, turn.usage])).values()] : turns.map((turn) => turn.usage);
	const sum = (key: string) => usages.reduce((total: number, usage: any) => total + (Number(usage?.[key]) || 0), 0);
	const models = [...new Set(turns.map((turn) => turn.model).filter((used) => used && used !== name))];
	const pending = live ? [{ type: "custom_message", customType: "pink-agente", details: { changes: fileChanges(live, cwd) } }] : [];
	return { name, models: models.length ? models : model ? [model] : [], input: sum("input"), output: sum("output"), cost: sum("cost"), answered: turns.length - (live ? 1 : 0), pending };
}

// os passos da resposta, na ordem: pensou, ferramentas e textos (o desenho usa; o modelo do Pink lê o texto puro)
export function steps(result: any, cwd = "") {
	const out: any[] = [];
	for (const message of result.messages) {
		for (const part of message.content ?? []) {
			if (part.type === "text" && part.text?.trim()) out.push({ kind: "text", text: part.text });
			// o pensamento chega de uma vez: tempo quase 0 não diz nada; o texto fica para abrir com clique ou ctrl+t (owner 2026-11-25)
			else if (part.type === "thinking") out.push({ kind: "thinking", ms: part.ms >= 100 ? part.ms : 0, text: String(part.thinking ?? "").trim().slice(0, THOUGHT_MAX) });
			else if (part.type === "toolCall") {
				const child = result.subagents?.[part.id]; // lançamento de subagente: bloco próprio com nome e tarefa
				// o fim da saída (⎿), como no modelo logado: só de comando ou de ferramenta que falhou
				const shell = ["bash", "powershell", "shell"].includes(String(part.name).toLowerCase());
				const failed = Boolean(part.failed) || (shell && exitFailed(part.output));
				const tail = failed || shell ? outputTail(part.output) : undefined;
				const line = pinkTool(part, cwd) + (failed ? ` · ${t("erro", "error", "error")}` : "");
				out.push(child ? { kind: "agents", list: [{ agent: child.agent, task: child.task }] } : { kind: "tool", line, ...(tail?.lines.length ? { tail, failed } : {}) });
			}
		}
	}
	return out;
}

// como no Claude Code: ferramentas seguidas viram uma linha de resumo. A tela vira "tela · 16 ações: list_windows,
// get_window_state ×5, click ×4..." e linhas iguais em sequência viram "linha ×N" (antes eram dezenas de linhas iguais)
// como no Claude Code: "● 3 subagentes lançados" e uma linha por subagente, com a tarefa (owner 2026-11-28)
export function agentLines(list: { agent: string; task?: string }[]) {
	const head = list.length === 1 ? t("1 subagente lançado", "1 subagente lanzado", "1 subagent launched") : `${list.length} ${t("subagentes lançados", "subagentes lanzados", "subagents launched")}`;
	return { head, items: list.map((item, index) => ({ branch: index === list.length - 1 ? "└" : "├", agent: clean(item.agent), task: clean(item.task) })) };
}
export function compact(list: any[]) {
	const out: any[] = [];
	for (const step of list) {
		const last = out.at(-1);
		if (step.kind === "agents" && last?.kind === "agents") {
			out[out.length - 1] = { kind: "agents", list: [...last.list, ...step.list] };
			continue;
		}
		const screen = step.kind === "tool" && String(step.line).startsWith("tela · ");
		if (screen && last?.screen) last.actions.push(String(step.line).split(" ")[2]);
		else if (step.kind === "tool" && last?.kind === "tool" && !last.screen && last.base === step.line) last.count++;
		else out.push(screen ? { kind: "tool", screen: true, actions: [String(step.line).split(" ")[2]], first: step.line } : step.kind === "tool" ? { ...step, base: step.line, count: 1 } : step);
	}
	return out.map((step) => {
		if (step.screen) {
			if (step.actions.length === 1) return { kind: "tool", line: step.first };
			const counts = new Map<string, number>();
			for (const action of step.actions) counts.set(action, (counts.get(action) ?? 0) + 1);
			const names = [...counts].map(([action, n]) => (n > 1 ? `${action} ×${n}` : action)).join(", ");
			return { kind: "tool", line: `tela · ${step.actions.length} ${t("ações", "acciones", "actions")}: ${names}` };
		}
		return step.kind === "tool" ? { kind: "tool", line: step.count > 1 ? `${step.base} ×${step.count}` : step.base, ...(step.tail ? { tail: step.tail, failed: step.failed } : {}) } : step;
	});
}

// Claude Code e Codex avisam que a cota acabou como TEXTO da resposta, não como erro: sem isto o Pink mostrava a frase
// como se fosse uma resposta e nada avisava (owner 2026-11-29). Só vale para resposta curta que é a própria frase.
export const limitNotice = (answer: string) => {
	const text = String(answer ?? "").replace(/\s+/g, " ").trim();
	return text.length > 0 && text.length < 300 && /hit your (usage )?limit|usage limit (reached|exceeded)|limit reached|out of (extra )?usage|rate.?limit(ed)?\b|you'?ve reached your|resets? (at|in|on) \d|acabou a cota|limite de uso/i.test(text) ? text : "";
};

export function render(result: any, cwd = ""): string {
	const all = compact(steps(result, cwd));
	const tools = all.filter((step) => step.kind === "tool" || step.kind === "agents").map((step) => (step.kind === "tool" ? `→ ${step.line}` : step.list.map((item: any) => `→ ${t("subagente", "subagente", "subagent")} ${item.agent}: ${item.task}`).join("\n")));
	const answer = all.filter((step) => step.kind === "text").at(-1)?.text ?? "";
	const body = [tools.join("\n"), answer].filter(Boolean).join("\n\n");
	if (result.stopReason === "error") return [body, `⚠ ${result.errorMessage}`].filter(Boolean).join("\n\n");
	return body || t("(sem resposta)", "(sin respuesta)", "(no answer)");
}

// o que o agente está fazendo, ao vivo, acima do "Trabalhando" (owner 2026-11-27, como o OpenCode): os últimos passos
// (pensou, ferramentas, textos) e o que ainda está chegando. O texto vem de fora: sem caracteres de controle
const LIVE_STEPS = 6;
export function liveLines(result: any, width: number, cwd = ""): string[] {
	const room = Math.max(10, width - 4);
	const head = (text: unknown) => { const line = clean(text); return line.length > room ? `${line.slice(0, room - 1)}…` : line; };
	const tail = (text: unknown) => tailLine(text, room);
	const done = compact(steps(result, cwd)).flatMap((step: any) => {
		if (step.kind === "agents") {
			const block = agentLines(step.list);
			return [`● ${block.head}`, ...block.items.map((item) => `  ${item.branch} ${head(`${item.agent}${item.task ? ` (${item.task})` : ""}`)}`)];
		}
		if (step.kind === "tool" && step.tail) return [`→ ${head(step.line)}`, ...tailRows({ fg: (_name: string, text: string) => text }, step.tail, { width: room, hint: "" })];
		return [step.kind === "tool" ? `→ ${head(step.line)}` : step.kind === "thinking" ? thinkingLabel(step.ms) : `● ${head(step.text)}`];
	});
	const part = result.partial;
	const now = !part?.text ? [] : part.kind === "thinking"
		? thinkingNow(part.text, room)
		: String(part.text).split("\n").filter((line) => clean(line)).slice(-3).map((line, index) => `${index ? " " : "●"} ${tail(line)}`);
	const hidden = done.length - LIVE_STEPS;
	const earlier = hidden > 0 ? [t(`  … ${hidden} passos antes`, `  … ${hidden} pasos antes`, `  … ${hidden} earlier steps`)] : [];
	return [...earlier, ...done.slice(-LIVE_STEPS), ...now].map((line) => ` ${line}`);
}

const outputOf = (result: any) => result.usage?.output || result.messages.reduce((sum: number, message: any) => sum + streamedTokens(message), 0);

const label = (agent: any) => [agent.name, agent.model, agent.effort].filter(Boolean).join(" · ");

const loadTui = () => Promise.all([import("@earendil-works/pi-tui"), import("@earendil-works/pi-coding-agent")]);

// menu com busca, como o /model: digitar filtra (busca aproximada), setas escolhem, Enter confirma, Esc cancela.
// Sem tela interativa (testes, RPC) cai no ui.select de sempre.
const NAV = ["up", "down", "pageUp", "pageDown", "enter", "escape"] as const;
export async function pick(ctx: any, title: string, options: string[], load: () => Promise<any[]> = loadTui): Promise<string | undefined> {
	if (typeof ctx.ui?.custom !== "function" || (ctx.mode && ctx.mode !== "tui")) return ctx.ui.select(title, options);
	const [tui] = await load();
	return ctx.ui.custom((screen: any, theme: any, _keys: any, done: (value: string | undefined) => void) => {
		const input = new tui.Input({ prompt: "> ", placeholder: t("digite para buscar", "escribe para buscar", "type to search"), placeholderStyle: (text: string) => theme.fg("dim", text) });
		const style = { selectedPrefix: (s: string) => theme.fg("accent", s), selectedText: (s: string) => theme.fg("accent", s), description: (s: string) => theme.fg("muted", s), scrollInfo: (s: string) => theme.fg("dim", s), noMatch: (s: string) => theme.fg("warning", s) };
		const items = options.map((option) => ({ value: option, label: option }));
		let list: any;
		const build = () => {
			const query = input.getValue().trim();
			list = new tui.SelectList(query ? tui.fuzzyFilter(items, query, (item) => item.label) : items, 12, style);
			list.onSelect = (item: any) => done(item.value);
			list.onCancel = () => done(undefined);
		};
		build();
		return {
			get focused() {
				return input.focused;
			},
			set focused(value: boolean) {
				input.focused = value;
			},
			render: (width: number) => [theme.fg("accent", title), ...input.render(width), ...list.render(width)],
			invalidate() {
				input.invalidate?.();
				list.invalidate();
			},
			handleInput(data: string) {
				if (NAV.some((key) => tui.matchesKey(data, key))) list.handleInput(data);
				else {
					const before = input.getValue();
					input.handleInput(data);
					if (input.getValue() !== before) build();
				}
				screen.requestRender?.();
			},
		};
	});
}

export default function (pink: any, list: typeof externalAgents = externalAgents, run: typeof runExternal = runExternal, models: typeof listModels = listModels, extras: (tela?: { pipe: string; key: string }) => any = (tela) => gatherExtras(pink, undefined, tela), load: () => Promise<any[]> = loadTui, bridge: typeof telaBridge = telaBridge, warm: typeof warmKept = run === runExternal ? warmKept : () => undefined) {
	let screen: ReturnType<typeof telaBridge> | undefined; // pink_tela: aberto no primeiro /agente, fechado ao sair do Pink
	// as perguntas que o próprio agente faz (Codex: item/tool/requestUserInput) aparecem na janela do Pink
	(globalThis as any).__pinkAskQuestions = (input: any) => askQuestions(screenCtx, input);
	let screenCtx: any; // a janela deste Pink, onde a tela pede confirmação
	let active: { agent: any; resume: any; controller?: AbortController; queue?: string[]; live?: any; handoff?: string[]; pendingSwitch?: () => Promise<void> } | undefined;
	let ticker: ReturnType<typeof setInterval> | undefined;
	let lastUi: any;
	(globalThis as any).__pinkAgentPanel = (entries: any[]) => active && agentPanel(entries, active.agent.name, active.agent.model, active.controller ? active.live : undefined, active.resume?.id, screenCtx?.cwd);

	// "⠴ Trabalhando · 2s · ↓ 0 tokens" acima da caixa, com o mesmo Loader do Pink: o dele só aparece quando o modelo do Pink
	// responde, e este ocupa o mesmo lugar
	let loader: any;
	const idle = () => {
		if (ticker) clearInterval(ticker);
		ticker = undefined;
		loader?.stop?.();
		loader = undefined;
		lastUi?.setWidget?.(WIDGET, undefined);
		(globalThis as any).__pinkAgentBusy = false; // a caixa volta às dicas de sempre (pink-ui)
	};
	// a fila em cinza fica em cima do "Trabalhando" e uma linha vazia o separa da caixa (owner 2026-11-25, como o Claude Code)
	// embaixo da fila, como mandar já (owner 2026-11-29, como o Claude Code)
	const around = (lines: string[], width: number, theme: any) => {
		const queue = queueLines(active?.queue ?? [], width);
		return [...[...queue, ...(queue.length ? [fit(QUEUE_HINT, width)] : [])].map((line) => theme.fg("dim", line)), ...lines, ""];
	};
	// a etapa atual leva o tempo e os tokens e é a única linha animada (owner 2026-11-29): o Loader segue vivo só para
	// redesenhar a tela, sem a linha "Trabalhando" embaixo
	const busy = (ui: any, output: () => number, doing: (width: number, theme: any, status: string) => string[]) => {
		idle();
		lastUi = ui;
		if (!ui?.setWidget) return;
		const started = Date.now();
		// sem token novo por muito tempo, o "Trabalhando" contava igual e não dava para saber se o agente tinha travado
		// (owner 2026-11-26: o OpenCode ficou 30 min esperando um stream que nunca veio)
		let seen = -1, since = started;
		const message = () => {
			const now = Date.now(), out = output();
			if (out !== seen) (seen = out), (since = now);
			return workingLabel({ ms: now - started, output: out }) + stallNote(now - since);
		};
		const status = () => {
			const now = Date.now(), out = output();
			if (out !== seen) (seen = out), (since = now);
			return runLabel({ ms: now - started, output: out }) + stallNote(now - since);
		};
		(globalThis as any).__pinkAgentBusy = true; // a caixa mostra as dicas de trabalho, WORK_HINTS (pink-ui)
		// a área dos widgets já deixa uma linha em branco antes: a linha vazia do topo do Loader sai
		if (tui?.Loader) {
			ui.setWidget(WIDGET, (screen: any, theme: any) => {
				screenRef = screen;
				loader?.stop?.(); // a fábrica pode ser chamada de novo: o Loader anterior para de girar
				loader = new tui.Loader(screen, (s: string) => theme.fg("accent", s), (s: string) => theme.fg("muted", s), message());
				const own = loader;
				return { render: (width: number) => around(doing(width, theme, status()).map((line) => theme.fg("muted", tui.truncateToWidth?.(line, width) ?? line)), width, theme), invalidate: () => own.invalidate?.() };
			}, { placement: "aboveEditor" });
			ticker = setInterval(() => loader?.setMessage?.(message()), 1000);
		} else {
			const draw = () => ui.setWidget(WIDGET, (screen: any, theme: any) => ((screenRef = screen), { render: (width: number) => around(doing(width, theme, status()).map((line) => tui?.truncateToWidth?.(line, width) ?? line), width, theme), invalidate() {} }), { placement: "aboveEditor" });
			draw();
			ticker = setInterval(draw, 83);
		}
		ticker.unref?.();
	};

	// subagentes do opencode acima da caixa, a cada 2 s, enquanto a mensagem roda ou algum subagente segue vivo (os de
	// segundo plano continuam depois da resposta, como no Claude Code)
	let childTimer: ReturnType<typeof setInterval> | undefined;
	// o que os filhos em segundo plano fizeram vira um pedido ao pai, com o agente parado (no meio de uma resposta, espera o
	// fim: o próximo tique entrega); conversa trocada recomeça a contagem. A cada 10 s, para não pesar o banco
	let bgSeen = new Map<string, string>();
	let bgFor: string | undefined;
	let bgPending: { finished: any[]; dead: any[] } = { finished: [], dead: [] };
	let bgLast = 0;
	const relayBackground = async (dbFile: string) => {
		const id = active?.resume?.id;
		if (!id || Date.now() - bgLast < 10000) return;
		bgLast = Date.now();
		const rows = await opencodeBackground(dbFile, id);
		if (active?.resume?.id !== id) return; // trocou de sessão enquanto lia
		if (bgFor !== id) {
			bgFor = id;
			bgSeen = new Map();
			bgPending = { finished: [], dead: [] };
		}
		const changes = backgroundChanges(rows, bgSeen);
		bgPending.finished.push(...changes.finished);
		bgPending.dead.push(...changes.dead);
		if (active?.controller || !screenCtx || (!bgPending.finished.length && !bgPending.dead.length)) return;
		// ainda há filho rodando e só chegaram prontos: espera o último, como o opencode (um pedido só para o lote)
		if (!bgPending.dead.length && [...bgSeen.values()].includes("running")) return;
		const text = backgroundText(bgPending.finished, bgPending.dead);
		bgPending = { finished: [], dead: [] };
		screenCtx.ui?.notify?.(t("Subagentes do agente mudaram de estado: pedindo para ele continuar.", "Los subagentes del agente cambiaron de estado: pidiéndole que continúe.", "The agent's subagents changed state: asking it to continue."), "info");
		void send(text, screenCtx, true);
	};
	const stopChildren = (ui?: any) => {
		if (childTimer) clearInterval(childTimer);
		childTimer = undefined;
		(globalThis as any).__pinkAgentChildren = undefined;
		(ui ?? lastUi)?.setWidget?.(CHILDREN, undefined);
	};
	const watchChildren = (ui: any, read = readChildren, dbFile = opencodeDb()) => {
		if (childTimer || !ui?.setWidget) return;
		let shown = false;
		let reading = false;
		const tick = async () => {
			if (reading) return; // a leitura anterior do banco ainda não voltou
			reading = true;
			try {
				await draw();
			} catch {
				/* leitor do banco fora: tenta no próximo tique */
			} finally {
				reading = false;
			}
		};
		const draw = async () => {
			// opencode: o banco dele mostra também os de segundo plano; os outros (e o opencode sem node:sqlite): o fluxo
			expirePending(); // sem nenhum sinal pelo prazo de inatividade, o pendente encerra como falha (não fica para sempre)
			const opencode = isOpencode(active?.agent);
			const fromDb = opencode && active?.resume?.id ? await read(dbFile, active.resume.id) : [];
			if (opencode && active?.resume?.id) await relayBackground(dbFile);
			// a resposta tardia compartilha os subagentes em segundo plano da mensagem: não listar duas vezes
			const late = lateLive && lateLive.subagents !== active?.live?.subagents ? lateLive : undefined;
			const items = fromDb.length ? fromDb : [...liveAgents(active?.live, Date.now()), ...liveAgents(late, Date.now())];
			(globalThis as any).__pinkAgentChildren = items; // a lateral mostra em SUBAGENTES, abaixo da SESSÃO
			// segue olhando enquanto o /agente estiver ligado: o agente lança subagente sozinho, depois da resposta
			if (!active) return stopChildren(ui);
			if (!items.length && !shown) return;
			shown = items.length > 0;
			const side = (globalThis as any).__pinkRightOn === true; // lateral ligada (pink-ui): os subagentes ficam só nela, como os do Pink
			ui.setWidget(CHILDREN, items.length && !side ? (_screen: any, theme: any) => ({
				render: (width: number) => items.map((item: any) => {
					const clock = item.clock ?? elapsedLabel(Date.now() - item.started);
					const mark = theme.fg(item.mark === "✗" ? "error" : item.mark === "✓" ? "success" : "accent", agentMark(item.mark));
					return fit(` ${mark} ${theme.fg("text", item.agent)} ${theme.fg("muted", item.task)}  ${theme.fg("dim", clock)}`, width);
				}),
				invalidate() {},
			}) : undefined, { placement: "belowEditor" }); // sem a lateral: embaixo da caixa, como no Claude Code (owner 2026-11-25)
			screenRef?.requestRender?.(); // a lateral relê a lista mesmo com a conversa parada
		};
		void tick();
		childTimer = setInterval(() => void tick(), 2000);
		// o anel do subagente gira entre uma leitura e outra: só redesenha, sem reler o banco
		const spin = setInterval(() => {
			if (!childTimer) return clearInterval(spin);
			if (((globalThis as any).__pinkAgentChildren ?? []).length) screenRef?.requestRender?.();
		}, 125);
		spin.unref?.();
		childTimer.unref?.();
	};

	// a fila é desenhada dentro do widget do "Trabalhando" (around): aqui só pede o redesenho
	let screenRef: any;
	let lateLive: any; // resposta do agente sem turno aberto (subagente em segundo plano): a lateral lista os subagentes dela
	let carried: any; // subagentes em segundo plano ainda rodando quando a mensagem acabou: passam para a resposta tardia
	// o widget ao vivo do turno: as etapas e os passos do agente
	const working = (result: any, cwd: string) => (width: number, theme: any, status: string) => [...stageLines(theme ?? { fg: (_name: string, text: string) => text }, trailOf(result), { width, status }), ...liveLines(result, width, cwd)];
	// o fim do widget, o mesmo do modelo logado: os ✓ acendem e "Pronto · tempo · tokens"; com erro, a última etapa leva ✗
	const done = (ui: any, result: any, started: number, failed: boolean) => {
		const trail = trailOf(result);
		if (failed) trail[trail.length - 1] = { ...trail.at(-1)!, failed: true } as any;
		showDone(ui, trail, runLabel({ ms: Date.now() - started, output: outputOf(result) }));
	};
	let lateShown: { ui: any; result: any; started: number } | undefined; // resposta sem pedido com o widget ao vivo aberto
	const closeLate = (failed: boolean) => {
		const open = lateShown;
		if (!open) return;
		lateShown = undefined;
		pink.events?.emit?.("pink:late_work", { working: false });
		idle();
		done(open.ui, open.result, open.started, failed);
	};
	// encerra o que ficou pendente (agente desligado, processo morreu): nenhum subagente fica rodando para sempre
	const endPending = () => {
		closeLate(true);
		for (const bag of [carried, lateLive?.subagents]) for (const id of Object.keys(bag ?? {})) subagentEnd({ subagents: bag }, id, true);
		carried = undefined;
		lateLive = undefined;
		disarmPending();
		screenRef?.requestRender?.();
	};
	// só os que AINDA rodam seguem para a próxima resposta: o encerrado sai e não volta (nem duplica). Mesmo objeto, para
	// a lateral e o fim que chegar verem a mesma linha
	const dropEnded = (bag: any) => {
		if (!bag) return undefined;
		for (const id of Object.keys(bag)) if (bag[id]?.end) delete bag[id];
		return Object.keys(bag).length ? bag : undefined;
	};
	// último sinal de um subagente em segundo plano sem turno aberto: passado o prazo de inatividade, o pendente encerra como falha
	let pendingSeen = 0;
	const expirePending = () => {
		if ((carried || lateLive) && Date.now() - pendingSeen > idleLimitMs()) endPending();
	};
	// sem a lateral aberta (sem o tique do widget) o pendente também expira: um timer leve, só enquanto houver pendente, sem segurar o Pink
	let pendingTimer: ReturnType<typeof setInterval> | undefined;
	const disarmPending = () => {
		if (pendingTimer) clearInterval(pendingTimer);
		pendingTimer = undefined;
	};
	const armPending = () => {
		if (pendingTimer || !(carried || lateLive)) return;
		pendingTimer = setInterval(() => {
			expirePending();
			if (!(carried || lateLive)) disarmPending();
		}, Math.max(20, Math.min(30_000, idleLimitMs()))); // o tique não é mais lento que o prazo de inatividade
		pendingTimer.unref?.();
	};
	const showQueue = (_ui: any) => screenRef?.requestRender?.();
	// ctrl+enter com o agente trabalhando envia na hora: o claude aberto recebe no meio da resposta; os outros são interrompidos
	// e a mensagem sai em seguida, na mesma conversa (junto do que já estava na fila). Enter só enfileira. Livre: false, e o Pink manda pelo Enter.
	(globalThis as any).__pinkAgentSendNow = (text: string) => {
		if (!active?.controller) return false;
		const value = String(text ?? "").trim();
		if (!value) return false; // texto vazio: a caixa não é esvaziada e o Pink manda pelo Enter
		if (steerClaude(active.resume, value)) {
			const name = active.agent.name;
			pink.sendMessage({ customType: "pink-agente-pedido", display: true, content: `› ${name}: ${value}`, details: { agent: name, text: value, session: active.resume?.id } });
		} else {
			(active.queue ??= []).push(value);
			active.controller.abort(); // a fila sai assim que a rodada fecha (fim de send)
		}
		screenRef?.requestRender?.();
		return true;
	};
	// Esc com o agente trabalhando: interrompe ele. Antes o Esc ia para a conversa, que não sabe do /agente: dois Esc abriam a árvore
	// da conversa, voltavam a sessão para antes do pedido e punham o prompt de volta na caixa (owner 2026-11-26)
	(globalThis as any).__pinkAgentInterrupt = () => {
		if (!active?.controller) return false;
		active.controller.abort();
		return true;
	};
	const stop = (ctx?: any) => {
		(ctx?.ui ?? lastUi)?.setWidget?.(QUEUE, undefined); // fila de versões antigas do widget (a de agora some junto com o agente)
		if (active) active.queue = []; // a fila é descartada junto
		active?.controller?.abort();
		closeKept(active?.resume); // fecha o processo do agente que ficou aberto entre as mensagens
		endPending(); // subagentes em segundo plano ainda na lateral: o agente foi desligado
		active = undefined;
		idle();
		stopChildren(ctx?.ui);
		(globalThis as any).__pinkExternalAgent = undefined; // o rótulo da caixa volta a "Build · modelo" (pink-ui)
		ctx?.ui?.setStatus?.(STATUS, undefined);
	};

	// mensagens desenhadas como as do Pink: "> oi", "+ Pensou · 0.4s", "→ Rodou: ...", "● resposta" e o rodapé
	// "opencode · big-pickle · 7s · ↓ 49 tokens" (mesmas funções do pink-ui)
	let tui: any;
	let coding: any;
	void load().then(([a, b]) => {
		tui = a;
		coding = b;
	}).catch(() => undefined);
	const textOf = (message: any) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part: any) => part.text ?? "").join(""));
	const bold = (theme: any, text: string) => (theme.bold ? theme.bold(text) : text);
	pink.registerMessageRenderer?.("pink-agente-pedido", (message: any, options: any, theme: any) => {
		if (!tui || !coding?.getMarkdownTheme) return undefined;
		const md = new tui.Markdown(String(message.details?.text ?? textOf(message)), options.outputPad, 1, coding.getMarkdownTheme(), { color: (s: string) => theme.fg("userMessageText", s), bgColor: (s: string) => theme.bg("userMessageBg", s) });
		return { render: (width: number) => userBarLines(md.render(Math.max(1, width - 1)), theme.fg("accent", BAR)), invalidate: () => md.invalidate?.() };
	});
	pink.registerMessageRenderer?.("pink-agente-trabalho", (message: any, options: any, theme: any) => {
		if (!tui || !coding?.getMarkdownTheme) return undefined;
		return new tui.Markdown(textOf(message), options.outputPad, 0, coding.getMarkdownTheme(), { color: (s: string) => theme.fg("text", s) });
	});
	pink.registerMessageRenderer?.("pink-agente", (message: any, options: any, theme: any) => {
		if (!tui || !coding?.getMarkdownTheme) return undefined;
		const details = message.details ?? {};
		const pad = options.outputPad ?? 1;
		const list = compact(Array.isArray(details.steps) ? details.steps : [{ kind: "text", text: textOf(message) }]);
		const { work, answer } = splitWork(list);
		const summary = workSummary(work);
		const grouped = work.length >= 2 && Boolean(summary);
		// aberto pelo clique (esta mensagem) ou por ctrl+t (todas: o Pink avisa em __pinkThinkingShown)
		const opened = { work: false, thoughts: new Set<number>() };
		const all = () => (globalThis as any).__pinkThinkingShown === true;
		const MouseRegion = tui.MouseRegion;
		let current: any;
		let drawnWithAll = all();
		const clickable = (child: any, toggle: () => void) =>
			MouseRegion
				? new MouseRegion(child, (event: any) => {
						if (event?.type !== "click" || event.button !== "left") return undefined;
						toggle();
						current = build();
						return { handled: true };
					})
				: child;
		const thought = (box: any, step: any, index: number) => {
			const open = all() || opened.thoughts.has(index);
			const head = open && step.text ? `− ${thinkingLabel(step.ms).slice(2)}` : thinkingLabel(step.ms);
			box.addChild(clickable(new tui.Text(theme.fg("thinkingText", head), pad, 0), () => (opened.thoughts.has(index) ? opened.thoughts.delete(index) : opened.thoughts.add(index))));
			if (open && step.text) box.addChild(new tui.Text(theme.italic ? theme.italic(theme.fg("thinkingText", step.text)) : theme.fg("thinkingText", step.text), pad + 2, 0));
		};
		const drawAgents = (box: any, step: any) => {
			const block = agentLines(step.list);
			box.addChild(new tui.Text(`${theme.fg("success", "●")} ${theme.fg("text", block.head)}`, pad, 0));
			for (const item of block.items) box.addChild(new tui.Text(`${theme.fg("muted", item.branch)} ${bold(theme, theme.fg("text", item.agent))}${item.task ? theme.fg("muted", ` (${item.task})`) : ""}`, pad + 2, 0));
		};
		const drawSteps = (box: any, steps: any[], offset: number) => {
			for (const [index, step] of steps.entries()) {
				// ferramentas seguidas ficam juntas (uma busca na tela são dezenas de chamadas: com linha em branco virava uma tela inteira)
				if (index && !(step.kind === "tool" && steps[index - 1]?.kind === "tool")) box.addChild(new tui.Spacer(1));
				if (step.kind === "thinking") thought(box, step, offset + index);
				else if (step.kind === "agents") drawAgents(box, step);
				else if (step.kind === "tool") box.addChild(new tui.Text([theme.fg("muted", `→ ${step.line}`), ...tailRows(theme, step.tail, { width: 120, error: step.failed, hint: "" })].join("\n"), pad, 0));
				else box.addChild(bulleted(new tui.Markdown(String(step.text).trim(), pad, 0, coding.getMarkdownTheme())));
			}
		};
		const build = () => {
			drawnWithAll = all();
			const box = new tui.Container();
			// o Pink já põe uma linha em branco antes de cada mensagem: entre o pedido e a resposta fica só ela, como no Claude Code
			if (grouped) {
				const open = opened.work || all();
				box.addChild(clickable(new tui.Text(theme.fg("muted", `${open ? "−" : "+"} ${summary}`), pad, 0), () => (opened.work = !opened.work)));
				if (open) box.addChild(new tui.Spacer(1)), drawSteps(box, work, 0);
				else for (const step of work) if (step.kind === "agents") box.addChild(new tui.Spacer(1)), drawAgents(box, step); // lançamento não fica escondido no resumo
				if (answer.length) box.addChild(new tui.Spacer(1));
				drawSteps(box, answer, work.length);
			} else drawSteps(box, list, 0);
			if (details.error) box.addChild(new tui.Spacer(1)), box.addChild(new tui.Text(theme.fg("error", `⚠ ${details.error}`), pad, 0));
			const footer = [bold(theme, theme.fg("accent", details.agent ?? t("agente", "agente", "agent")))];
			if (details.model) footer.push(theme.fg("text", shortModel(details.model)));
			if (details.ms !== undefined) footer.push(theme.fg("muted", runLabel({ ms: details.ms, output: details.output ?? 0 })));
			box.addChild(new tui.Spacer(1));
			box.addChild(new tui.Text(footer.join(theme.fg("dim", " · ")), pad, 0));
			return box;
		};
		current = build();
		return {
			render: (width: number) => {
				if (all() !== drawnWithAll) current = build(); // ctrl+t abriu ou fechou o pensamento de todas
				return current.render(width);
			},
			invalidate: () => current.invalidate?.(),
			handleMouse: (event: any) => current.handleMouse?.(event),
		};
	});

	// resposta que o agente manda depois do fim do turno (subagente ou comando em segundo plano que terminou)
	// o que o agente faz sozinho depois do fim do turno (subagente em segundo plano) aparece na lateral enquanto acontece,
	// sem esperar outra mensagem da pessoa (owner 2026-12-11: "não vejo a Tifa trabalhando")
	const lateTurn = (name: string, resume: any, ctx: any) => ({
		fresh: () => {
			const late = fresh();
			pendingSeen = Date.now(); // a resposta tardia ainda chegando não expira com o prazo de inatividade (A3)
			armPending();
			if (carried) late.subagents = dropEnded(carried); // mesmo objeto: o fim que chegar aqui fecha a linha que o turno lançou
			return (lateLive = late);
		},
		touch: () => {
			pendingSeen = Date.now();
			// primeiro sinal da resposta sem pedido: o mesmo widget do turno (com um turno da pessoa, o dele manda)
			if (!lateShown && lateLive && ctx.hasUI && active?.resume === resume && !active.controller) {
				const result = lateLive;
				clearDone(ctx.ui);
				busy(ctx.ui, () => outputOf(result), working(result, ctx.cwd));
				(globalThis as any).__pinkAgentBusy = false; // sem turno não há o que interromper nem enfileirar
				lateShown = { ui: ctx.ui, result, started: Date.now() };
				pink.events?.emit?.("pink:late_work", { working: true }); // só a bolinha da lateral (agent_start dispararia hook, /goal e aviso)
			}
			screenRef?.requestRender?.();
		},
		end: endPending,
		ask: () => (globalThis as any).__pinkExternalAsk,
		deliver: (result: any) => {
			closeLate(result.stopReason === "error");
			if (lateLive === result) (lateLive = undefined), (carried = dropEnded(result.subagents)); // o encerrado sai: a próxima resposta não o mostra de novo
			if (active?.resume !== resume) return; // agente desligado ou trocado: não cai em outra conversa
			pink.sendMessage({ customType: "pink-agente", display: true, content: render(result, ctx.cwd), details: { agent: name, session: resume.id, model: result.model, usage: result.usage, steps: steps(result, ctx.cwd), changes: fileChanges(result, ctx.cwd), output: outputOf(result) } });
		},
	});

	const send = async (text: string, ctx: any, auto = false) => {
		const current = active!;
		screenCtx = ctx;
		const controller = new AbortController();
		const name = current.agent.name;
		const before = contextFor(ctx?.sessionManager?.getBranch?.(), name); // antes de gravar o pedido: só o que veio antes dele
		pink.sendMessage({ customType: "pink-agente-pedido", display: true, content: `› ${name}: ${text}`, details: { agent: name, text, session: current.resume?.id } });
		// o mesmo começo e fim de turno do modelo do Pink (o círculo do mux, o ponto do /undo, o título, a coluna de sessões,
		// a notificação e o hook Stop reagem a eles); owner 2026-11-26: "/agente tem que funcionar como um modelo logado"
		// o estado que o terminal e a lateral mostram (trabalhando, erro, pronto) vem do motor do Pink; a rodada do agente externo
		// não passa por ele, e um erro antigo ficava "!" para sempre mesmo com o agente já funcionando (owner 2026-12-11)
		const program = (event: any) => {
			try {
				(globalThis as any).__pinkProgramStatus?.handleEvent?.(event);
			} catch {
				/* só o indicador deixa de mudar */
			}
		};
		// o fim da rodada vai ao motor uma vez só e sai mesmo com erro no meio: o try/finally abaixo garante (owner 2026-12-11)
		let result: any; // criado dentro do try: se algo lançar antes, o fim ainda sai com o que houver
		let resumeAfter = false; // o vigia cancelou uma resposta presa: pede para continuar depois do fim
		let settled = false;
		// o texto da última resposta (o /goal lê a linha META nele); outputOf é só a contagem de tokens
const answerOf = (result: any) => { try { return String(compact(steps(result, ctx?.cwd)).filter((step: any) => step.kind === "text").at(-1)?.text ?? ""); } catch { return ""; } }; // um erro aqui não pode tirar o agent_settled
const settle = () => {
			if (settled) return;
			settled = true;
			// o vigia cancelou e a rodada de retomada (send abaixo) é que fecha a meta: aqui não sai erro nem fim (o /goal não para)
			if (resumeAfter && active === current) {
				if (current.controller === controller) current.controller = undefined;
				return;
			}
			const cancelled = controller.signal.aborted && !resumeAfter; // Esc do usuário; o vigia cancela com resumeAfter e não conta como Esc (o /goal não pausa)
				const failed = result?.stopReason === "error" && !cancelled;
			program({ type: "message_end", message: { role: "assistant", stopReason: failed ? "error" : cancelled ? "aborted" : "stop", errorMessage: failed ? String(result.errorMessage ?? "erro") : undefined } });
			program({ type: "agent_settled", aborted: cancelled });
			if (current.controller === controller) current.controller = undefined; // a rodada acabou, mesmo com erro no meio: não fica "ocupada" (a fila travava)
			// o fim para o resto do Pink (/goal, hook Stop, notify, sessions-bus, pink-ui): um ouvinte com erro não tira o fim dos outros
			try {
				pink.events?.emit?.("pink:agent_settled", { ctx, aborted: cancelled, text: result && !failed ? answerOf(result) : undefined, error: failed ? String(result.errorMessage ?? t("erro", "error", "error")) : undefined });
			} catch {
				/* ouvinte com erro: a rodada já terminou */
			}
		};
		try {
			current.controller = controller; // dentro do try: se algo antes lançar, o settle do finally solta o agente (antes ele ficava "ocupado")
				pink.events?.emit?.("pink:agent_start", { ctx });
			program({ type: "agent_start" });
			result = fresh();
			current.live = result; // os subagentes desta mensagem (liveAgents)
			lateLive = undefined; // o que chegou sozinho antes entra nesta mensagem (pink-external-agents)
			lateShown = undefined; // o turno assume o widget
			if (carried) Object.assign((result.subagents ??= {}), dropEnded(carried) ?? {}); // os que ainda rodam, da mensagem anterior, seguem nesta
			carried = undefined;
			const started = Date.now();
			const lastTool = () => result.messages.at(-1)?.content?.find((part: any) => part.type === "toolCall")?.name;
			const status = () => {
				const last = lastTool();
				ctx.ui?.setStatus?.(STATUS, `${name} ${t("trabalhando", "trabajando", "working")}${last ? `: ${last}` : "…"}`);
			};
			status();
			// o rastro de etapas do modelo logado, em cima dos passos do agente; o fechamento do pedido anterior sai
			if (ctx.hasUI) clearDone(ctx.ui), busy(ctx.ui, () => outputOf(result), working(result, ctx.cwd));
			if (ctx.hasUI) watchChildren(ctx.ui);
			// "permitir tudo" (/permissoes): o que o agente pede é aceito sem perguntar
			// pergunta de permissão aberta: o agente fica calado esperando a pessoa, e o vigia não pode tomar isso por trava
			let asking = false;
			let seen = Date.now();
			(globalThis as any).__pinkExternalAsk = ctx.hasUI
				? async (title: string, body: string) => {
						if ((globalThis as any).__pinkPermissionMode === "all") return true;
						asking = true;
						try {
							return await ctx.ui.confirm(title, ctx.mode === "tui" ? framedAsk(title, body) : body);
						} finally {
							asking = false;
							seen = Date.now();
						}
					}
				: undefined;
			const touch = () => {
				seen = Date.now();
				status();
			};
			// opencode: avisa a compactação e, com a sessão ocupada, nada rodando e 3 min sem novidade, cancela a resposta presa
			// e pede uma vez para continuar (owner 2026-11-29); na retomada (auto) só avisa, a pessoa decide
			let compactions = 0;
			let warned = false;
			const watch = isOpencode(current.agent)
				? setInterval(async () => {
						const state = current.resume?.id && !controller.signal.aborted ? await opencodeTurn(opencodeDb(), current.resume.id, started).catch(() => undefined) : undefined;
						if (!state || controller.signal.aborted) return;
						if (state.compacting) ctx.ui?.setStatus?.(STATUS, `${name} ${t("compactando a conversa…", "compactando la conversación…", "compacting the conversation…")}`);
						if (state.compactions > compactions) {
							compactions = state.compactions;
							ctx.ui?.notify?.(t(`${name} compactou a conversa e segue trabalhando.`, `${name} compactó la conversación y sigue trabajando.`, `${name} compacted the conversation and keeps working.`), "info");
						}
						const stuck = !asking && !state.inFlight && !state.compacting && (state.quietMs ?? 0) > STALL_MS && Date.now() - seen > STALL_MS;
						if (!stuck) return;
						if (!auto) {
							resumeAfter = true;
							ctx.ui?.notify?.(t(`${name} parou há mais de 3 min sem nada rodando. Cancelei e vou pedir para ele continuar, conferindo o que já fez.`, `${name} se detuvo hace más de 3 min sin nada en marcha. Cancelé y le pediré que continúe, revisando lo que ya hizo.`, `${name} stopped over 3 min ago with nothing running. I cancelled it and will ask it to continue, checking what it already did.`), "warning");
							controller.abort();
						} else if (!warned) {
							warned = true;
							ctx.ui?.notify?.(t(`${name} parou de novo. Diga como seguir, ou Esc para cancelar.`, `${name} se detuvo de nuevo. Di cómo seguir, o Esc para cancelar.`, `${name} stopped again. Say how to go on, or Esc to cancel.`), "warning");
						}
					}, 15000)
				: undefined;
			watch?.unref?.();
			try {
				await run(current.agent, before ? `${before}\n${text}` : text, ctx.cwd, controller.signal, result, touch, undefined, undefined, current.resume);
			} catch (error: any) {
				result.stopReason = "error";
				result.errorMessage = resumeAfter ? t("parado sem resposta; retomando", "detenido sin respuesta; retomando", "stuck with no answer; resuming") : controller.signal.aborted ? t("cancelado", "cancelado", "cancelled") : String(error?.message ?? error);
			} finally {
				if (watch) clearInterval(watch);
			}
			if (result.stopReason !== "error" && !controller.signal.aborted) {
				const limit = limitNotice(compact(steps(result, ctx.cwd)).filter((step: any) => step.kind === "text").at(-1)?.text ?? "");
				if (limit) (result.stopReason = "error"), (result.errorMessage = limit);
			}
			// acabou a mensagem: subagente sem aviso de fim não pode ficar "rodando" para sempre
			// segundo plano ainda rodando (sem erro nem Esc) fica na lateral até o aviso de fim; o resto encerra
			const failed = result.stopReason === "error" || controller.signal.aborted;
			const pending = !failed && !current.resume?.dead && Object.values(result.subagents ?? {}).some((item: any) => item.background && !item.end);
			for (const id of Object.keys(result.subagents ?? {})) if (!(pending && result.subagents[id].background)) subagentEnd(result, id, result.stopReason === "error");
			carried = pending ? result.subagents : undefined;
			if (pending) pendingSeen = Date.now(), armPending(); // o prazo de inatividade conta a partir do fim desta mensagem
			if (current.controller === controller) current.controller = undefined;
			if (active === current || !active) idle();
			if (ctx.hasUI && (active === current || !active)) done(ctx.ui, result, started, result.stopReason === "error");
			Reflect.get(globalThis, "__pinkTela")?.hide?.(); // o agente terminou: apaga o contorno da tela
			if (active === current) {
				ctx.ui?.setStatus?.(STATUS, `${t("agente", "agente", "agent")}: ${label(current.agent)}`);
				// a caixa passa a mostrar o modelo que o agente usou de fato, em vez de "modelo padrão"
				if (result.model && result.model !== name) (globalThis as any).__pinkExternalAgent = { name, model: result.model, effort: current.agent.effort };
			}
			const error = result.stopReason === "error" ? String(result.errorMessage ?? t("erro", "error", "error")) : undefined;
			// o ponto de conexão e o aviso são os do Pink (pink-ui)
			if (!controller.signal.aborted) (globalThis as any).__pinkReportLink?.(ctx.ui, error !== undefined ? { error } : { status: 200 });
			pink.sendMessage({ customType: "pink-agente", display: true, content: render(result, ctx.cwd), details: { agent: name, session: current.resume?.id, model: result.model, usage: result.usage, error, steps: steps(result, ctx.cwd), changes: fileChanges(result, ctx.cwd), ms: Date.now() - started, output: outputOf(result) } });
		} finally {
			settle();
		}
		// o vigia cancelou uma resposta presa: a mesma conversa (pelo id) recebe um pedido para continuar, uma vez só
		if (resumeAfter && active === current) return void send(resumeText(text), ctx, true);
		// trocaram o modelo do Pink no meio: o que o agente fez já está na sessão; o novo modelo continua o pedido
		if (current.handoff) return void pink.sendUserMessage?.(handoffText(name, [text, ...current.handoff]));
		// troca de agente ou modelo pedida no meio (activate): agora que terminou, troca; a fila segue para o novo
		if (active === current && current.pendingSwitch) {
			const go = current.pendingSwitch;
			const queued = current.queue ?? [];
			current.pendingSwitch = undefined;
			current.queue = [];
			showQueue(ctx.ui);
			await go();
			if (!queued.length) return;
			if (active && active !== current) await send(queued.join("\n\n"), ctx);
			else if (!active) pink.sendUserMessage?.(queued.join("\n\n")); // voltou ao modelo do Pink: a fila vai para ele
			return;
		}
		// a fila sai agora, numa mensagem só (como o Claude Code junta o que você digitou enquanto ele trabalhava)
		if (active === current && current.queue?.length) {
			const next = current.queue.join("\n\n");
			current.queue = [];
			showQueue(ctx.ui); // sai de cima da caixa: agora vira a mensagem enviada
			await send(next, ctx);
		}
	};

	// "/agente " lista as opções, como os outros comandos: off e os agentes; "/agente codex " lista os modelos dele
	const modelCache = new Map<string, Promise<any[]>>();
	const INSTALL = () => t("Instale um deles (ex.: Claude Code, Codex ou OpenCode), faça o login e abra o Pink de novo.", "Instala uno (ej.: Claude Code, Codex u OpenCode), inicia sesión y vuelve a abrir Pink.", "Install one (e.g. Claude Code, Codex or OpenCode), log in and reopen Pink.");
	const completions = async (prefix: string) => {
		const text = String(prefix ?? "").replace(/^\s+/, "");
		const space = text.indexOf(" ");
		const agents = list();
		if (space < 0) {
			const items = [
				...(active ? [{ value: "off", label: "off", description: t(`volta ao Pink (desliga o ${active.agent.name})`, `vuelve a Pink (apaga ${active.agent.name})`, `back to Pink (turns ${active.agent.name} off)`) }] : []),
				...agents.map((agent) => ({ value: agent.name, label: agent.name, description: t(`conversar com o ${agent.name}, com o login dele`, `conversar con ${agent.name}, con su login`, `talk to ${agent.name}, with its own login`) })),
			];
			if (!agents.length && !text) items.push({ value: "", label: t("nenhum agente instalado", "ningún agente instalado", "no agent installed"), description: INSTALL() });
			const hits = items.filter((item) => item.value.startsWith(text.toLowerCase()));
			return hits.length ? hits : null;
		}
		const agent = agents.find((item) => item.name === text.slice(0, space).toLowerCase());
		if (!agent) return null;
		const wanted = text.slice(space + 1).replace(/^\s+/, ""); // o espaço do fim conta: "gpt-5 " pede os esforços
		if (!modelCache.has(agent.name)) modelCache.set(agent.name, models(agent, process.cwd()).catch(() => (modelCache.delete(agent.name), [])));
		const choices = await modelCache.get(agent.name)!;
		// "/agente codex gpt-5 " lista os esforços daquele modelo
		const gap = wanted.indexOf(" ");
		if (gap >= 0) {
			const id = wanted.slice(0, gap);
			const level = wanted.slice(gap + 1).trim();
			const choice = choices.find((item) => item.id === id);
			const levels = (choice?.efforts ?? []).filter((item: string) => item.startsWith(level)).map((item: string) => ({ value: `${agent.name} ${id} ${item}`, label: item, description: item === choice?.effort ? t("padrão", "predeterminado", "default") : undefined }));
			return levels.length ? levels : null;
		}
		const hits = choices.filter((choice) => choice.id.startsWith(wanted) || String(choice.label).toLowerCase().startsWith(wanted.toLowerCase())).map((choice) => ({ value: `${agent.name} ${choice.id}`, label: choice.id, description: `${choice.label !== choice.id ? choice.label : ""}${choice.current ? ` (${t("padrão", "predeterminado", "default")})` : ""}`.trim() || undefined }));
		return hits.length ? hits : null;
	};

	// a lista do agente custa segundos (opencode: ~4 s, 248 modelos, medido em 2026-12-03): guardada por processo; velha de
	// 10 min é servida na hora e relida por trás
	const modelAge = new Map<string, number>();
	const modelsOf = (agent: any, cwd: string): Promise<any[]> => {
		const fetch = () => {
			modelAge.set(agent.name, Date.now());
			const got = models(agent, cwd);
			got.catch(() => modelCache.delete(agent.name));
			return got;
		};
		const kept = modelCache.get(agent.name);
		if (!kept) {
			modelCache.set(agent.name, fetch());
			return modelCache.get(agent.name)!;
		}
		if (Date.now() - (modelAge.get(agent.name) ?? 0) > 600_000) void fetch().then((fresh) => modelCache.set(agent.name, Promise.resolve(fresh)), () => undefined);
		return kept;
	};

	// menu com os modelos que o agente informa; o primeiro item mantém o padrão dele. Pelo /model, um item antes volta aos
	// modelos logados ("back"); `search` (o "/model gpt" digitado) filtra a lista
	const chooseModel = async (agent: any, ctx: any, back?: string, search = ""): Promise<{ model: string; effort: string } | "back" | undefined> => {
		const name = agent.name;
		const searching = t(`${name}: buscando modelos…`, `${name}: buscando modelos…`, `${name}: fetching models…`);
		ctx.ui?.setStatus?.(STATUS, searching);
		// o rodapé sozinho passava despercebido e parecia travado (owner 2026-12-03): demorou 300 ms, avisa na conversa
		const slow = setTimeout(() => ctx.ui?.notify?.(searching, "info"), 300);
		let choices: Awaited<ReturnType<typeof listModels>> = [];
		try {
			choices = await modelsOf(agent, ctx.cwd);
		} catch (error: any) {
			ctx.ui?.notify?.(t(`Não deu para listar os modelos do ${name} (${error?.message ?? error}); fica o padrão dele.`, `No se pudieron listar los modelos de ${name} (${error?.message ?? error}); queda su predeterminado.`, `Could not list ${name}'s models (${error?.message ?? error}); keeping its default.`), "warning");
		}
		clearTimeout(slow);
		ctx.ui?.setStatus?.(STATUS, active ? `${t("agente", "agente", "agent")}: ${label(active.agent)}` : undefined);
		if (!choices.length && !back) return { model: "", effort: "" };
		const wanted = search.trim().toLowerCase();
		const listed = choices.filter((choice) => !wanted || `${choice.id} ${choice.label}`.toLowerCase().includes(wanted));
		const current = choices.find((choice) => choice.current);
		const keep = t(`Padrão do ${name}${current ? ` (${current.label})` : ""}`, `Predeterminado de ${name}${current ? ` (${current.label})` : ""}`, `${name} default${current ? ` (${current.label})` : ""}`);
		const shown = (listed.length ? listed : choices).map((choice) => (choice.label === choice.id ? choice.id : `${choice.label} — ${choice.id}`));
		const pool = listed.length ? listed : choices;
		const picked = await pick(ctx, t(`Modelo do ${name}`, `Modelo de ${name}`, `${name} model`), [...(back ? [back] : []), keep, ...shown], load);
		if (picked === undefined) return undefined;
		if (picked === back) return "back";
		let model = "", effort = "";
		if (picked !== keep) model = pool[shown.indexOf(picked)]?.id ?? "";
		// esforço (claude e codex informam os níveis de cada modelo); o primeiro item mantém o padrão dele
		const chosen = choices.find((choice) => choice.id === model) ?? current;
		if (chosen?.efforts?.length) {
			const standard = t(`Padrão do ${name}${chosen.effort ? ` (${chosen.effort})` : ""}`, `Predeterminado de ${name}${chosen.effort ? ` (${chosen.effort})` : ""}`, `${name} default${chosen.effort ? ` (${chosen.effort})` : ""}`);
			const level = await pick(ctx, t(`Esforço do ${name}`, `Esfuerzo de ${name}`, `${name} effort`), [standard, ...chosen.efforts], load);
			if (level === undefined) return undefined;
			if (level !== standard) effort = level;
		}
		return { model, effort };
	};

	// liga o agente (o /agente, o /model com agente e a volta ao último usado ao abrir o Pink)
	// from: sessão de outro agente escolhida no /resume (pink-sessoes-externas); fork: ela está aberta em outro lugar agora
	const remember = (value: LastAgent | null) => pink.appendEntry?.(CHOICE, value ?? {});
	const activate = async (agent: any, model: string, effort: string, ctx: any, restored = false, from?: { id: string; fork?: boolean }): Promise<void> => {
		// troca no meio de uma execução (owner 2026-12-11): não cancela. Mesmo agente com o claude aberto troca o modelo ao vivo;
		// o resto (outro agente, codex, opencode) troca quando a resposta atual terminar
		if (active && !from && !restored) {
			const current = active;
			if (current.agent.name === agent.name) {
				const next = { ...current.agent, model: model || undefined, effort: effort || undefined };
				if (setKeptModel(current.resume, next)) {
					current.agent = next;
					if (!next.persona) {
						writeLast({ agent: agent.name, ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
						remember({ agent: agent.name, ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
					}
					(globalThis as any).__pinkExternalAgent = { name: next.name, model: next.model, effort: next.effort };
					ctx.ui?.setStatus?.(STATUS, `${t("agente", "agente", "agent")}: ${label(next)}`);
					return void ctx.ui?.notify?.(t(`Modelo trocado para ${label(next)}. ${current.controller ? "A execução continua, já com ele." : ""}`, `Modelo cambiado a ${label(next)}. ${current.controller ? "La ejecución sigue, ya con él." : ""}`, `Model switched to ${label(next)}. ${current.controller ? "The run goes on with it." : ""}`).trim(), "info");
				}
			}
			if (current.controller) {
				current.pendingSwitch = () => activate(agent, model, effort, ctx, restored, from);
				return void ctx.ui?.notify?.(t(`A execução atual continua; troco para ${label({ ...agent, model })} quando ela terminar.`, `La ejecución actual sigue; cambio a ${label({ ...agent, model })} cuando termine.`, `The current run goes on; switching to ${label({ ...agent, model })} when it ends.`), "info");
			}
		}
		// o modelo do Pink estava respondendo: para agora e o agente continua o pedido (só um trabalha; owner 2026-11-26)
		const busyAsk = ctx.isIdle?.() === false ? [...(ctx.sessionManager?.getBranch?.() ?? [])].reverse().find((entry: any) => entry?.type === "message" && entry.message?.role === "user") : undefined;
		if (busyAsk) {
			ctx.abort?.();
			await ctx.waitForIdle?.();
		}
		stop(ctx);
		// mesma sessão do Pink + mesmo agente: continua a conversa dele (owner 2026-11-24); sessão nova do Pink começa do zero
		const saved = from?.id ?? lastAgentSession(ctx.sessionManager?.getBranch?.(), agent.name);
		const pinkSide = extras((screen ??= bridge(() => screenCtx)));
		// agente criado no Pink (persona): as instruções dele vão junto com as do Pink na primeira mensagem da sessão
		const side = agent.persona ? { ...pinkSide, instructions: `${pinkSide.instructions}\n\n# ${agent.persona.name}\n${agent.persona.body}` } : pinkSide;
		active = { agent: { ...agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}), extras: side }, resume: { keep: true, ...(saved ? { id: saved } : {}), ...(from?.fork ? { fork: true } : {}) } }; // keep: o processo do agente ACP fica aberto entre as mensagens; id: retoma a conversa
		active.resume.late = lateTurn(active.agent.name, active.resume, ctx);
		warm(active.agent, ctx.cwd, active.resume); // já liga o agente: a primeira mensagem não espera a partida a frio
		if (!agent.persona) { // a persona volta pela sessão dela, não vira o "último usado"
			writeLast({ agent: agent.name, ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
			remember({ agent: agent.name, ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
		}
		(globalThis as any).__pinkExternalAgent = { name: active.agent.name, model: active.agent.model, effort: active.agent.effort }; // rótulo da caixa (pink-ui)
		(globalThis as any).__pinkLink = undefined; // o "sem cota" era do agente anterior (owner 2026-11-29: ficava depois de trocar)
		ctx.ui?.setStatus?.(STATUS, `${t("agente", "agente", "agent")}: ${label(active.agent)}`);
		const again = saved ? t(" Continuando a conversa anterior dele.", " Continuando su conversación anterior.", " Continuing its previous conversation.") : "";
		const lead = restored ? t("Voltou ao último usado: ", "Volviste al último usado: ", "Back to the last one used: ") : "";
		ctx.ui?.notify?.(lead + t(`Agora suas mensagens vão para o ${label(active.agent)}, com o login e a cota dele.${again} /agente off volta ao Pink.`, `Ahora tus mensajes van a ${label(active.agent)}, con su login y su cuota.${again} /agente off vuelve a Pink.`, `Your messages now go to ${label(active.agent)}, with its own login and quota.${again} /agente off returns to Pink.`), "info");
		if (busyAsk) void send(handoffText(t("modelo do Pink", "modelo de Pink", "Pink model"), [textOfContent(busyAsk.message.content)]), ctx);
	};

	// agente criado no Pink com modelo opencode/… (owner 2026-11-29: "os agentes tem que usar os modelos que foram
	// configurados"; o Pink não tem o Zen): a sessão dele conversa pelo opencode, com o modelo, a reserva e as instruções dele.
	// pink-equipe chama ao abrir ou reabrir a sessão do agente; false = opencode não instalado, o Pink segue com o dele
	(globalThis as any).__pinkAgentPersona = async (ctx: any, persona: { name: string; model: string; fallback?: string[]; body: string }) => {
		// opencode/x, claude/x ou codex/x: o programa instalado com o login dele (owner 2026-12-11); a reserva fica no mesmo programa
		const via = viaAgent(persona.model);
		const program = via && list().find((item: any) => item.name === via.bin);
		if (!program) return false;
		const fallback = (persona.fallback ?? []).map((ref) => (via.bin === "opencode" ? (ref.includes("/") ? { bin: "opencode", model: ref } : undefined) : viaAgent(ref))).filter((item) => item?.bin === via.bin).map((item) => item!.model);
		await activate({ ...program, persona, fallback }, via.model, "", ctx);
		return true;
	};

	// /model e ctrl+l com o agente ligado: os modelos DO AGENTE (owner 2026-11-28); o primeiro item abre os modelos logados.
	// O motor chama isto antes do menu dele (rebrand.json, model-menu-agent-module); false = o motor segue com o dele
	(globalThis as any).__pinkRememberModel = true;
	let menuCtx: any;
	(globalThis as any).__pinkAgentModelMenu = (search: string | undefined, pinkMenu: () => void) => {
		const current = active;
		const ctx = menuCtx;
		const agent = current && list().find((item) => item.name === current.agent.name);
		if (!agent || !ctx?.hasUI) return false;
		void (async () => {
			const back = t(`Modelos do Pink (desliga o ${agent.name})`, `Modelos de Pink (apaga ${agent.name})`, `Pink models (turns ${agent.name} off)`);
			const got = await chooseModel(agent, ctx, back, search ?? "");
			if (got === "back") return pinkMenu(); // escolher um ali dispara o model_select, que desliga o agente
			if (got && active === current) await activate(agent, got.model, got.effort, ctx);
		})().catch((error: any) => ctx.ui?.notify?.(t(`Não deu para trocar o modelo: ${error?.message ?? error}`, `No se pudo cambiar el modelo: ${error?.message ?? error}`, `Could not change the model: ${error?.message ?? error}`), "warning"));
		return true;
	};

	pink.registerCommand("agente", {
		description: t("Conversa direto com um agente instalado (claude, codex, opencode...) com o login dele; /agente off volta ao Pink", "Conversa directo con un agente instalado (claude, codex, opencode...) con su login; /agente off vuelve a Pink", "Talk straight to an installed agent (claude, codex, opencode...) with its own login; /agente off returns to Pink"),
		getArgumentCompletions: completions,
		handler: async (args: string, ctx: any) => {
			const [first = "", ...rest] = String(args ?? "").trim().split(/\s+/);
			const wanted = first.toLowerCase();
			let [model = "", effort = ""] = rest; // /agente codex gpt-5 high: agente, modelo e esforço
			const agents = list();
			menuCtx = ctx;
			if (wanted === "off" || wanted === "parar" || wanted === "stop") {
				const was = active?.agent.name;
				stop(ctx);
				writeLast(undefined); // reabrir o Pink volta ao modelo logado
				remember(null);
				ctx.ui?.notify?.(was ? t(`Voltou ao Pink (${was} desligado).`, `Volviste a Pink (${was} apagado).`, `Back to Pink (${was} off).`) : t("Nenhum agente ligado.", "Ningún agente encendido.", "No agent on."), "info");
				return;
			}
			let name = wanted;
			if (!name) {
				if (!agents.length) return ctx.ui?.notify?.(`${t("Nenhum agente instalado encontrado (claude, codex, opencode, cline, copilot, qwen, goose, gemini).", "No se encontró ningún agente instalado (claude, codex, opencode, cline, copilot, qwen, goose, gemini).", "No installed agent found (claude, codex, opencode, cline, copilot, qwen, goose, gemini).")} ${INSTALL()}`, "warning");
				// com um agente ligado, o primeiro item volta ao modelo/provedor do Pink (o mesmo que /agente off)
				const back = active ? t(`Voltar ao Pink (desliga o ${active.agent.name})`, `Volver a Pink (apaga ${active.agent.name})`, `Back to Pink (turns ${active.agent.name} off)`) : undefined;
				name = ctx.hasUI ? ((await pick(ctx, t("Conversar com qual agente?", "¿Con qué agente conversar?", "Talk to which agent?"), [...(back ? [back] : []), ...agents.map((agent) => agent.name)], load)) ?? "") : "";
				if (!name) return;
				if (name === back) {
					const was = active?.agent.name;
					stop(ctx);
					writeLast(undefined);
					remember(null);
					return ctx.ui?.notify?.(t(`Voltou ao Pink (${was} desligado).`, `Volviste a Pink (${was} apagado).`, `Back to Pink (${was} off).`), "info");
				}
			}
			const agent = agents.find((item) => item.name === name);
			if (!agent) return ctx.ui?.notify?.(t(`${name} não está instalado. Disponíveis: ${agents.map((a) => a.name).join(", ") || "nenhum"}. /agente off volta ao Pink.`, `${name} no está instalado. Disponibles: ${agents.map((a) => a.name).join(", ") || "ninguno"}. /agente off vuelve a Pink.`, `${name} is not installed. Available: ${agents.map((a) => a.name).join(", ") || "none"}. /agente off returns to Pink.`) + (agents.length ? "" : ` ${INSTALL()}`), "warning");
			if (rest.length > 2 || (model && !/^[\w./:@-]+$/.test(model))) return ctx.ui?.notify?.(t(`Nome de modelo inválido: ${rest.join(" ")}. Use /agente ${name} <modelo> <esforço>; digite "/agente ${name} " para ver os modelos.`, `Nombre de modelo no válido: ${rest.join(" ")}. Usa /agente ${name} <modelo> <esfuerzo>; escribe "/agente ${name} " para ver los modelos.`, `Invalid model name: ${rest.join(" ")}. Use /agente ${name} <model> <effort>; type "/agente ${name} " to see the models.`), "warning");
			if (effort && !/^[a-z]+$/.test(effort)) return ctx.ui?.notify?.(t(`Esforço inválido: ${effort}. É uma palavra como low, medium ou high; digite "/agente ${name} ${model} " para ver os do modelo.`, `Esfuerzo no válido: ${effort}. Es una palabra como low, medium o high; escribe "/agente ${name} ${model} " para ver los del modelo.`, `Invalid effort: ${effort}. It is a word like low, medium or high; type "/agente ${name} ${model} " to see the model's.`), "warning");
			if (!model && ctx.hasUI) {
				const got = await chooseModel(agent, ctx);
				if (!got || got === "back") return;
				({ model, effort } = got);
			}
			await activate(agent, model, effort, ctx);
		},
	});

	// /esforco: troca o esforço do agente ligado sem abrir outra conversa. claude e codex sobem um processo por mensagem,
	// então o novo nível já vale na próxima; os demais agentes não informam níveis
	const effortsOf = async (agent: any, cwd: string): Promise<string[]> => {
		const choices: any[] = await models(agent, cwd).catch(() => []);
		const chosen = choices.find((choice) => choice.id === agent.model) ?? (agent.model ? undefined : choices.find((choice) => choice.current));
		return chosen?.efforts ?? [];
	};
	pink.registerCommand("esforco", {
		description: t("Troca o esforço do agente ligado pelo /agente (low, medium, high...), na mesma conversa", "Cambia el esfuerzo del agente encendido con /agente (low, medium, high...), en la misma conversación", "Change the effort of the agent turned on with /agente (low, medium, high...), same conversation"),
		getArgumentCompletions: async (prefix: string) => {
			if (!active) return null;
			const typed = String(prefix ?? "").trim().toLowerCase();
			const hits = (await effortsOf(active.agent, process.cwd())).filter((level) => level.startsWith(typed)).map((level) => ({ value: level, label: level }));
			return hits.length ? hits : null;
		},
		handler: async (args: string, ctx: any) => {
			if (!active) return ctx.ui?.notify?.(t("Nenhum agente ligado. Ligue um com /agente; o esforço do modelo do Pink troca com ctrl+t ou /thinking.", "Ningún agente encendido. Enciende uno con /agente; el esfuerzo del modelo de Pink cambia con ctrl+t o /thinking.", "No agent on. Turn one on with /agente; the Pink model's effort changes with ctrl+t or /thinking."), "warning");
			const current = active;
			const name = current.agent.name;
			const levels = await effortsOf(current.agent, ctx.cwd);
			if (!levels.length) return ctx.ui?.notify?.(t(`Esforço indisponível: ${label(current.agent)} não informa níveis. Troque o modelo com /agente ${name}.`, `Esfuerzo no disponible: ${label(current.agent)} no informa niveles. Cambia el modelo con /agente ${name}.`, `Effort unavailable: ${label(current.agent)} reports no levels. Change the model with /agente ${name}.`), "warning");
			let level = String(args ?? "").trim().toLowerCase();
			if (!level) {
				level = (await pick(ctx, t(`Esforço do ${name}`, `Esfuerzo de ${name}`, `${name} effort`), levels, load)) ?? ""; // sem tela o select não responde e nada muda
				if (!level) return;
			}
			if (!levels.includes(level)) return unknown(ctx, "/esforco", level, levels.map((value) => ({ value })));
			if (active !== current) return; // trocaram ou desligaram o agente com o menu aberto
			current.agent = { ...current.agent, effort: level };
			if (!current.agent.persona) remember({ agent: name, ...(current.agent.model ? { model: current.agent.model } : {}), effort: level });
			(globalThis as any).__pinkExternalAgent = { name, model: current.agent.model, effort: level };
			ctx.ui?.setStatus?.(STATUS, `${t("agente", "agente", "agent")}: ${label(current.agent)}`);
			ctx.ui?.notify?.(t(`Esforço do ${name}: ${level}. Vale a partir da próxima mensagem, na mesma conversa.`, `Esfuerzo de ${name}: ${level}. Vale desde el próximo mensaje, en la misma conversación.`, `${name} effort: ${level}. Applies from the next message, same conversation.`), "info");
		},
	});

	pink.on("input", async (event: any, ctx: any) => {
		menuCtx = ctx;
		if (!active || event.source === "extension" || String(event.text ?? "").trimStart().startsWith("/")) return { action: "continue" };
		if (active.controller) {
			// fila (owner 2026-11-24): o que chega enquanto o agente responde vai junto, numa mensagem só, quando ele terminar
			active.queue = [...(active.queue ?? []), String(event.text)];
			showQueue(ctx.ui);
			return { action: "handled" };
		}
		const done = send(String(event.text), ctx);
		if (!ctx.hasUI) await done; // pink -p: a resposta tem de sair antes de o processo acabar
		return { action: "handled" };
	});

	// escolher um modelo do Pink com o agente ligado volta ao Pink na hora: só um trabalha (owner 2026-11-25, os dois rodavam juntos)
	pink.on("model_select", (event: any, ctx: any) => {
		if (event?.source === "restore") return; // o motor de hoje não emite; se passar a emitir, restaurar não é escolha da pessoa
		writeLast(undefined); // um modelo logado foi o último usado: o motor já o grava como padrão (rebrand.json, remember-model-*)
		(globalThis as any).__pinkLink = undefined; // estado da conexão era do modelo anterior
		backToPink(ctx);
	});
	// volta ao modelo do Pink; com o agente trabalhando, ele termina primeiro (owner 2026-12-11: trocar não cancela) e a fila
	// vai para o modelo do Pink
	const backToPink = (ctx: any) => {
		if (!active) return void remember(null);
		const current = active;
		const was = current.agent.name;
		const done = () => (remember(null), ctx?.ui?.notify?.(t(`Voltou ao Pink (${was} desligado).`, `Volviste a Pink (${was} apagado).`, `Back to Pink (${was} off).`), "info"));
		if (current.controller) {
			current.pendingSwitch = async () => (stop(ctx), done());
			return void ctx?.ui?.notify?.(t(`${was} termina o que está fazendo e depois o Pink assume.`, `${was} termina lo que está haciendo y luego Pink sigue.`, `${was} finishes the current run, then Pink takes over.`), "info");
		}
		stop(ctx);
		done();
	};

	// o seletor /model avisa a escolha da pessoa mesmo quando é o modelo que já estava (aí o motor não emite model_select e o
	// agente externo continuava ligado: o rótulo dizia "opencode · deepseek" com "Model: thoth" no topo)
	(globalThis as any).__pinkModelPicked = () => backToPink(menuCtx);
	// /goal com o agente ligado (owner 2026-12-11): a rodada vai para o agente, não para o modelo do Pink (que podia estar fora do ar)
	(globalThis as any).__pinkAgentGoal = {
		active: () => !!active,
		busy: () => !!active?.controller,
		send: (text: string) => (active && !active.controller ? (void send(text, menuCtx ?? screenCtx), true) : false),
		abort: () => active?.controller?.abort(),
	};

	// abrir o Pink com o agente do último uso: só ao abrir o Pink na tela (não no pink -p, no RPC, num /new ou /resume, nem
	// com --model na linha de comando, que é uma escolha explícita)
	// /resume com as sessões dos outros agentes da pasta (owner 2026-12-04, card 1dfwh7kj6m5). O motor chama estes ganchos
	// (rebrand.json, sessoes-externas-*): listar, abrir (sessão nova do Pink já no agente) e excluir (lixeira do Pink)
	// o /new recria esta extensão: a lista e a escolha ficam no globalThis; a escolha vale 30 s (um /new cancelado não a
	// deixa armada para o próximo /new da pessoa)
	const hooks = globalThis as any;
	const PENDING_MS = 30_000;
	hooks.__pinkExternalSessions = async (cwd: string) => {
		const found: External[] = await listExternal(cwd, { agents: list().map((item: any) => item.name), db: remoteDb, opencodeFile: opencodeDb() });
		hooks.__pinkExternalKnown = found;
		return found.map((item) => sessionInfo(item, cwd));
	};
	hooks.__pinkIsExternal = (value: string) => Boolean(parseExternal(value));
	hooks.__pinkDeleteExternal = (value: string) => (parseExternal(value) ? deleteExternal(value, hooks.__pinkExternalKnown ?? []) : undefined);
	hooks.__pinkOpenExternal = (value: string) => {
		const ref = parseExternal(value);
		if (!ref) return false;
		const item = ((hooks.__pinkExternalKnown ?? []) as External[]).find((entry) => entry.agent === ref.agent && entry.id === ref.id);
		// o Claude grava no mesmo arquivo: aberto agora em outro lugar, a pessoa escolhe entre a mesma conversa e uma cópia
		// (--fork-session); a pergunta é feita no session_start (owner 2026-12-04: "a sessão tem que ser a mesma")
		hooks.__pinkExternalPending = { ...ref, fork: false, busy: ref.agent === "claude" && Boolean(item && inUse({ modified: freshModified(item) })), at: Date.now() };
		return true;
	};

	// o que a pessoa disse direto no agente (CLI, Desktop, outro Pink) desde o último pedido que esta sessão gravou volta à tela
	let syncing = false; // uma leitura por vez: duas juntas copiariam as mesmas conversas duas vezes
	const syncFromAgent = async (ctx: any) => {
		if (syncing) return;
		syncing = true;
		try {
			const id = active?.resume?.id;
			if (!active || !id) return;
			const name = active.agent.name;
			const branchSize = () => (ctx.sessionManager?.getBranch?.() ?? []).length;
			const mark = branchSize(); // a pessoa mandou mensagem enquanto lia: o resultado ficaria fora de ordem, então não entra
			const found: External[] = await listExternal(ctx.cwd, { agents: [name], db: remoteDb, opencodeFile: opencodeDb() });
			const item = found.find((entry) => entry.agent === name && entry.id === id);
			if (!item) return;
			const recorded = (ctx.sessionManager?.getBranch?.() ?? []).filter((e: any) => e?.type === "custom_message" && e.customType === "pink-agente-pedido" && e.details?.agent === name && (e.details?.session ?? id) === id).map((e: any) => String(e.details?.text ?? "")); // só os pedidos desta sessão; sem id gravado (1ª mensagem) conta para a atual
			const history = await historyOfAny(item, 200, { file: opencodeDb(), open: remoteDb as any });
			// o último pedido gravado tem que aparecer no histórico do agente; senão não há como alinhar e nada é copiado (avisa)
			if (recorded.length && !lastAskFound(history, recorded)) return void (branchSize() === mark && ctx.ui?.notify?.(t("Não consegui alinhar as conversas feitas direto no agente com as desta tela; nada foi copiado.", "No pude alinear las conversaciones hechas directo en el agente con las de esta pantalla; no se copió nada.", "Could not line up the exchanges made directly in the agent with this screen; nothing was copied."), "warning"));
			const turns = missingTurns(history, recorded);
			if (turns.length && branchSize() !== mark) return void ctx.ui?.notify?.(t("Você mandou mensagem enquanto eu lia o agente; as conversas feitas direto nele não voltaram para a tela (use /agente de novo).", "Enviaste un mensaje mientras leía el agente; las conversaciones hechas directo en él no volvieron a la pantalla (usa /agente de nuevo).", "You sent a message while I was reading the agent; the exchanges made directly in it were not brought back (use /agente again)."), "warning"); // não some em silêncio
				if (!turns.length) return;
			ctx.ui?.notify?.(t(`${turns.length} conversa(s) feita(s) direto no ${LABELS[name] ?? name} voltaram para a tela.`, `${turns.length} conversación(es) hecha(s) directo en ${LABELS[name] ?? name} volvieron a la pantalla.`, `${turns.length} exchange(s) made directly in ${LABELS[name] ?? name} are back on screen.`), "info");
			for (const turn of turns) {
				pink.sendMessage({ customType: "pink-agente-pedido", display: true, content: `› ${name}: ${turn.ask}`, details: { agent: name, text: turn.ask, historico: true } });
				if (turn.answer) pink.sendMessage({ customType: "pink-agente", display: true, content: turn.answer, details: { agent: name, session: id, steps: [{ kind: "text", text: turn.answer }], historico: true } });
			}
		} catch {
			// avisa uma vez (esta leitura); a conversa segue com o agente, que tem tudo
			ctx.ui?.notify?.(t("Não consegui ler o que foi dito direto no agente; a conversa segue com ele.", "No pude leer lo que se dijo directo en el agente; la conversación sigue con él.", "Could not read what was said directly in the agent; the conversation goes on with it."), "warning");
		} finally {
			syncing = false;
		}
	};

	pink.on("session_start", async (event: any, ctx: any) => {
		menuCtx = ctx;
		const chosen = hooks.__pinkExternalPending;
		if (chosen && event?.reason === "new") hooks.__pinkExternalPending = undefined;
		if (chosen && event?.reason === "new" && Date.now() - chosen.at < PENDING_MS) {
			const agent = list().find((item: any) => item.name === chosen.agent);
			if (!agent) ctx.ui?.notify?.(t(`${chosen.agent} não está instalado: não dá para retomar essa sessão.`, `${chosen.agent} no está instalado: no se puede retomar esa sesión.`, `${chosen.agent} is not installed: that session cannot be resumed.`), "warning");
			else {
				if (chosen.busy && typeof ctx.ui?.select === "function") {
						const same = t("Continuar a mesma conversa (não deixe aberta nos dois lugares)", "Continuar la misma conversación (no la dejes abierta en los dos lugares)", "Continue the same conversation (do not keep it open in both places)");
						const copy = t("Abrir uma cópia (a original não muda)", "Abrir una copia (la original no cambia)", "Open a copy (the original stays as is)");
						const picked = await ctx.ui.select(t("Esta sessão está aberta em outro lugar", "Esta sesión está abierta en otro lugar", "This session is open somewhere else"), [same, copy]);
						chosen.fork = picked !== same; // Esc ou fechar = cópia, o caminho que não mistura mensagens
					}
					const last = readLast(); // o modelo e o esforço lembrados desse agente continuam valendo
				const item = ((hooks.__pinkExternalKnown ?? []) as External[]).find((entry) => entry.agent === chosen.agent && entry.id === chosen.id);
				const turns = item ? await historyOfAny(item, 15, { file: opencodeDb(), open: remoteDb as any }) : [];
				// as últimas conversas na tela, no formato do /agente (owner 2026-12-04: "não carregou nada"); a resposta guarda o
				// id da sessão: reabrir esta sessão do Pink depois continua a mesma conversa do agente
				const who = LABELS[chosen.agent] ?? chosen.agent;
				hooks.__pinkLeaveHome?.(); // não é sessão vazia: sem a caixa no meio da tela (owner 2026-12-04)
				ctx.ui?.notify?.(turns.length ? t(`Sessão do ${who}: as últimas ${turns.length} conversas abaixo; a conversa inteira continua com o ${who}.`, `Sesión de ${who}: las últimas ${turns.length} conversaciones abajo; la conversación entera sigue con ${who}.`, `${who} session: the last ${turns.length} exchanges below; the whole conversation stays with ${who}.`) : t(`Sessão do ${who} retomada; o histórico fica com o ${who} e volta na próxima mensagem.`, `Sesión de ${who} retomada; el historial queda con ${who} y vuelve en el próximo mensaje.`, `${who} session resumed; the history stays with ${who} and comes back with your next message.`), "info");
				for (const turn of turns) {
					pink.sendMessage({ customType: "pink-agente-pedido", display: true, content: `› ${chosen.agent}: ${turn.ask}`, details: { agent: chosen.agent, text: turn.ask, historico: true } });
					if (turn.answer) pink.sendMessage({ customType: "pink-agente", display: true, content: turn.answer, details: { agent: chosen.agent, session: chosen.id, steps: [{ kind: "text", text: turn.answer }], historico: true } });
				}
				await activate(agent, last?.agent === agent.name ? (last.model ?? "") : "", last?.agent === agent.name ? (last.effort ?? "") : "", ctx, false, { id: chosen.id, fork: chosen.fork });
			}
			return;
		}
		const crashed = process.env.PINK_CRASH_REOPEN === "1";
		delete process.env.PINK_CRASH_REOPEN; // só esta abertura; filhos e /new não herdam
		if (!active && ctx?.hasUI && ctx?.mode === "tui" && ["startup", "reload"].includes(event?.reason) && !process.argv.includes("--model")) {
			const own = sessionChoice(ctx.sessionManager?.getBranch?.());
			const last = own === undefined ? readLast() : own;
			const agent = last && list().find((item) => item.name === last.agent);
			if (agent) {
				await activate(agent, last!.model ?? "", last!.effort ?? "", ctx, true);
				void syncFromAgent(ctx);
			} else if (own === undefined && !last) remember(null); // nasceu no modelo logado: outra sessão não muda isso depois
		} else if (event?.reason === "new") remember(null);
		if (!crashed) return;
		// o mux reabriu depois de uma queda: o dono decidiu que o pedido cortado não é reenviado sozinho, só avisado
		const branch = ctx?.sessionManager?.getBranch?.();
		const ask = active ? interruptedAsk(branch, active.agent.name) : interruptedNative(branch);
		if (!ask?.trim()) return; // pedido vazio: nada foi interrompido
		ctx?.ui?.notify?.(t("O Pink caiu no meio de um pedido e reabriu. Mande \"continue\" para seguir.", "Pink se cayó en medio de un pedido y reabrió. Envía \"continúa\" para seguir.", "Pink crashed mid-request and reopened. Send \"continue\" to carry on."), "warning");
	});

	pink.on("session_shutdown", () => {
		stop();
		screen?.close();
		screen = undefined;
	});
}
