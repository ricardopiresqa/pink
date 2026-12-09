// Automações persistentes (owner 2026-12-08): um prompt ou /comando que roda sozinho num horário ou intervalo, enquanto o
// Pink estiver aberto na pasta em que foi criado. Não é Agendador do Windows nem serviço: sem o Pink aberto, nada roda.
// A lista fica em <pasta do agente>/automacoes.json e sobrevive a fechar e reabrir. O parse do intervalo vem do /loop
// (pink-loop.ts) e a regra de só disparar com o agente ocioso é a mesma dele (isIdle e hasPendingMessages).
import { choose, completeFrom, t, unknown as unknownOption } from "./pink-i18n.ts";
import { parseInterval } from "./pink-loop.ts";
import { agentDir } from "./pink-equipe.ts";
import fs from "node:fs";
import path from "node:path";

export const MAX_AUTOMATIONS = 20; // owner 2026-12-08
export const MIN_EVERY = 5 * 60; // owner 2026-12-08: intervalo mínimo de 5 min
export const MAX_EVERY = 24 * 3600;
const TICK_MS = 10000; // confere as automações vencidas a cada 10 s
const START_CHECK_MS = 10000; // se a execução não começou nesse prazo, é falha (modelo ou chave)

export type Schedule = { kind: "every"; seconds: number } | { kind: "daily" | "weekdays"; hh: number; mm: number };
export type Automation = { id: string; name: string; prompt: string; cwd: string; schedule: Schedule; enabled: boolean; nextRun: number; lastRun?: number; lastError?: string };

export const automationsFile = (env = process.env) => path.join(agentDir(env), "automacoes.json");

const validSchedule = (s: any) =>
	s?.kind === "every"
		? Number.isFinite(s.seconds) && s.seconds >= MIN_EVERY && s.seconds <= MAX_EVERY
		: (s?.kind === "daily" || s?.kind === "weekdays") && Number.isInteger(s.hh) && s.hh >= 0 && s.hh < 24 && Number.isInteger(s.mm) && s.mm >= 0 && s.mm < 60;
const isAutomation = (item: any): item is Automation =>
	typeof item?.id === "string" && typeof item?.name === "string" && typeof item?.prompt === "string" && typeof item?.cwd === "string" && typeof item?.nextRun === "number" && typeof item?.enabled === "boolean" && validSchedule(item?.schedule);

// JSON corrompido: guarda o arquivo à parte (nome com a hora) e segue vazio, sem derrubar nada.
// owner 2026-12-08: se não der para mover, devolve "blocked" (o arquivo original) e ninguém grava por cima dele.
// owner 2026-12-08: itens inválidos não entram em items, mas voltam em "invalid" para o próximo salvar não apagá-los.
export function readAutomations(file = automationsFile()): { items: Automation[]; invalid: unknown[]; broken?: string; blocked?: string } {
	let raw: string;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch (error: any) {
		// só "não existe" é lista vazia; sem permissão ou disco com erro, ninguém grava por cima do arquivo
		return error?.code === "ENOENT" ? { items: [], invalid: [] } : { items: [], invalid: [], blocked: file };
	}
	try {
		const list = JSON.parse(raw)?.automacoes;
		const all = Array.isArray(list) ? list : [];
		return { items: all.filter(isAutomation), invalid: all.filter((item) => !isAutomation(item)) };
	} catch {
		const aside = `${file}.corrompido-${Date.now()}.json`;
		try {
			fs.renameSync(file, aside);
		} catch {
			return { items: [], invalid: [], blocked: file };
		}
		return { items: [], invalid: [], broken: aside };
	}
}
// mesma gravação atômica do modelo reserva (pink-equipe.ts): temp + rename
export function saveAutomations(items: Automation[], file = automationsFile(), invalid: unknown[] = []): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(temp, `${JSON.stringify({ automacoes: [...items, ...invalid] }, null, 2)}\n`, "utf8");
	fs.renameSync(temp, file);
}

