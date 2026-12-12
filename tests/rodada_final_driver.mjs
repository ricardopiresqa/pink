// Rodada final (1.0.99, 2026-12-11): 10 dos 11 cenários do cloud (o 9 da réplica sem hard link roda em rodada_final_sem_link.mjs).
// Roteamento, réplica, CLI .cmd com shell (claude, codex, opencode), `@` no pink -p e closeKept sem conexão viva.
// Sem PTY e sem Pink real; tudo em pasta temporária; PINK_CODING_AGENT_DIR aponta para ela; processos falsos.
// Uso: node rodada_final_driver.mjs <raiz do Pink> <pasta temporária>. Saída: uma linha JSON.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "node:module";

delete process.env.PINK_SUBAGENT;
register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root, scratch] = process.argv.slice(2);
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
process.env.PINK_MCP_TIMEOUT_MS = "50";
const srv = await import(pathToFileURL(path.join(root, "extensions", "pink-mcp-server.mjs")).href);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const out = {};
const log = [];

const agentFile = (dir, file, meta, body = "Corpo do agente.") => {
	mkdirSync(dir, { recursive: true });
	writeFileSync(path.join(dir, file), ["---", ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`), "---", body].join("\n") + "\n", "utf8");
};
const fakeChild = (script, onInput) => {
	const child = new EventEmitter();
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	child.stdin = { on() {}, end(text) { onInput?.(text); } };
	child.kill = () => child.emit("close", null);
	setImmediate(() => script(child));
	return child;
};
const ok = (text) => (c) => { c.stdout.emit("data", text); c.emit("close", 0); };
const agentOf = (model, fallback = [], body = "", skills = []) => ({ name: "t", slug: "t", model, fallback, skills, body });
const base = (command) => path.basename(String(command ?? "").replace(/"/g, ""));
// registra cada processo que o bridge abriria: id (nome do arquivo), args, se usou shell e o que foi para a entrada padrão
const spawnsDe = (spawns, responder) => (command, args, options) => {
	const rec = { id: base(command), args: [...args], shell: options?.shell === true, input: "" };
	spawns.push(rec);
	return fakeChild(responder(rec), (texto) => { rec.input = texto; });
};
const modelosDasReservas = (spawns) => spawns.filter((s) => s.id !== "claude.cmd" && s.id !== "codex.cmd" && s.id !== "opencode.cmd").map((s) => s.args[s.args.indexOf("--model") + 1]);
const comPath = async (dir, fn) => {
	mkdirSync(dir, { recursive: true });
	const original = process.env.PATH;
	process.env.PATH = dir;
	try { return await fn(); } finally { process.env.PATH = original; }
};
const runStub = async (task, cwd, start, agent) => { log.push(agent); return { text: "ok", error: false }; };
const semRemoto = () => ({ criada: false });
const persona = (nome) => rot.thothPersona(nome, path.join(scratch, "home"));
agentFile(path.join(scratch, "home", ".claude", "agents"), "thoth-arquiteto.md", { name: "thoth-arquiteto", description: "arquiteto do Thoth" }, "Persona arquiteto.");
agentFile(path.join(scratch, "home", ".claude", "agents"), "thoth-embutido.md", { name: "thoth-embutido", description: "persona de mesmo nome" }, "Persona embutido.");
const dirPadrao = path.join(scratch, "agents-padrao");
agentFile(dirPadrao, "padrao.md", { name: "Padrao", description: "p", model: "anthropic/x", fallback: "openai/y", skills: "revisar" }, "Corpo padrao.");

// ---------------------------------------------------------------- 1) sem agente = o padrão inteiro (corpo, skills, modelo, reserva)
{
	log.length = 0;
	const r = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t" } } }, runStub, undefined, () => rot.listAgents(dirPadrao), () => false, persona, semRemoto);
	const a = log[0];
	out.s1 = { isError: r.isError === true, body: a?.body, skills: a?.skills, fallback: a?.fallback, model: a?.model };
}

// ---------------------------------------------------------------- 2) nome inexistente = subagente comum (sem erro, sem corpo próprio)
{
	log.length = 0;
	const r = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "fantasma" } } }, runStub, undefined, () => rot.listAgents(dirPadrao), () => false, persona, semRemoto);
	const a = log[0];
	out.s2 = { isError: r.isError === true, name: a?.name, body: a?.body, model: a?.model };
}

// ---------------------------------------------------------------- 3) Thoth ligado + agente de projeto no snapshot (mesmo nome, outra caixa): sem réplica
{
	const dir = path.join(scratch, "s3", "agents");
	const replicas = path.join(scratch, "s3", "replicas");
	agentFile(dir, "embutido.md", { name: "Embutido", description: "e", model: "anthropic/claude-sonnet" }, "Corpo embutido.");
	let chamadas = 0;
	log.length = 0;
	await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "EMBUTIDO" } } }, runStub, undefined, () => rot.listAgents(dir), () => true, persona, (p, a) => { chamadas += 1; return rot.criarReplica(p, a, replicas); });
	out.s3 = { chamadas, body: log[0]?.body, arquivo: existsSync(path.join(replicas, "embutido.md")) };
}

// ---------------------------------------------------------------- 4) persona sem agente: a réplica existe na 1ª chamada e a persona é a instrução usada
{
	const replicas = path.join(scratch, "s4", "replicas");
	let existia = null;
	log.length = 0;
	await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "arquiteto" } } }, async (task, cwd, start, agent) => { existia = existsSync(path.join(replicas, "arquiteto.md")); return runStub(task, cwd, start, agent); }, undefined, () => rot.listAgents(dirPadrao), () => true, persona, (p, a) => rot.criarReplica(p, a, replicas));
	out.s4 = { existiaNaPrimeira: existia, corpoUsado: log[0]?.body, corpoPersona: persona("arquiteto").body };
}

// ---------------------------------------------------------------- 5a) claude.cmd com aspas nas instruções: recusado antes do spawn, reserva tentada
const binClaude = path.join(scratch, "bin-claude");
mkdirSync(binClaude, { recursive: true });
writeFileSync(path.join(binClaude, "claude.cmd"), "");
{
	const spawns = [];
	const r = await comPath(binClaude, () => srv.runPink("tarefa", scratch, spawnsDe(spawns, () => ok("reserva ok")), agentOf("claude/sonnet", ["anthropic/b"], 'Use "aspas" aqui')));
	out.s5a = { error: r.error, claudeSpawns: spawns.filter((s) => s.id === "claude.cmd").length, modelosReserva: modelosDasReservas(spawns) };
}

// ---------------------------------------------------------------- 5b) claude.cmd com instruções limpas: roda com shell, instruções no argumento, tarefa pela entrada padrão
{
	const spawns = [];
	const r = await comPath(binClaude, () => srv.runPink("tarefa limpa", scratch, spawnsDe(spawns, () => ok("resposta claude")), agentOf("claude/sonnet", [], "Instrucao limpa.")));
	const s = spawns[0];
	out.s5b = { error: r.error, id: s?.id, shell: s?.shell, temPrompt: s?.args.some((a) => a.includes("Instrucao limpa.")) === true, input: s?.input, tarefaNosArgs: s?.args.some((a) => a.includes("tarefa limpa")) === true };
}

// ---------------------------------------------------------------- 6) codex: caminho com & recusado antes do spawn, reserva tentada
{
	const bin = path.join(scratch, "bin&codex");
	mkdirSync(bin, { recursive: true });
	writeFileSync(path.join(bin, "codex.cmd"), "");
	const spawns = [];
	const r = await comPath(bin, () => srv.runPink("tarefa", scratch, spawnsDe(spawns, () => ok("reserva")), agentOf("codex/gpt-5", ["anthropic/b"], "")));
	out.s6 = { error: r.error, codexSpawns: spawns.filter((s) => s.id === "codex.cmd").length, modelosReserva: modelosDasReservas(spawns) };
}

// ---------------------------------------------------------------- 7) opencode .cmd: \r e \n viram espaço; barra final recusada e reserva tentada
const binOc = path.join(scratch, "bin-oc");
mkdirSync(binOc, { recursive: true });
writeFileSync(path.join(binOc, "opencode.cmd"), "");
{
	const spawns = [];
	await comPath(binOc, () => srv.runPink("linha um\r\nlinha dois", scratch, spawnsDe(spawns, () => ok("ok")), agentOf("opencode/anthropic/x", [], "")));
	const oc = spawns.find((s) => s.id === "opencode.cmd");
	const msg = oc?.args.at(-1) ?? "";
	const spawns2 = [];
	const r2 = await comPath(binOc, () => srv.runPink("caminho\\", scratch, spawnsDe(spawns2, () => ok("reserva")), agentOf("opencode/anthropic/x", ["anthropic/b"], "")));
	out.s7 = { shell: oc?.shell === true, separador: oc?.args.at(-2) === "--", mensagemLimpa: msg.includes("linha um linha dois") && !/[\r\n]/.test(msg), barraOcSpawns: spawns2.filter((s) => s.id === "opencode.cmd").length, barraModelosReserva: modelosDasReservas(spawns2), barraErro: r2.error };
}

// ---------------------------------------------------------------- 8) tarefa começando com @ no pink -p: ganha espaço, depois do "--"
{
	const spawns = [];
	await srv.runPink("@arquivo.md resuma", scratch, spawnsDe(spawns, () => ok("ok")), agentOf("anthropic/a"));
	const args = spawns[0]?.args ?? [];
	out.s8 = { separadorAntes: args.at(-2) === "--", mensagem: args.at(-1) };
}

// ---------------------------------------------------------------- 10) descrição com U+2028/U+2029: vira quebra na gravação e volta como \n
{
	const dir = path.join(scratch, "s10");
	const r = rot.criarReplica({ slug: "ls", description: "a b c", body: "corpo" }, [{ model: "anthropic/x", fallback: [] }], dir);
	const arq = readFileSync(path.join(dir, "ls.md"), "utf8");
	const lido = rot.listAgents(dir).find((a) => a.slug === "ls");
	const brutos = [String.fromCharCode(0x2028), String.fromCharCode(0x2029)];
	out.s10 = { criada: r.criada === true, semSeparadoresBrutos: brutos.every((c) => !arq.includes(c)), descricaoLida: lido?.description };
}

// ---------------------------------------------------------------- 11) closeKept sem conexão viva: encerra o subagente pendente, sem erro, de novo sem efeito inválido
{
	let ends = 0;
	const resume = { live: undefined, late: { end: () => { ends += 1; } } };
	let erro = false;
	try {
		ext.closeKept(resume);
		ext.closeKept(resume);
		ext.closeKept(undefined);
	} catch {
		erro = true;
	}
	out.s11 = { erro, ends, liveZero: resume.live === undefined };
}

console.log(JSON.stringify(out));
