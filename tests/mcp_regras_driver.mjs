// Regras novas do pink_tarefa e do roteamento (1.0.98, rodada de 2026-12-11): réplica, nomes, referência de modelo, EINVAL,
// `--`, reserva (erro só no stderr), frontmatter de ida e volta, padrão do settings.json e --disallowedTools.
// Sem PTY e sem Pink real; tudo em pasta temporária; PINK_CODING_AGENT_DIR aponta para a temporária (nada do ~/.pink).
// Uso: node mcp_regras_driver.mjs <raiz do Pink> <pasta temporária>. Saída: uma linha JSON.
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const [root, scratch] = process.argv.slice(2);
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent"); // isolamento: defaults (settings, mcp.json, agentes) caem aqui
process.env.PINK_MCP_TIMEOUT_MS = "50";
const srv = await import(pathToFileURL(path.join(root, "extensions", "pink-mcp-server.mjs")).href);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const run = promisify(execFile);
const out = {};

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
const erro429Stderr = (c) => { c.stderr.emit("data", "Error: 429 Too Many Requests"); c.emit("close", 1); };
const erro429ComSaida = (c) => { c.stdout.emit("data", "parte da resposta"); c.stderr.emit("data", "429 Too Many Requests"); c.emit("close", 1); };
const agentOf = (model, fallback = [], body = "", skills = []) => ({ name: "t", slug: "t", model, fallback, skills, body });
const base = (command) => path.basename(String(command ?? "").replace(/"/g, ""));

// ---------------------------------------------------------------- pastas
const home = path.join(scratch, "home"); // ~/.claude/agents (personas do Thoth)
const persona = (nome) => rot.thothPersona(nome, home);
const personaArq = path.join(home, ".claude", "agents", "thoth-arquiteto.md");
agentFile(path.dirname(personaArq), "thoth-arquiteto.md", { name: "thoth-arquiteto", description: "arquiteto do Thoth" }, "Persona arquiteto.");

const log = [];
const runStub = async (task, cwd, start, agent) => { log.push({ id: agent.slug ?? agent.name, model: agent.model, body: agent.body?.length ?? 0, skills: agent.skills ?? [] }); return { text: "ok", error: false }; };

// ---------------------------------------------------------------- 1) Thoth ligado, persona sem agente: réplica criada e usada na 1ª chamada
{
	const dir = path.join(scratch, "s1", "agents");
	const replicas = path.join(scratch, "s1", "replicas");
	agentFile(dir, "revisao.md", { name: "Revisão", description: "r", model: "anthropic/claude-sonnet" });
	let existiaNaHora = null;
	const r = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "arquiteto" } } }, async (...args) => { existiaNaHora = existsSync(path.join(replicas, "arquiteto.md")); return runStub(...args); }, undefined,
		() => rot.listAgents(dir), () => true, persona, (p, a) => rot.criarReplica(p, a, replicas));
	out.r1 = { isError: r.isError === true, replicaNaHora: existiaNaHora, replicaModelo: /model: "([^"]+)"/.exec(readFileSync(path.join(replicas, "arquiteto.md"), "utf8"))?.[1], corpoUsado: log.at(-1)?.body, corpoPersona: persona("arquiteto").body.length };
}

// ---------------------------------------------------------------- 2) pedido Argus / ARGUS / slug resolve para o agente
{
	const dir = path.join(scratch, "s2", "agents");
	agentFile(dir, "argus.md", { name: "Argus", description: "a", model: "anthropic/claude-sonnet" });
	log.length = 0;
	for (const q of ["Argus", "ARGUS", "argus", "Árgus"]) await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: q } } }, runStub, undefined, () => rot.listAgents(dir), () => false, persona, () => ({ criada: false }));
	out.r2 = { ids: log.map((item) => item.id), modelos: [...new Set(log.map((item) => item.model))] };
}

// ---------------------------------------------------------------- 3) agente do Pink (embutido/do projeto) com persona de mesmo nome: sem réplica
{
	const dir = path.join(scratch, "s3", "agents");
	const replicas = path.join(scratch, "s3", "replicas");
	agentFile(dir, "embutido.md", { name: "Embutido", description: "e", model: "anthropic/claude-sonnet" }, "Corpo embutido.");
	agentFile(path.join(home, ".claude", "agents"), "thoth-embutido.md", { name: "thoth-embutido", description: "persona de mesmo nome" }, "Persona embutido.");
	log.length = 0;
	let replicas_ = 0;
	await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "embutido" } } }, runStub, undefined, () => rot.listAgents(dir), () => true, persona, (p, a) => { replicas_ += 1; return rot.criarReplica(p, a, replicas); });
	out.r3 = { chamadas: replicas_, corpo: log.at(-1)?.body, arquivoReplica: existsSync(path.join(replicas, "embutido.md")), usouCorpoDoPink: log.at(-1)?.body === "Corpo embutido.".length };
}