// "a cada 30m" / "todo dia 09:00" / "dias úteis 09:00": o assistente pergunta o tipo e depois o valor
export function parseSchedule(kind: string, text: string): Schedule | undefined {
	const value = String(text ?? "").trim().toLowerCase();
	if (kind === "every") {
		const seconds = parseInterval(value);
		return seconds !== undefined && seconds >= MIN_EVERY && seconds <= MAX_EVERY ? { kind: "every", seconds } : undefined;
	}
	const match = /^(\d{1,2}):(\d{2})$/.exec(value);
	if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return undefined;
	return { kind: kind === "weekdays" ? "weekdays" : "daily", hh: Number(match[1]), mm: Number(match[2]) };
}

// próximo horário estritamente depois de "after" (dia útil pula sábado e domingo)
export function nextSlot(s: Schedule, after: number): number {
	if (s.kind === "every") return after + s.seconds * 1000;
	const at = new Date(after);
	at.setHours(s.hh, s.mm, 0, 0);
	if (at.getTime() <= after) {
		at.setDate(at.getDate() + 1);
		at.setHours(s.hh, s.mm, 0, 0);
	}
	while (s.kind === "weekdays" && (at.getDay() === 0 || at.getDay() === 6)) {
		at.setDate(at.getDate() + 1);
		at.setHours(s.hh, s.mm, 0, 0);
	}
	return at.getTime();
}

// execuções que passaram com o Pink fechado: roda UMA vez agora e anda o relógio para depois de "now"
export function advance(item: Automation, now: number): { missed: number; next: number } {
	const s = item.schedule;
	if (s.kind === "every") {
		const ms = s.seconds * 1000;
		const count = item.nextRun <= now ? Math.floor((now - item.nextRun) / ms) + 1 : 0;
		return { missed: Math.max(0, count - 1), next: item.nextRun + count * ms };
	}
	let slot = item.nextRun;
	let count = 0;
	while (slot <= now && count < 4000) {
		count++;
		slot = nextSlot(s, slot);
	}
	if (slot <= now) slot = nextSlot(s, now);
	return { missed: Math.max(0, count - 1), next: slot };
}

const sameFolder = (a: string, b: string) => {
	const x = path.resolve(a);
	const y = path.resolve(b);
	return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
};
const fmtEvery = (seconds: number) => (seconds % 3600 === 0 ? `${seconds / 3600}h` : seconds % 60 === 0 ? `${seconds / 60}m` : `${seconds}s`);
const hhmm = (s: Schedule) => (s.kind === "every" ? "" : `${String(s.hh).padStart(2, "0")}:${String(s.mm).padStart(2, "0")}`);
export const describe = (s: Schedule) =>
	s.kind === "every"
		? t(`a cada ${fmtEvery(s.seconds)}`, `cada ${fmtEvery(s.seconds)}`, `every ${fmtEvery(s.seconds)}`)
		: s.kind === "daily"
			? t(`todo dia ${hhmm(s)}`, `todos los días ${hhmm(s)}`, `every day ${hhmm(s)}`)
			: t(`dias úteis ${hhmm(s)}`, `días laborables ${hhmm(s)}`, `weekdays ${hhmm(s)}`);
const when = (at: number) => new Date(at).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const newId = (taken: Set<string>) => {
	let id: string;
	do {
		id = Math.random().toString(36).slice(2, 8);
	} while (!id || taken.has(id));
	return id;
};

