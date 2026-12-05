// Pink construído + sessões externas: node pink_sessoes_externas_built_driver.mjs <pasta do pacote> <pasta temporária>
// A casa do processo (USERPROFILE/HOME/XDG) e a pasta do Pink vão para a pasta temporária: nada real é lido ou gravado.
// Um pi falso recebe a extensão pink-agente; o runExternal roda contra um claude falso (stream-json). Nenhum agente de verdade.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const [pkg, scratch] = process.argv.slice(2);
const home = path.join(scratch, "home");
process.env.USERPROFILE = home;
process.env.HOME = home;
process.env.XDG_DATA_HOME = path.join(scratch, "xdg");
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");

const cwd = "C:\\proj";
const cdir = path.join(home, ".claude", "projects", "C--proj");
const DAY = 86_400_000;
const old = new Date(Date.now() - 10 * DAY);
const now = new Date();
const jsonl = (...objs) => objs.map((obj) => JSON.stringify(obj)).join("\n") + "\n";
const user = (text) => ({ type: "user", cwd, timestamp: "2026-11-20T10:00:00.000Z", message: { role: "user", content: text } });
const put = (file, text, when) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
	fs.utimesSync(file, when, when);
};
put(path.join(cdir, "s-antiga.jsonl"), jsonl(user("pedido antigo")), old);
put(path.join(cdir, "s-em-uso.jsonl"), jsonl(user("pedido em uso")), now);
put(path.join(cdir, "s-velha.jsonl"), jsonl(user("pedido velho")), old);
put(path.join(cdir, "s-apos-lista.jsonl"), jsonl(user("virou uso depois da lista")), old);

const tick = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const pink = await import(pathToFileURL(path.join(pkg, "extensions", "pink-agente.ts")).href);
const agents = [{ name: "claude", external: "claude" }, { name: "codex", external: "codex" }];
const models = async () => [{ id: "opus", label: "opus" }];

// um Pink (uma instância da extensão): pi falso, ui falsa, ctx com a pasta do cwd
function boot() {
	const runs = [];
	const notes = [];
	const handlers = {};
	const pi = { registerCommand() {}, on: (event, fn) => (handlers[event] = fn), sendMessage: (m) => log.push({ kind: "msg", customType: m.customType, historico: m.details?.historico ?? false, session: m.details?.session ?? null, content: m.content }), registerMessageRenderer() {} };
	const ui = { notify: (text) => notes.push(text), setStatus() {}, setWidget() {}, select: async () => undefined, confirm: async () => true };
	const run = async (agent, text, dir, signal, result, emit, start, ask, resume) => {
		runs.push({ agent: agent.name, text, resumeId: resume?.id ?? null, fork: resume?.fork ?? null });
		log.push({ kind: "run", text, resumeId: resume?.id ?? null });
		resume.id = resume.id ?? "sess-nova";
		result.messages.push({ content: [{ type: "text", text: `ok ${text}` }] });
		result.stopReason = "stop";
		emit();
	};
	pink.default(pi, () => agents, run, models, () => ({ mcp: {}, instructions: "regras do pink" }), () => Promise.reject(new Error("sem tui")), () => ({ pipe: "x", key: "k", close() {} }), undefined);
	const ctx = { hasUI: true, mode: "tui", cwd, ui, sessionManager: { getBranch: () => [] } };
	return { runs, notes, handlers, ctx };
}
const log = [];
const pick = (runs, text) => runs.filter((run) => run.text === text).map((run) => [run.resumeId, run.fork]);
const out = {};

// criterio 1 e 3: a pasta lista com o nome externo; escolher abre o agente e a próxima mensagem retoma pelo id
{
	const b = boot();
	const list = await globalThis.__pinkExternalSessions(cwd);
	out.list = list.filter((s) => s.path.startsWith("pink-externa:claude:")).map((s) => [s.path, s.name]);
	out.isExternal = [globalThis.__pinkIsExternal("pink-externa:claude:s-antiga"), globalThis.__pinkIsExternal("sessao.jsonl")];
	out.open = globalThis.__pinkOpenExternal("pink-externa:claude:s-antiga");
	await b.handlers.session_start({ reason: "new" }, b.ctx);
	await b.handlers.input({ text: "primeira", source: "interactive" }, b.ctx);
	await tick();
	await b.handlers.input({ text: "segunda", source: "interactive" }, b.ctx);
	await tick();
	out.s3 = [...pick(b.runs, "primeira"), ...pick(b.runs, "segunda")];
	out.pendingCleared = globalThis.__pinkExternalPending === undefined;
}

