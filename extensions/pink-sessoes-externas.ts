// Sessões dos outros agentes no /resume do Pink (owner 2026-12-04, card 1dfwh7kj6m5): na mesma pasta, as conversas do
// Claude Code, Codex, OpenCode, Cline e Gemini aparecem junto com as do Pink. Escolher uma abre o /agente daquele agente
// retomando a conversa DELE (claude --resume, codex thread/resume, ACP session/load): nada é convertido, o histórico é o
// do próprio agente. Excluir move para a lixeira do Pink (OpenCode: exporta para a lixeira e apaga pelo CLI dele).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const PREFIX = "pink-externa:";
export const IN_USE_MS = 2 * 60_000; // mexida há menos que isso: provavelmente aberta agora em outro lugar
const HEAD = 256 * 1024; // só o começo de cada arquivo: o título e o cwd estão lá; a conversa inteira pode ter dezenas de MB
export const LABELS: Record<string, string> = { claude: "Claude", codex: "Codex", opencode: "OpenCode", cline: "Cline", gemini: "Gemini" };

export type External = { agent: string; id: string; title: string; created: number; modified: number; file?: string; messages: number };
type Db = (file: string) => { prepare: (sql: string) => { all: (...params: unknown[]) => Promise<any[]> } };

export const externalPath = (agent: string, id: string) => `${PREFIX}${agent}:${id}`;
export function parseExternal(value: unknown): { agent: string; id: string } | undefined {
	const match = /^pink-externa:([a-z]+):([\w.-]+)$/.exec(String(value ?? ""));
	return match && LABELS[match[1]] ? { agent: match[1], id: match[2] } : undefined;
}
export const sameDir = (a: unknown, b: unknown) => {
	const norm = (value: unknown) => path.resolve(String(value ?? "")).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
	return Boolean(a) && Boolean(b) && norm(a) === norm(b);
};

function head(file: string, bytes = HEAD, fromEnd = false): string {
	let fd: number | undefined;
	try {
		fd = fs.openSync(file, "r");
		const start = fromEnd ? Math.max(0, fs.fstatSync(fd).size - bytes) : 0;
		const buffer = Buffer.alloc(bytes);
		return buffer.toString("utf8", 0, fs.readSync(fd, buffer, 0, bytes, start));
	} catch {
		return "";
	} finally {
		if (fd !== undefined) fs.closeSync(fd);
	}
}
// linhas inteiras do começo ou do fim (a cortada no limite fica de fora)
function headLines(file: string, bytes = HEAD, fromEnd = false): any[] {
	const text = head(file, bytes, fromEnd);
	const lines = text.split("\n");
	if (Buffer.byteLength(text) >= bytes) fromEnd ? lines.shift() : lines.pop();
	return lines.flatMap((line) => {
		try {
			return [JSON.parse(line)];
		} catch {
			return [];
		}
	});
}
const textOf = (content: unknown): string =>
	typeof content === "string" ? content : Array.isArray(content) ? content.map((part: any) => (typeof part === "string" ? part : part?.type === "text" || part?.text ? String(part.text ?? "") : "")).join(" ") : "";