// ---------------------------------------------------------------- 4) .cmd com EINVAL cai na reserva
{
	const bin = path.join(scratch, "bin4");
	mkdirSync(bin, { recursive: true });
	writeFileSync(path.join(bin, "opencode.cmd"), "");
	const pathOriginal = process.env.PATH;
	process.env.PATH = bin;
	const tentativas = [];
	const start = (command, args) => {
		tentativas.push({ command: base(command), native: command === process.execPath });
		if (/opencode/.test(command)) { const e = new Error("spawn EINVAL"); e.code = "EINVAL"; throw e; }
		return fakeChild(ok("resposta da reserva"));
	};
	const r = await srv.runPink("faz algo", scratch, start, agentOf("opencode/anthropic/x", ["anthropic/b"]));
	process.env.PATH = pathOriginal;
	out.r4 = { error: r.error, tentativas };
}

// ---------------------------------------------------------------- 5) modelo com "&calc&" recusado antes de spawn
{
	const spawns = [];
	const start = (command, args) => { spawns.push(base(command)); return fakeChild(ok("nao devia")); };
	const r1 = await srv.runPink("t", scratch, start, agentOf('anthropic/"&calc&"'));
	const spawnsSo = spawns.length;
	const spawns2 = [];
	const start2 = (command, args) => { spawns2.push(args[args.indexOf("--model") + 1]); return fakeChild(spawns2.length === 1 ? erro429Stderr : ok("resposta b")); };
	const r2 = await srv.runPink("t", scratch, start2, agentOf("anthropic/a", ["x&calc", "openai/b"]));
	out.r5 = { soRecusado: { error: r1.error, spawns: spawnsSo, texto: /referência de modelo inválida/.test(r1.text) }, naReserva: { modelos: spawns2, error: r2.error } };
}

// ---------------------------------------------------------------- 6) tarefa começando com `--`
{
	const nat = [];
	const startN = (command, args) => { nat.push([...args]); return fakeChild(ok("ok")); };
	await srv.runPink("--x", scratch, startN, agentOf("anthropic/a"));
	const bin = path.join(scratch, "bin6");
	mkdirSync(bin, { recursive: true });
	writeFileSync(path.join(bin, "opencode.cmd"), "");
	const pathOriginal = process.env.PATH;
	process.env.PATH = bin;
	const oc = [];
	const startO = (command, args) => { oc.push([...args]); return fakeChild(ok("ok")); };
	await srv.runPink("--x", scratch, startO, agentOf("opencode/anthropic/x"));
	process.env.PATH = pathOriginal;
	out.r6 = { nativo: nat[0]?.slice(-2), opencode: oc[0]?.slice(-2) };
}

// ---------------------------------------------------------------- 7) réplica: nunca sobrescreve; duas chamadas simultâneas: uma só cria
{
	const dir = path.join(scratch, "s7");
	mkdirSync(dir, { recursive: true });
	const script = `import(${JSON.stringify(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href)}).then((m) => { const r = m.criarReplica({ slug: "conc", description: "d", body: "corpo" }, [{ model: "anthropic/x", fallback: [] }], process.env.DIR_ALVO); console.log(JSON.stringify(r)); });`;
	const processos = await Promise.all([1, 2, 3].map(() => run(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, DIR_ALVO: dir } })));
	const resultados = processos.map((p) => JSON.parse(p.stdout.trim().split("\n").pop()));
	const depois = rot.criarReplica({ slug: "conc", description: "outra", body: "trocado" }, [{ model: "anthropic/x", fallback: [] }], dir);
	out.r7 = { criadas: resultados.filter((r) => r.criada).length, motivos: resultados.filter((r) => !r.criada).map((r) => r.motivo), depoisMotivo: depois.motivo, conteudoPreservado: /corpo/.test(readFileSync(path.join(dir, "conc.md"), "utf8")) && !/trocado/.test(readFileSync(path.join(dir, "conc.md"), "utf8")) };
}

// ---------------------------------------------------------------- 8) ida e volta do frontmatter: aspas, barra e quebra de linha
{
	const dir = path.join(scratch, "s8");
	const desc = 'Diz "oi" \\ caminho C:\\x\\y e linha 2\nterceira: linha';
	const corpo = "corpo\ncom linhas\n\"aspas\" no corpo";
	const r = rot.criarReplica({ slug: "ida-volta", description: desc, body: corpo }, [{ model: "anthropic/x", fallback: ["openai/y"] }], dir);
	const lido = rot.listAgents(dir).find((a) => a.slug === "ida-volta");
	const direto = rot.parseAgentMd('---\nname: "a \\"b\\" c"\ndescription: "x\\\\y"\n---\ncorpo');
	out.r8 = { criada: r.criada, descricaoIgual: lido?.description === desc, corpoIgual: lido?.body === corpo, fallbackIgual: JSON.stringify(lido?.fallback) === JSON.stringify(["openai/y"]), parseDireto: { name: direto.name, description: direto.description } };
}