// criterio 4: a sessão foi mexida depois da lista (em uso): a data é relida na hora de abrir e o Claude vai com fork
{
	const b = boot();
	await globalThis.__pinkExternalSessions(cwd);
	fs.utimesSync(path.join(cdir, "s-apos-lista.jsonl"), now, now);
	out.forkOpen = globalThis.__pinkOpenExternal("pink-externa:claude:s-apos-lista");
	out.forkPending = globalThis.__pinkExternalPending?.busy ?? null; out.forkAuto = globalThis.__pinkExternalPending?.fork ?? null;
	await b.handlers.session_start({ reason: "new" }, b.ctx);
	await b.handlers.input({ text: "quarta", source: "interactive" }, b.ctx);
	await tick();
	out.fork = pick(b.runs, "quarta");
}

// escolha velha (mais de 30 s): ignorada e limpa no session_start "new"
{
	const b = boot();
	await globalThis.__pinkExternalSessions(cwd);
	globalThis.__pinkOpenExternal("pink-externa:claude:s-velha");
	globalThis.__pinkExternalPending.at -= 60_000;
	await b.handlers.session_start({ reason: "new" }, b.ctx);
	out.stale = { cleared: globalThis.__pinkExternalPending === undefined, runs: b.runs.length };
}

// a escolha sobrevive ao /new que recria a extensão: nova instância (outro default) ainda a vê
{
	const first = boot();
	await globalThis.__pinkExternalSessions(cwd);
	globalThis.__pinkOpenExternal("pink-externa:claude:s-antiga");
	const second = boot();
	await second.handlers.session_start({ reason: "new" }, second.ctx);
	await second.handlers.input({ text: "nova instancia", source: "interactive" }, second.ctx);
	await tick();
	out.newInstance = pick(second.runs, "nova instancia");
	out.firstUnused = first.runs.length;
}

// excluir pelo hook: a lixeira fica dentro da pasta do Pink (PINK_CODING_AGENT_DIR)
{
	await globalThis.__pinkExternalSessions(cwd);
	const r = await globalThis.__pinkDeleteExternal("pink-externa:claude:s-velha");
	out.del = {
		ok: r.ok,
		method: r.method,
		gone: !fs.existsSync(path.join(cdir, "s-velha.jsonl")),
		inTrash: fs.readdirSync(path.join(scratch, "agent", "lixeira-externa", "claude")).length,
	};
}

// criterio 4 (fork no runExternal): o --fork-session vai na 1ª chamada e some depois do evento init
{
	const ext = await import(pathToFileURL(path.join(pkg, "examples", "extensions", "subagent", "external.ts")).href);
	const fakeClaude = path.join(scratch, "fake-claude.cjs");
	fs.writeFileSync(fakeClaude, `let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const say = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
  say({ type: "system", subtype: "init", model: "claude-fake", session_id: "claude-sess" });
  say({ type: "result", subtype: "success", is_error: false, num_turns: 1, result: "eco: " + input, usage: { input_tokens: 2, output_tokens: 4 } });
});
`);
	const runDir = path.join(scratch, "rodar");
	fs.mkdirSync(runDir, { recursive: true });
	const spawned = [];
	const fake = (cmd, args, opts) => {
		spawned.push(args);
		return spawn(process.execPath, [fakeClaude, ...args], { ...opts, shell: false });
	};
	const fresh = () => ({ messages: [], stderr: "", exitCode: 0, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 0 } });
	const claude = { name: "claude", external: "claude", args: ["-p", "--output-format", "stream-json", "--verbose"], command: "C:\\bin\\claude.exe" };
	const resume = { id: "s-em-uso", fork: true };
	await ext.runExternal(claude, "primeira", runDir, undefined, fresh(), () => {}, fake, undefined, resume);
	out.forkFirst = { args: spawned.at(-1), id: resume.id, fork: resume.fork };
	await ext.runExternal(claude, "segunda", runDir, undefined, fresh(), () => {}, fake, undefined, resume);
	out.forkSecond = { args: spawned.at(-1), id: resume.id, fork: resume.fork };
}

// histórico na tela: pedido -> resposta por turno, na ordem, com details.session do id escolhido; depois o agente liga
{
	put(path.join(cdir, "s-hist.jsonl"), jsonl(
		user("primeira pergunta"),
		{ type: "assistant", cwd, message: { role: "assistant", content: [{ type: "text", text: "primeira resposta" }] } },
		user("segunda pergunta"),
		{ type: "assistant", cwd, message: { role: "assistant", content: [{ type: "text", text: "segunda resposta" }] } },
	), old);
	log.length = 0;
	const b = boot();
	await globalThis.__pinkExternalSessions(cwd);
	globalThis.__pinkOpenExternal("pink-externa:claude:s-hist");
	await b.handlers.session_start({ reason: "new" }, b.ctx);
	out.histOrder = log.map((entry) => (entry.kind === "msg" ? [entry.customType, entry.historico, entry.session, entry.content] : ["run", entry.text, entry.resumeId]));
	out.histNotes = b.notes.filter((text) => text.includes("conversas")).map((text) => text.slice(0, 60));
	await b.handlers.input({ text: "proxima", source: "interactive" }, b.ctx);
	await tick();
	out.histNext = pick(b.runs, "proxima");
}

console.log(JSON.stringify(out));
process.exit(0);