export function createAutomations(pink: any, { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, file = automationsFile() } = {}) {
	let items: Automation[] = [];
	let invalid: unknown[] = []; // owner 2026-12-08: itens inválidos do arquivo, guardados para o salvar não apagá-los
	let blocked: string | undefined; // owner 2026-12-08: arquivo corrompido que não foi movido; não grava por cima
	let loaded = false;
	let ctx: any;
	let timer: any;
	let busy: { id: string; watchdog?: any } | undefined;
	const runNow = new Set<string>(); // "rodar <id>": entra na fila e dispara quando o agente ficar livre
	const later = (fn: () => void, ms: number) => {
		const handle = setTimer(fn, ms);
		handle?.unref?.();
		return handle;
	};
	// ctx de sessão que está saindo pode lançar: aviso nunca derruba nada
	const say = (text: string, level: "info" | "warning" | "error" = "info") => {
		try {
			if (ctx?.hasUI) ctx.ui.notify(text, level);
		} catch {
			/* sessão saindo */
		}
	};
	const here = () => ctx?.cwd ?? process.cwd();
	const ensure = () => {
		if (loaded) return;
		const read = readAutomations(file);
		items = read.items;
		invalid = read.invalid;
		blocked = read.blocked;
		loaded = true;
		if (read.broken) say(t(`A lista de automações estava corrompida; guardada em ${read.broken}.`, `La lista de automaciones estaba dañada; se guardó en ${read.broken}.`, `The automation list was corrupted; saved to ${read.broken}.`), "warning");
		if (read.blocked) say(t(`Não consegui ler a lista de automações (sem permissão ou corrompida): ${read.blocked}. Corrija o arquivo; até lá nada é gravado.`, `No pude leer la lista de automaciones (sin permiso o dañada): ${read.blocked}. Corrige el archivo; hasta entonces no se guarda nada.`, `Could not read the automation list (no permission or corrupted): ${read.blocked}. Fix the file; nothing is saved until then.`), "error");
		if (read.invalid.length) say(t(`Automações inválidas ignoradas (seguem no arquivo): ${read.invalid.map((item: any) => item?.id ?? "?").join(", ")}.`, `Automaciones no válidas ignoradas (siguen en el archivo): ${read.invalid.map((item: any) => item?.id ?? "?").join(", ")}.`, `Invalid automations ignored (kept in the file): ${read.invalid.map((item: any) => item?.id ?? "?").join(", ")}.`), "warning");
	};
	const persist = () => {
		if (blocked) return say(t(`Não gravei as automações: não consigo ler ${blocked} (sem permissão ou corrompido). Corrija o arquivo e reabra o Pink.`, `No guardé las automaciones: no puedo leer ${blocked} (sin permiso o dañado). Corrige el archivo y reabre Pink.`, `Did not save the automations: cannot read ${blocked} (no permission or corrupted). Fix the file and reopen Pink.`), "error");
		try {
			saveAutomations(items, file, invalid);
		} catch (error: any) {
			say(t(`Não consegui gravar as automações: ${error?.message ?? error}`, `No pude guardar las automaciones: ${error?.message ?? error}`, `Could not save the automations: ${error?.message ?? error}`), "error");
		}
	};
	const find = (id: string) => items.find((item) => item.id === id);
	const statusOf = (item: Automation) =>
		!item.enabled
			? t("pausada", "pausada", "paused")
			: busy?.id === item.id
				? t("rodando", "ejecutando", "running")
				: !sameFolder(item.cwd, here())
					? t(`outra pasta: ${item.cwd}`, `otra carpeta: ${item.cwd}`, `other folder: ${item.cwd}`)
					: t(`próxima ${when(item.nextRun)}`, `próxima ${when(item.nextRun)}`, `next ${when(item.nextRun)}`);

	const fail = (item: Automation, why: string) => {
		if (busy?.id === item.id) {
			if (busy.watchdog) clearTimer(busy.watchdog);
			busy = undefined;
		}
		item.lastError = why;
		persist();
		say(t(`Automação ${item.name} falhou: ${why}`, `Automación ${item.name} falló: ${why}`, `Automation ${item.name} failed: ${why}`), "warning");
	};
	const fire = (item: Automation, at: number) => {
		let missed = 0;
		if (runNow.has(item.id)) runNow.delete(item.id);
		else {
			const step = advance(item, at);
			missed = step.missed;
			item.nextRun = step.next;
		}
		item.lastRun = at;
		item.lastError = undefined;
		persist(); // grava antes de enviar: reabrir o Pink nunca repete a mesma execução
		const token: { id: string; watchdog?: any } = { id: item.id };
		busy = token;
		if (missed > 0) say(t(`Automação ${item.name}: perdeu ${missed} ${missed === 1 ? "execução" : "execuções"} enquanto o Pink estava fechado. Rodou uma vez agora.`, `Automación ${item.name}: se perdieron ${missed} ${missed === 1 ? "ejecución" : "ejecuciones"} con Pink cerrado. Se ejecutó una vez ahora.`, `Automation ${item.name}: missed ${missed} ${missed === 1 ? "run" : "runs"} while Pink was closed. Ran once now.`), "warning");
		say(t(`Automação ${item.name} rodou`, `Automación ${item.name} se ejecutó`, `Automation ${item.name} ran`));
		try {
			// o prompt roda na sessão atual, com as mesmas permissões dela: nada é elevado aqui
			if (typeof pink.sendUserMessage === "function") pink.sendUserMessage(item.prompt, { expandPromptTemplates: item.prompt.startsWith("/") }); // owner 2026-12-08: /comando só roda com a expansão ligada
			else pink.sendMessage({ customType: "pink-automacao", content: item.prompt, display: true, details: { id: item.id } }, { triggerTurn: true });
		} catch (error: any) {
			return fail(item, String(error?.message ?? error));
		}
		token.watchdog = later(() => {
			if (busy === token && ctx?.isIdle?.() && !ctx?.hasPendingMessages?.()) fail(item, t("não começou (modelo ou chave?)", "no empezó (¿modelo o clave?)", "did not start (model or key?)"));
		}, START_CHECK_MS);
	};
	// uma por vez: só dispara com o agente ocioso; se ocupado, espera o próximo ciclo
	const runDue = () => {
		if (busy || ctx?.isIdle?.() === false || ctx?.hasPendingMessages?.()) return;
		const at = now();
		const pick = () => items.find((item) => (runNow.has(item.id) || (item.enabled && item.nextRun <= at)) && sameFolder(item.cwd, here()));
		if (!pick()) return;
		// outra janela do Pink na mesma pasta pode já ter rodado (e gravado o próximo horário): relê antes de disparar
		// shortcut: duas janelas no mesmo milissegundo ainda podem disparar juntas; trava de arquivo se virar problema
		const read = readAutomations(file);
		if (!read.blocked && !read.broken) {
			items = read.items;
			invalid = read.invalid;
		}
		const due = pick();
		if (due) fire(due, at);
	};
	const tick = () => {
		timer = undefined;
		if (!ctx) return;
		timer = later(tick, TICK_MS);
		try {
			runDue();
		} catch (error: any) {
			say(String(error?.message ?? error), "error");
		}
	};
	const start = (context: any) => {
		ctx = context;
		ensure();
		if (!timer) timer = later(tick, TICK_MS);
	};
	const settled = () => {
		if (!busy) return;
		if (busy.watchdog) clearTimer(busy.watchdog);
		busy = undefined;
	};
	const shutdown = () => {
		if (timer) clearTimer(timer);
		if (busy?.watchdog) clearTimer(busy.watchdog);
		timer = undefined;
		busy = undefined;
		runNow.clear();
		ctx = undefined;
		loaded = false; // a próxima sessão relê o arquivo
	};

	// assistente: nome, prompt e quando. Em edição, Enter vazio mantém o valor atual.
	const wizard = async (context: any, base?: Automation): Promise<Partial<Automation> | undefined> => {
		const name = await context.ui.input(t("Nome da automação", "Nombre de la automación", "Automation name"), base?.name ?? t("ex.: Conferir o build", "ej.: Revisar el build", "e.g. Check the build"));
		if (name === undefined || (!name.trim() && !base)) return undefined;
		const prompt = await context.ui.input(t("Prompt ou /comando que o Pink envia", "Prompt o /comando que envía Pink", "Prompt or /command Pink sends"), base?.prompt ?? "");
		if (prompt === undefined || (!prompt.trim() && !base)) return undefined;
		const keep = base ? [{ value: "keep", label: t(`Manter: ${describe(base.schedule)}`, `Mantener: ${describe(base.schedule)}`, `Keep: ${describe(base.schedule)}`) }] : [];
		const kind = await choose(context, t("Quando roda?", "¿Cuándo corre?", "When does it run?"), [
			...keep,
			{ value: "every", label: t("A cada intervalo", "Cada intervalo", "Every interval"), description: t("ex.: 30m, 2h (mínimo 5m)", "ej.: 30m, 2h (mínimo 5m)", "e.g. 30m, 2h (minimum 5m)") },
			{ value: "daily", label: t("Todo dia num horário", "Todos los días a una hora", "Every day at a time"), description: "HH:MM" },
			{ value: "weekdays", label: t("Dias úteis num horário", "Días laborables a una hora", "Weekdays at a time"), description: "HH:MM" },
		]);
		if (!kind) return undefined;
		let schedule = base?.schedule;
		if (kind !== "keep") {
			const value = await context.ui.input(kind === "every" ? t("Intervalo (30m, 2h)", "Intervalo (30m, 2h)", "Interval (30m, 2h)") : t("Horário (HH:MM)", "Hora (HH:MM)", "Time (HH:MM)"));
			if (value === undefined) return undefined;
			schedule = parseSchedule(kind, value);
			if (!schedule) return say(t(`Valor inválido: "${value}". Use 30m ou 2h (de 5m a 24h), ou HH:MM.`, `Valor no válido: "${value}". Usa 30m o 2h (de 5m a 24h), o HH:MM.`, `Invalid value: "${value}". Use 30m or 2h (5m to 24h), or HH:MM.`), "warning"), undefined;
		}
		return { name: name.trim() || base?.name, prompt: prompt.trim() || base?.prompt, schedule };
	};
	const create = async (context: any) => {
		ctx = context;
		if (!context.hasUI) return say(t("Criar automação precisa da tela do Pink; use /automacao nova na tela.", "Crear una automación necesita la pantalla de Pink.", "Creating an automation needs the Pink screen."), "warning");
		ensure();
		if (items.length >= MAX_AUTOMATIONS) return say(t(`Limite de ${MAX_AUTOMATIONS} automações; remova uma antes.`, `Límite de ${MAX_AUTOMATIONS} automaciones; quita una antes.`, `Limit of ${MAX_AUTOMATIONS} automations; remove one first.`), "warning");
		const made = await wizard(context);
		if (!made?.schedule || !made.name || !made.prompt) return;
		const item: Automation = { id: newId(new Set(items.map((x) => x.id))), name: made.name, prompt: made.prompt, cwd: here(), schedule: made.schedule, enabled: true, nextRun: nextSlot(made.schedule, now()) };
		items.push(item);
		persist();
		say(t(`Automação ${item.name} criada (${item.id}): ${describe(item.schedule)}, próxima ${when(item.nextRun)}.`, `Automación ${item.name} creada (${item.id}): ${describe(item.schedule)}, próxima ${when(item.nextRun)}.`, `Automation ${item.name} created (${item.id}): ${describe(item.schedule)}, next ${when(item.nextRun)}.`));
	};
	const edit = async (context: any, item: Automation) => {
		ctx = context;
		const made = await wizard(context, item);
		if (!made?.schedule) return;
		const changed = JSON.stringify(made.schedule) !== JSON.stringify(item.schedule);
		Object.assign(item, { name: made.name, prompt: made.prompt, schedule: made.schedule });
		if (changed) item.nextRun = nextSlot(made.schedule, now());
		persist();
		say(t(`Automação ${item.name} editada.`, `Automación ${item.name} editada.`, `Automation ${item.name} edited.`));
	};
	const list = () => {
		ensure();
		if (!items.length) return say(t("Nenhuma automação. Crie com /automacao nova.", "No hay automaciones. Crea una con /automacao nova.", "No automations. Create one with /automacao nova."));
		say(items.map((item) => `${item.id} · ${item.name} · ${describe(item.schedule)} · ${statusOf(item)}${item.lastError ? ` · ${t("erro", "error", "error")}: ${item.lastError}` : ""}`).join("\n"));
	};
	const toggle = (item: Automation, on: boolean) => {
		item.enabled = on;
		// retomar não dispara as execuções que passaram: anda o relógio para o próximo horário
		if (on) item.nextRun = nextSlot(item.schedule, now());
		persist();
		say(on ? t(`Automação ${item.name} retomada.`, `Automación ${item.name} reanudada.`, `Automation ${item.name} resumed.`) : t(`Automação ${item.name} pausada.`, `Automación ${item.name} pausada.`, `Automation ${item.name} paused.`));
	};
	// owner 2026-12-08: rodar manual vale mesmo pausada; o disparo automático só olha as ativas
	const runItem = (item: Automation) => {
		if (!sameFolder(item.cwd, here())) return say(t(`${item.name} só roda na sessão da pasta ${item.cwd}.`, `${item.name} solo corre en la sesión de la carpeta ${item.cwd}.`, `${item.name} only runs in the session of folder ${item.cwd}.`), "warning");
		runNow.add(item.id);
		say(t(`${item.name} entra na fila: roda quando o agente ficar livre.`, `${item.name} entra en la cola: corre cuando el agente quede libre.`, `${item.name} queued: runs when the agent is free.`));
	};
	const remove = async (context: any, item: Automation) => {
		if (!context.hasUI) return say(t("Remover pede confirmação na tela do Pink.", "Quitar pide confirmación en la pantalla de Pink.", "Removing asks for confirmation on the Pink screen."), "warning");
		const ok = await context.ui.confirm(t(`Remover a automação ${item.name}?`, `¿Quitar la automación ${item.name}?`, `Remove automation ${item.name}?`), item.prompt.slice(0, 200));
		if (!ok) return;
		items = items.filter((x) => x.id !== item.id);
		runNow.delete(item.id);
		persist(); // se ela estiver rodando agora, a execução termina sozinha (settled)
		say(t(`Automação ${item.name} removida.`, `Automación ${item.name} quitada.`, `Automation ${item.name} removed.`));
	};
	// /automacao sem argumento: select de gerência
	const manage = async (context: any) => {
		ctx = context;
		ensure();
		if (!context.hasUI) return list();
		const NEW = "new";
		const choices = [...items.map((item) => ({ value: item.id, label: item.name, description: `${describe(item.schedule)} · ${item.enabled ? t("ativa", "activa", "on") : t("pausada", "pausada", "paused")}` })), { value: NEW, label: t("Nova automação", "Nueva automación", "New automation") }];
		const pick = await choose(context, t("Automações (só rodam com o Pink aberto nesta pasta)", "Automaciones (solo corren con Pink abierto en esta carpeta)", "Automations (run only while Pink is open in this folder)"), choices);
		if (!pick) return;
		if (pick === NEW) return create(context);
		const item = find(pick);
		if (!item) return;
		const act = await choose(context, item.name, [
			{ value: "run", label: item.enabled ? t("Rodar agora", "Ejecutar ahora", "Run now") : t("Rodar agora (mesmo pausada)", "Ejecutar ahora (aunque esté pausada)", "Run now (even though paused)") },
			{ value: "toggle", label: item.enabled ? t("Pausar", "Pausar", "Pause") : t("Retomar", "Reanudar", "Resume") },
			{ value: "edit", label: t("Editar", "Editar", "Edit") },
			{ value: "remove", label: t("Remover", "Quitar", "Remove") },
		]);
		if (act === "run") runItem(item);
		else if (act === "toggle") toggle(item, !item.enabled);
		else if (act === "edit") await edit(context, item);
		else if (act === "remove") await remove(context, item);
	};

	const SUB = ["listar", "nova", "pausar", "retomar", "remover", "rodar", "editar"];
	const command = async (args: string, context: any) => {
		ctx = context;
		ensure();
		const [sub = "", ...rest] = String(args ?? "").trim().split(/\s+/);
		const id = rest.join(" ").trim();
		const action = sub.toLowerCase();
		if (!action) return manage(context);
		if (action === "listar") return list();
		if (action === "nova") return create(context);
		if (!SUB.includes(action)) return unknownOption(context, "/automacao", sub, SUB.map((value) => ({ value })));
		const item = id ? find(id) : undefined;
		if (!id) return say(t("Informe o id (veja em /automacao listar).", "Indica el id (mira /automacao listar).", "Give the id (see it with /automacao listar)."), "warning");
		if (!item) return say(t(`Nenhuma automação com o id ${id}.`, `Ninguna automación con el id ${id}.`, `No automation with id ${id}.`), "warning");
		if (action === "pausar") return toggle(item, false);
		if (action === "retomar") return toggle(item, true);
		if (action === "rodar") return runItem(item);
		if (action === "remover") return remove(context, item);
		if (action === "editar") return context.hasUI ? edit(context, item) : say(t("Editar precisa da tela do Pink.", "Editar necesita la pantalla de Pink.", "Editing needs the Pink screen."), "warning");
	};

	return { start, settled, shutdown, command, tick, state: () => items };
}