// pedido de verdade da pessoa: sem recado interno do agente (<system-reminder>, <command-name>, <session_context>...)
// conversa aberta pelo /agente do Pink: a 1ª mensagem leva as regras do Pink e o pedido vem no fim ("Pedido atual:")
export const asked = (value: unknown) => {
	let text = textOf(value);
	if (/^\s*# Pink\b/.test(text)) text = text.split(/(?:Pedido atual|Pedido|Current request|Request):/).at(-1) ?? "";
	text = text.replace(/\s+/g, " ").trim();
	return text && !text.startsWith("<") && !text.startsWith("# Pink") ? text.slice(0, 200) : "";
};
const mtime = (file: string) => {
	try {
		return fs.statSync(file).mtimeMs;
	} catch {
		return 0;
	}
};
const files = (dir: string, test: (name: string) => boolean) => {
	try {
		return fs.readdirSync(dir).filter(test).map((name) => path.join(dir, name));
	} catch {
		return [];
	}
};
function walk(dir: string, test: (name: string) => boolean, depth = 4): string[] {
	let entries: fs.Dirent[] = [];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	return entries.flatMap((entry) => (entry.isDirectory() ? (depth > 0 ? walk(path.join(dir, entry.name), test, depth - 1) : []) : test(entry.name) ? [path.join(dir, entry.name)] : []));
}

// Claude Code: ~/.claude/projects/<pasta com tudo que não é letra ou número trocado por "-">/<id>.jsonl
export const claudeDir = (cwd: string, home = os.homedir()) => path.join(home, ".claude", "projects", path.resolve(cwd).replace(/[^A-Za-z0-9]/g, "-"));
// shortcut: cache em memória por (arquivo, data) enquanto o Pink está aberto; a varredura é síncrona
const cache = new Map<string, { at: number; out: External[] }>();
function cached(file: string, cwd: string, read: () => External[]): External[] {
	const key = `${file}|${path.resolve(cwd).toLowerCase()}`;
	const at = mtime(file);
	const hit = cache.get(key);
	if (hit && hit.at === at) return hit.out;
	const out = read();
	cache.set(key, { at, out });
	return out;
}
export function listClaude(cwd: string, home = os.homedir()): External[] {
	return files(claudeDir(cwd, home), (name) => name.endsWith(".jsonl")).flatMap((file) =>
		cached(file, cwd, () => {
		const lines = headLines(file);
		if (lines.some((line) => line?.cwd) && !lines.some((line) => line?.cwd && sameDir(line.cwd, cwd))) return [];
		const users = lines.filter((line) => line?.type === "user" && !line.isSidechain && !line.isMeta && asked(line.message?.content));
		// o título que o Claude dá (o da pessoa, senão o gerado) é regravado ao longo do arquivo: o mais novo está no fim
		const tail = headLines(file, 64 * 1024, true).reverse();
		const named = tail.find((line) => line?.type === "custom-title")?.customTitle || tail.find((line) => line?.type === "ai-title")?.aiTitle;
		const title = String(named ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || asked(users[0]?.message?.content);
		if (!title) return []; // sem nenhum pedido: sessão vazia ou só de sistema
		const created = Date.parse(lines.find((line) => line?.timestamp)?.timestamp ?? "") || mtime(file);
		return [{ agent: "claude", id: path.basename(file, ".jsonl"), title, created, modified: mtime(file), file, messages: users.length }];
		}),
	);
}

// Codex: ~/.codex/sessions/AAAA/MM/DD/rollout-*.jsonl; a 1ª linha (session_meta) diz o id e a pasta; subagente fica de fora
export function listCodex(cwd: string, home = os.homedir()): External[] {
	return walk(path.join(home, ".codex", "sessions"), (name) => name.startsWith("rollout-") && name.endsWith(".jsonl")).flatMap((file) =>
		cached(file, cwd, () => {
		// a 1ª linha (~20 KB) decide; só as da pasta são lidas a fundo (são centenas de arquivos)
		const first = head(file, 64 * 1024);
		if (!first.toLowerCase().includes(path.basename(path.resolve(cwd)).toLowerCase())) return [];
		const lines = headLines(file);
		const meta = lines[0]?.type === "session_meta" ? lines[0].payload : undefined;
		if (!meta?.id || !sameDir(meta.cwd, cwd) || meta.thread_source === "subagent" || meta.source?.subagent) return [];
		const users = lines.filter((line) => line?.type === "event_msg" && line.payload?.type === "user_message" && asked(line.payload.message));
		const title = asked(users[0]?.payload?.message);
		if (!title) return [];
		return [{ agent: "codex", id: String(meta.id), title, created: Date.parse(meta.timestamp ?? "") || mtime(file), modified: mtime(file), file, messages: users.length }];
		}),
	);
}

// Cline: ~/.cline/data/sessions/<id>/<id>.json com cwd, prompt e horários
export function listCline(cwd: string, home = os.homedir()): External[] {
	const root = path.join(home, ".cline", "data", "sessions");
	return files(root, () => true).flatMap((dir) => {
		const file = path.join(dir, `${path.basename(dir)}.json`);
		let meta: any;
		try {
			meta = JSON.parse(fs.readFileSync(file, "utf8"));
		} catch {
			return [];
		}
		if (!meta?.session_id || !sameDir(meta.cwd ?? meta.workspace_root, cwd)) return [];
		const title = asked(String(meta.prompt ?? "").replace(/<\/?user_input[^>]*>/g, "")) || String(meta.session_id);
		const created = Date.parse(meta.started_at ?? "") || mtime(file);
		return [{ agent: "cline", id: String(meta.session_id), title, created, modified: Date.parse(meta.ended_at ?? "") || mtime(file), file: dir, messages: 1 }];
	});
}

// Gemini: ~/.gemini/tmp/<nome>/.project_root diz a pasta; chats/session-*.jsonl, 1ª linha com o sessionId
export function listGemini(cwd: string, home = os.homedir()): External[] {
	return files(path.join(home, ".gemini", "tmp"), () => true).flatMap((dir) => {
		let root = "";
		try {
			root = fs.readFileSync(path.join(dir, ".project_root"), "utf8").trim();
		} catch {
			return [];
		}
		if (!sameDir(root, cwd)) return [];
		return files(path.join(dir, "chats"), (name) => name.startsWith("session-") && name.endsWith(".jsonl")).flatMap((file) => {
			const lines = headLines(file);
			const meta = lines[0];
			if (!meta?.sessionId || (meta.kind && meta.kind !== "main")) return [];
			const users = lines.filter((line) => line?.type === "user" && asked(line.content));
			const title = asked(users[0]?.content);
			if (!title) return [];
			return [{ agent: "gemini", id: String(meta.sessionId), title, created: Date.parse(meta.startTime ?? "") || mtime(file), modified: Date.parse(meta.lastUpdated ?? "") || mtime(file), file, messages: users.length }];
		});
	});
}

// OpenCode: banco SQLite (session_v2 no 2.x, session no 1.x); a pasta vem com barra normal ("C:/Projetos/x")
export async function listOpencode(cwd: string, db: Db, file: string): Promise<External[]> {
	if (!fs.existsSync(file)) return [];
	const dir = path.resolve(cwd).replace(/\\/g, "/").toLowerCase();
	const found = new Map<string, External>(); // 2.x tem as duas tabelas: junta, a do 2.x vence
	for (const table of ["session_v2", "session"]) {
		try {
			const rows = await db(file).prepare(`SELECT id, title, time_created AS created, time_updated AS updated FROM ${table} WHERE parent_id IS NULL AND time_archived IS NULL AND lower(replace(directory, '\\', '/')) = ? ORDER BY time_updated DESC LIMIT 200`).all(dir);
			for (const row of rows) if (!found.has(String(row.id))) found.set(String(row.id), { agent: "opencode", id: String(row.id), title: String(row.title || row.id).slice(0, 200), created: Number(row.created) || 0, modified: Number(row.updated) || 0, messages: 1 });
		} catch {
			/* tabela que esta versão não tem */
		}
	}
	return [...found.values()];
}

// o SessionInfo que o seletor do /resume desenha e busca (path é o endereço pink-externa:, nunca um arquivo do Pink)
export const sessionInfo = (item: External, cwd: string) => ({
	path: externalPath(item.agent, item.id),
	id: item.id,
	cwd,
	name: `[${LABELS[item.agent]}] ${item.title}`,
	parentSessionPath: undefined,
	created: new Date(item.created || item.modified),
	modified: new Date(item.modified || item.created),
	messageCount: item.messages,
	firstMessage: item.title,
	allMessagesText: `${LABELS[item.agent]} ${item.title}`,
});

export type Options = { agents: string[]; home?: string; db?: Db; opencodeFile?: string };
// cada agente por si: o que falhar (arquivo estranho, banco travado) só não aparece, nunca quebra o /resume
export async function listExternal(cwd: string, options: Options): Promise<External[]> {
	const home = options.home ?? os.homedir();
	const wanted = new Set(options.agents);
	const sync: [string, () => External[]][] = [["claude", () => listClaude(cwd, home)], ["codex", () => listCodex(cwd, home)], ["cline", () => listCline(cwd, home)], ["gemini", () => listGemini(cwd, home)]];
	const out: External[] = [];
	for (const [name, read] of sync) {
		if (!wanted.has(name)) continue;
		try {
			out.push(...read());
		} catch {
			/* esse agente fica de fora */
		}
	}
	if (wanted.has("opencode") && options.db && options.opencodeFile) out.push(...(await listOpencode(cwd, options.db, options.opencodeFile).catch(() => [])));
	return out;
}

export const inUse = (item: Pick<External, "modified">, now = Date.now()) => now - item.modified < IN_USE_MS;
// a lista pode ter ficado minutos aberta: na hora de abrir ou excluir vale a data do arquivo agora
export const freshModified = (item: External) => {
	if (!item.file) return item.modified;
	// no Cline o "file" é a pasta da sessão (a data dela muda por outras coisas): vale o .json da sessão
	const stamp = item.agent === "cline" ? path.join(item.file, `${path.basename(item.file)}.json`) : item.file;
	return Math.max(item.modified, mtime(stamp));
};
export const trashDir = (agentDir = process.env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent")) => path.join(agentDir, "lixeira-externa");

function moveToTrash(source: string, target: string) {
	fs.mkdirSync(path.dirname(target), { recursive: true });
	try {
		fs.renameSync(source, target);
	} catch (error: any) {
		if (error?.code !== "EXDEV") throw error;
		fs.cpSync(source, target, { recursive: true }); // outro disco: copia e só então tira o original
		fs.rmSync(source, { recursive: true, force: true });
	}
}

// excluir: nunca apaga direto. Claude, Codex, Cline e Gemini vão para a lixeira do Pink; OpenCode é exportado para lá e só
// então apagado pelo CLI dele (o banco é dele). Sessão mexida há pouco (em uso em outro lugar) não sai.
export async function deleteExternal(value: string, items: External[], options: { trash?: string; run?: typeof spawnSync; now?: number } = {}) {
	const ref = parseExternal(value);
	const item = ref && items.find((entry) => entry.agent === ref.agent && entry.id === ref.id);
	if (!item) return { ok: false, method: "unlink" as const, error: "sessão não encontrada" };
	if (inUse({ modified: freshModified(item) }, options.now)) return { ok: false, method: "unlink" as const, error: `${LABELS[item.agent]}: sessão em uso agora; feche-a no ${LABELS[item.agent]} antes de excluir` };
	const trash = options.trash ?? trashDir();
	try {
		if (item.agent === "opencode") {
			const run = options.run ?? spawnSync;
			const exported = run("opencode", ["session", "export", item.id], { encoding: "utf8", shell: process.platform === "win32", windowsHide: true, timeout: 60_000, maxBuffer: 512 * 1024 * 1024 });
			if (exported.status !== 0 || !String(exported.stdout ?? "").trim()) return { ok: false, method: "unlink" as const, error: "OpenCode: não deu para exportar a sessão antes de excluir" };
			fs.mkdirSync(path.join(trash, "opencode"), { recursive: true });
			fs.writeFileSync(path.join(trash, "opencode", `${item.id}.json`), String(exported.stdout));
			const removed = run("opencode", ["session", "delete", item.id], { encoding: "utf8", shell: process.platform === "win32", windowsHide: true, timeout: 60_000 });
			return removed.status === 0 ? { ok: true, method: "trash" as const } : { ok: false, method: "unlink" as const, error: `OpenCode: ${String(removed.stderr ?? "").trim().slice(0, 160) || "falhou ao excluir"}` };
		}
		if (!item.file) return { ok: false, method: "unlink" as const, error: "arquivo da sessão não encontrado" };
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const target = (source: string) => path.join(trash, item.agent, `${stamp}-${path.basename(source)}`);
		// o Claude guarda os subagentes e resultados grandes numa pasta com o mesmo id, ao lado do arquivo: ela sai antes, e
		// volta para o lugar se o arquivo principal não sair (nunca metade na lixeira)
		const sidecar = item.agent === "claude" ? item.file.replace(/\.jsonl$/, "") : "";
		const withSidecar = Boolean(sidecar) && fs.existsSync(sidecar);
		if (withSidecar) moveToTrash(sidecar, target(sidecar));
		try {
			moveToTrash(item.file, target(item.file));
		} catch (error) {
			if (withSidecar) moveToTrash(target(sidecar), sidecar);
			throw error;
		}
		return { ok: true, method: "trash" as const };
	} catch (error: any) {
		return { ok: false, method: "unlink" as const, error: String(error?.message ?? error).slice(0, 200) };
	}
}

// Histórico para a tela (owner 2026-12-04: "selecionei a sessão e não carregou nada"): as últimas conversas da sessão
// escolhida aparecem no Pink ao abrir. Só texto (pedido e resposta); a conversa inteira continua com o agente, que a
// recebe na próxima mensagem. Do fim do arquivo: a do Claude pode ter mais de 1 GB.
export type Turn = { ask: string; answer: string };
const HISTORY_BYTES = 32 * 1024 * 1024; // ~150 ms no arquivo de 1,3 GB: só o fim
const TURN_TEXT = 4000;
const said = (content: unknown) => textOf(content).replace(/<user_input[^>]*>|<\/user_input>/g, "").trim();
// texto de uma linha grande (acima de 200 KB) fica com o começo e "…": o par pedido/resposta não some (owner 2026-12-11)
const BIG_TEXT = 200_000;
const big = (text: string) => (text.length > BIG_TEXT ? `${text.slice(0, TURN_TEXT - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : text); // sem cortar o par substituto
function turnsFrom(steps: { role: "user" | "assistant"; text: string }[], max: number): Turn[] {
	const out: Turn[] = [];
	for (const step of steps) {
		if (!step.text) continue;
		if (step.role === "user") out.push({ ask: step.text.slice(0, TURN_TEXT), answer: "" });
		else if (out.length) out[out.length - 1].answer = `${out[out.length - 1].answer}\n\n${step.text}`.trim().slice(-TURN_TEXT);
	}
	return out.slice(-max);
}
const userAsk = (content: unknown) => {
	const text = said(content);
	if (!text || text.startsWith("<")) return "";
	return /^\s*# Pink\b/.test(text) ? asked(text) : text;
};
// OpenCode guarda a conversa num banco (2.x: session_message com user/assistant; 1.x: message + part): lido fora do processo
// (remoteDb), por isso assíncrono. Mesmo formato dos outros agentes: pedido e resposta em texto.
export async function opencodeHistory(file: string, id: string, max = 15, open: Db): Promise<Turn[]> {
	let db: ReturnType<Db> | undefined;
	try {
		if (!file || !fs.existsSync(file)) return [];
		db = open(file);
		const has = async (table: string) => (await db!.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").all(table)).length > 0;
		const json = (text: unknown) => {
			try {
				return JSON.parse(String(text));
			} catch {
				return undefined;
			}
		};
		// content pode vir como texto puro ou como partes; ausente ou de outro formato vira vazio (não derruba o histórico)
		const textParts = (content: unknown) => (Array.isArray(content) ? content.filter((part: any) => part?.type === "text") : content);
		const steps: { role: "user" | "assistant"; text: string }[] = [];
		if (await has("session_message")) {
				const rows = await db.prepare("SELECT type, data FROM session_message WHERE session_id = ? AND type IN ('user', 'assistant') ORDER BY seq DESC LIMIT 600").all(id);
				for (const row of rows.reverse()) {
					const data = json(row.data);
					if (row.type === "user") steps.push({ role: "user", text: big(userAsk(data?.text)) });
					else steps.push({ role: "assistant", text: big(said(textParts(data?.content))) });
				}
			} else if (await has("message")) {
				// uma consulta só (sem uma ida ao banco por mensagem); só as partes de texto entram no JOIN: ferramentas e arquivos ficam de fora
				const rows = await db.prepare("SELECT m.id AS id, m.data AS mdata, p.data AS pdata FROM (SELECT id, data, time_created FROM message WHERE session_id = ? ORDER BY time_created DESC LIMIT 600) m LEFT JOIN part p ON p.message_id = m.id AND json_extract(p.data, '$.type') = 'text' ORDER BY m.time_created, m.id, p.time_created, p.id").all(id);
				const byMessage = new Map<string, { role: unknown; parts: string[] }>();
				for (const row of rows) {
					const entry = byMessage.get(String(row.id)) ?? { role: json(row.mdata)?.role, parts: [] as string[] };
					const part = json(row.pdata);
					if (part?.type === "text" && !part.synthetic) entry.parts.push(big(String(part.text ?? "")));
					byMessage.set(String(row.id), entry);
				}
				for (const { role, parts } of byMessage.values()) {
					if (role !== "user" && role !== "assistant") continue;
					const text = parts.join("\n\n");
					steps.push({ role, text: role === "user" ? userAsk(text) : said(text) });
				}
			}
		return turnsFrom(steps, max);
	} catch {
		return []; // banco trancado, versão sem a tabela ou Node sem node:sqlite: a sessão abre sem o histórico
	} finally {
		try {
			(db as any)?.close?.();
		} catch {}
	}
}
// o histórico de qualquer agente, no mesmo formato (o OpenCode vem do banco)
export async function historyOfAny(item: External, max = 15, opencode?: { file: string; open: Db }): Promise<Turn[]> {
	return item.agent === "opencode" ? (opencode ? opencodeHistory(opencode.file, item.id, max, opencode.open) : []) : historyOf(item, max);
}
// reabrir uma sessão do Pink que usa um agente (owner 2026-12-11): o que foi dito no próprio agente (CLI, Desktop, outro
// Pink) depois do último pedido que o Pink gravou volta para a tela. Sem nenhum pedido em comum não há como alinhar:
// não copia nada (melhor faltar texto do que duplicar a conversa).
const sameAsk = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 160);
// alinha pela SEQUÊNCIA: o último pedido gravado tem que cair num turno do agente. Pedidos repetidos ("continue" duas vezes)
// batem em mais de um turno: vence o candidato mais antigo que mantém TODOS os gravados em ordem (o que já está na tela não
// volta). Sem candidato que case em ordem, vale o mais novo que bate com o último gravado.
export function missingTurns(turns: Turn[], recordedAsks: string[]): Turn[] {
	const asks = recordedAsks.map(sameAsk).filter(Boolean);
	if (!asks.length) return [];
	const last = asks[asks.length - 1];
	const candidates = turns.flatMap((turn, index) => (sameAsk(turn.ask) === last ? [index] : []));
	if (!candidates.length) return [];
	// de trás para frente: os gravados precisam caber em turns[0..at], na ordem, terminando em at
	const keeps = (at: number) => {
		let k = asks.length - 1;
		for (let j = at; j >= 0 && k >= 0; j--) if (sameAsk(turns[j].ask) === asks[k]) k--;
		return k < 0;
	};
	const at = candidates.length === 1 ? candidates[0] : (candidates.find(keeps) ?? candidates[candidates.length - 1]);
	return turns.slice(at + 1);
}

// o último pedido gravado aparece entre os turnos do agente? Se não, não há como alinhar: quem chama avisa, em vez de nada
export function lastAskFound(turns: Turn[], recordedAsks: string[]): boolean {
	const asks = recordedAsks.map(sameAsk).filter(Boolean);
	return !asks.length || turns.some((turn) => sameAsk(turn.ask) === asks[asks.length - 1]);
}
export function historyOf(item: External, max = 15): Turn[] {
	try {
		if (item.agent === "claude" && item.file) {
			const steps = headLines(item.file, HISTORY_BYTES, true).flatMap((line) => {
				if (line?.isSidechain || line?.isMeta) return [];
				if (line?.type === "user") return [{ role: "user" as const, text: userAsk(line.message?.content) }];
				if (line?.type === "assistant") return [{ role: "assistant" as const, text: said((line.message?.content ?? []).filter((part: any) => part?.type === "text")) }];
				return [];
			});
			return turnsFrom(steps, max);
		}
		if (item.agent === "codex" && item.file) {
			const steps = headLines(item.file, HISTORY_BYTES, true).flatMap((line) => {
				const payload = line?.type === "response_item" && line.payload?.type === "message" ? line.payload : undefined;
				if (!payload) return [];
				if (payload.role === "user") return [{ role: "user" as const, text: userAsk(payload.content) }];
				return payload.role === "assistant" ? [{ role: "assistant" as const, text: said(payload.content) }] : [];
			});
			return turnsFrom(steps, max);
		}
		if (item.agent === "gemini" && item.file) {
			const steps = headLines(item.file, HISTORY_BYTES, true).flatMap((line) =>
				line?.type === "user" ? [{ role: "user" as const, text: userAsk(line.content) }] : line?.type === "gemini" || line?.type === "model" ? [{ role: "assistant" as const, text: said(line.content) }] : [],
			);
			return turnsFrom(steps, max);
		}
		if (item.agent === "cline" && item.file) {
			const id = path.basename(item.file);
			const data = JSON.parse(fs.readFileSync(path.join(item.file, `${id}.messages.json`), "utf8"));
			const steps = (Array.isArray(data?.messages) ? data.messages : []).flatMap((message: any) =>
				message?.role === "user" ? [{ role: "user" as const, text: userAsk(message.content) }] : message?.role === "assistant" ? [{ role: "assistant" as const, text: said((Array.isArray(message.content) ? message.content : []).filter((part: any) => part?.type === "text")) }] : [],
			);
			return turnsFrom(steps, max);
		}
	} catch {
		/* sem histórico legível: a sessão abre assim mesmo, e o agente tem a conversa */
	}
	return [];
}