// ---------------------------------------------------------------- 9) persona > 8 KB não criada; slug reservado do Windows recusado
{
	const dir = path.join(scratch, "s9");
	const grande = rot.criarReplica({ slug: "grande", description: "d", body: "a".repeat(9000) }, [{ model: "anthropic/x", fallback: [] }], dir);
	const limite = rot.criarReplica({ slug: "no-limite", description: "d", body: "a".repeat(8192) }, [{ model: "anthropic/x", fallback: [] }], dir);
	const con = rot.criarReplica({ slug: "con", description: "d", body: "x" }, [{ model: "anthropic/x", fallback: [] }], dir);
	const lpt = rot.criarReplica({ slug: "lpt1", description: "d", body: "x" }, [{ model: "anthropic/x", fallback: [] }], dir);
	out.r9 = { grandeCriada: grande.criada, grandeMotivo: /KB/.test(grande.motivo ?? ""), grandeArquivo: existsSync(path.join(dir, "grande.md")), limiteCriada: limite.criada, conCriada: con.criada, conMotivo: con.motivo, lptCriada: lpt.criada, conArquivo: existsSync(path.join(dir, "con.md")) };
}

// ---------------------------------------------------------------- 10) sem agente remoto: padrão remoto do settings.json; só local: mensagem clara
{
	const agentes = path.join(scratch, "agent", "agents");
	mkdirSync(agentes, { recursive: true });
	const settings = path.join(scratch, "agent", "settings.json");
	writeFileSync(settings, JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-x" }));
	const chamados = [];
	const runMod = async (task, cwd, start, agent) => { chamados.push(agent.model); return { text: "ok", error: false }; };
	const r1 = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t" } } }, runMod, undefined, () => rot.listAgents(agentes), () => false, persona, () => ({ criada: false }));
	writeFileSync(settings, JSON.stringify({ defaultProvider: "lmstudio", defaultModel: "qwen" }));
	const r2 = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t" } } }, runMod, undefined, () => rot.listAgents(agentes), () => false, persona, () => ({ criada: false }));
	out.r10 = { remotoUsado: chamados[0], remotoErro: r1.isError === true, soLocalErro: r2.isError === true, soLocalMensagem: /lmstudio/.test(r2.content[0].text) || /modelos locais/.test(r2.content[0].text), chamadosSoLocal: chamados.length };
}

// ---------------------------------------------------------------- 11) 429 só no stderr com stdout vazio: reserva; com saída no stdout: não repete
{
	const tentou = [];
	const s1 = [erro429Stderr, ok("resposta reserva")];
	const start1 = (command, args) => { tentou.push(args[args.indexOf("--model") + 1]); return fakeChild(s1.shift() ?? ok("x")); };
	const a = await srv.runPink("t", scratch, start1, agentOf("anthropic/a", ["openai/b"]));
	const tentou2 = [];
	const s2 = [erro429ComSaida, ok("nao devia")];
	const start2 = (command, args) => { tentou2.push(args[args.indexOf("--model") + 1]); return fakeChild(s2.shift() ?? ok("x")); };
	const b = await srv.runPink("t", scratch, start2, agentOf("anthropic/a", ["openai/b"]));
	out.r11 = { soStderrModelos: tentou, soStderrErro: a.error, comSaidaModelos: tentou2, comSaidaErro: b.error };
}

// ---------------------------------------------------------------- 12) claude: --disallowedTools mcp__pink__pink_tarefa
{
	const bin = path.join(scratch, "bin12");
	mkdirSync(bin, { recursive: true });
	writeFileSync(path.join(bin, "claude.exe"), "");
	const pathOriginal = process.env.PATH;
	process.env.PATH = bin;
	const args = [];
	const start = (command, a) => { args.push([...a]); return fakeChild(ok("ok")); };
	await srv.runPink("t", scratch, start, agentOf("claude/sonnet", [], "Corpo"));
	process.env.PATH = pathOriginal;
	const i = args[0]?.indexOf("--disallowedTools") ?? -1;
	out.r12 = { temFlag: i >= 0, valor: i >= 0 ? args[0][i + 1] : null };
}

// ---------------------------------------------------------------- comum sem modelo remoto: recusa com mensagem
{
	const vazio = path.join(scratch, "vazio-agents");
	mkdirSync(vazio, { recursive: true });
	writeFileSync(path.join(scratch, "agent", "settings.json"), JSON.stringify({}));
	const r = await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t", agente: "fantasma" } } }, runStub, undefined, () => rot.listAgents(vazio), () => false, persona, () => ({ criada: false }));
	out.comumSemModelo = { isError: r.isError === true, texto: r.content[0].text.slice(0, 80) };
}

// ---------------------------------------------------------------- 13) sem `agente`: o padrão de MEUS AGENTES mantém corpo, skills e reserva
{
	const dir = path.join(scratch, "s13", "agents");
	agentFile(dir, "padrao.md", { name: "Padrao", description: "p", model: "anthropic/x", fallback: "openai/y", skills: "revisar" }, "Corpo padrao.");
	const seen = [];
	await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "t" } } }, async (t, c, s, agent) => { seen.push({ body: agent.body, skills: agent.skills, fallback: agent.fallback, model: agent.model }); return { text: "ok", error: false }; }, undefined, () => rot.listAgents(dir), () => false, persona, () => ({ criada: false }));
	out.r13 = seen[0];
}

console.log(JSON.stringify(out));