export default function (pink: any) {
	if (process.env.PINK_SUBAGENT) return;
	const automations = createAutomations(pink);
	pink.on("session_start", (_event: any, ctx: any) => automations.start(ctx));
	pink.on("agent_settled", () => automations.settled());
	pink.on("session_shutdown", () => automations.shutdown());
	const description = t(
		"Automações: prompt que roda sozinho num horário ou intervalo, com o Pink aberto nesta pasta. /automacao listar | nova | pausar | retomar | remover | rodar | editar",
		"Automaciones: prompt que corre solo a una hora o intervalo, con Pink abierto en esta carpeta. /automacao listar | nova | pausar | retomar | remover | rodar | editar",
		"Automations: a prompt that runs on its own at a time or interval, while Pink is open in this folder. /automacao listar | nova | pausar | retomar | remover | rodar | editar",
	);
	const options = {
		description,
		getArgumentCompletions: completeFrom(() => [
			{ value: "listar", description: t("lista as automações", "lista las automaciones", "lists the automations") },
			{ value: "nova", description: t("assistente: nome, prompt, quando", "asistente: nombre, prompt, cuándo", "wizard: name, prompt, when") },
			{ value: "pausar", description: t("pausa uma pelo id", "pausa una por id", "pauses one by id") },
			{ value: "retomar", description: t("retoma uma pelo id", "reanuda una por id", "resumes one by id") },
			{ value: "remover", description: t("remove uma pelo id (pede confirmação)", "quita una por id (pide confirmación)", "removes one by id (asks for confirmation)") },
			{ value: "rodar", description: t("roda uma agora pelo id", "ejecuta una ahora por id", "runs one now by id") },
			{ value: "editar", description: t("edita uma pelo id", "edita una por id", "edits one by id") },
		]),
		handler: async (args: string, ctx: any) => automations.command(args ?? "", ctx),
	};
	pink.registerCommand("automacao", options);
	pink.registerCommand("automation", options);
}
