// pink_tarefa com `agente` (extensions/pink-mcp-server.mjs + pink-roteamento.mjs): sem PTY, sem Pink real.
// Tudo que lê o ambiente é injetado: Thoth (thoth), persona (thothPersona com casa temporária), réplica (criarReplica numa pasta
// temporária) e o processo (start falso). Uso: node mcp_agente_driver.mjs <raiz do Pink> <pasta temporária> [depth]
// Sem o terceiro argumento imprime todos os casos; com "depth" imprime só o caso de profundidade (o pai define PINK_MCP_DEPTH).
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [root, scratch, mode] = process.argv.slice(2);
process.env.PINK_MCP_TIMEOUT_MS = "50"; // o LIMIT é lido na carga do módulo: prazo curto para o caso de tempo esgotado
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent-env"); // isolamento: settings.json e mcp.json padrão não vêm do ~/.pink real
const srv = await import(pathToFileURL(path.join(root, "extensions", "pink-mcp-server.mjs")).href);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);

const agentFile = (dir, file, meta, body = "Corpo do agente.") => {
	mkdirSync(dir, { recursive: true });
	const lines = ["---", ...Object.entries(meta).map(([key, value]) => `${key}: ${value}`), "---", body];
	writeFileSync(path.join(dir, file), lines.join("\n") + "\n", "utf8");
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
const cansado = (c) => { c.stderr.emit("data", "API Error: 429 rate limit exceeded"); c.emit("close", 1); };
const hang = () => {};

if (mode === "depth") {
	const spawned = [];
	const agents = path.join(scratch, "depth");
	agentFile(agents, "a.md", { name: "Revisao", description: "d", model: "anthropic/x" });
	const done = await srv.runPink("t", scratch, (...args) => { spawned.push(args); return fakeChild(ok("nao devia")); }, srv.listAgents(agents)[0]);
	console.log(JSON.stringify({ depth: { error: done.error, spawned: spawned.length, text: done.text } }));
	process.exit(0);
}

// ---------------------------------------------------------------- roteamento (handle com Thoth, persona e réplica injetados)
const home = path.join(scratch, "home"); // casa falsa: ~/.claude/agents/thoth-<slug>.md
const personaFile = path.join(home, ".claude", "agents", "thoth-arquiteto.md");
agentFile(path.dirname(personaFile), "thoth-arquiteto.md", { name: "thoth-arquiteto", description: "arquiteto do Thoth", model: "x" }, "Persona arquiteto.");
const agentsDir = path.join(scratch, "agent", "agents");
agentFile(agentsDir, "revisao.md", { name: "Revisão Final", description: "revisa", model: "anthropic/claude-sonnet", fallback: "openai/gpt-5" }, "Corpo revisao.");
agentFile(agentsDir, "local.md", { name: "Local", description: "l", model: "ollama/llama3" });

const log = [];
const run = async (task, cwd, start, agent) => { log.push({ id: agent.slug ?? agent.name, model: agent.model, body: agent.body?.length ?? 0 }); return { text: "ok", error: false }; };
const spyPersona = [];
const persona = (nome) => { spyPersona.push(nome); return rot.thothPersona(nome, home); };
const replicaSpy = [];
const replicaDir = path.join(scratch, "replicas");
const replicaReal = (p, a) => { replicaSpy.push(p?.slug); return rot.criarReplica(p, a, replicaDir); };
const call = (agente, opts = {}) => srv.handle(
	{ method: "tools/call", params: { name: "pink_tarefa", arguments: { tarefa: "faz algo", ...(agente === undefined ? {} : { agente }) } } },
	run, undefined, opts.listar ?? (() => srv.listAgents(agentsDir)), opts.thoth ?? (() => false), opts.persona ?? persona, opts.replica ?? replicaReal,
);
const resumo = (r) => ({ isError: r.isError === true, nota: /Thoth não respondeu/.test(r.content[0].text), texto: r.content[0].text.slice(0, 160) });
const reset = () => { log.length = 0; spyPersona.length = 0; replicaSpy.length = 0; };
const out = {};

// 1) caixa e acento diferentes resolvem para o agente de MEUS AGENTES
reset();
await call("REVISAO final", { thoth: () => false });
await call("Revisão Final", { thoth: () => false });
out.acento = { chamados: log.map((item) => item.id) };

// 2) sem Thoth e sem agente com o nome: subagente comum, sem erro, com o modelo padrão
reset();
out.semThothSemAgente = { ...resumo(await call("fantasma", { thoth: () => false })), chamados: log.map((item) => item.id), modelo: log[0]?.model };

// 3) sem Thoth e agente em MEUS AGENTES: vai para o agente (o nome vale, o modelo dele também)
reset();
out.semThothComAgente = { ...resumo(await call("revisao", { thoth: () => false })), chamados: log.map((item) => item.id), modelo: log[0]?.model };

// 4) com Thoth e agente de mesmo nome: vai para o do Pink, a persona nem é consultada
reset();
out.comThothMesmoNome = { ...resumo(await call("revisao", { thoth: () => true })), chamados: log.map((item) => item.id), personaConsultada: spyPersona.length, replicas: replicaSpy.length };

// 5) com Thoth, sem agente, com persona: usa a persona e cria a réplica (com o modelo remoto de MEUS AGENTES)
reset();
const replicaFile = path.join(replicaDir, "thoth-arquiteto.md");
const replicaAlvo = path.join(replicaDir, "arquiteto.md");
out.personaComThoth = { ...resumo(await call("arquiteto", { thoth: () => true })), chamados: log.map((item) => item.id), replicas: replicaSpy.length, replicaExiste: existsSync(replicaAlvo), replicaModelo: existsSync(replicaAlvo) ? /model: "([^"]+)"/.exec(readFileSync(replicaAlvo, "utf8"))?.[1] : null, corpoPersona: log[0]?.body ?? 0 };
out.replicaNaoEhArquivoErrado = existsSync(replicaFile) === false;

// 6) réplica nunca sobrescrita: arquivo já existe, o conteúdo fica
const jaExiste = path.join(replicaDir, "marcado.md");
mkdirSync(replicaDir, { recursive: true });
writeFileSync(jaExiste, "MARCADOR", "utf8");
const direta = rot.criarReplica({ slug: "marcado", description: "d", body: "b" }, rot.listAgents(agentsDir), replicaDir);
out.naoSobrescreve = { criada: direta.criada, motivo: direta.motivo, conteudo: readFileSync(jaExiste, "utf8") };

// 7) réplica só com modelo remoto: sem modelo remoto, não cria e avisa
const soLocal = path.join(scratch, "agent-local", "agents");
agentFile(soLocal, "local.md", { name: "Local", description: "l", model: "ollama/llama3" });
reset();
const semRemoto = await call("arquiteto", { thoth: () => true, listar: () => rot.listAgents(soLocal), replica: (p, a) => rot.criarReplica(p, a, soLocal) });
out.replicaSoRemoto = { isError: semRemoto.isError === true, criouArquivo: existsSync(path.join(soLocal, "arquiteto.md")), chamados: log.length };

// 8) Thoth cai no meio: aviso e subagente comum, sem erro
reset();
out.thothCai = { ...resumo(await call("fantasma", { thoth: () => { throw new Error("Thoth fora do ar"); } })), chamados: log.map((item) => item.id) };

// 9) Thoth desligado com persona disponível: segue comum, sem réplica
reset();
out.thothDesligadoComPersona = { ...resumo(await call("arquiteto", { thoth: () => false })), chamados: log.map((item) => item.id), replicas: replicaSpy.length };

// 10) ../x, sub/x e \\x com Thoth ligado: comum, sem persona e sem réplica fora da pasta
reset();
const caminhos = ["../x", "sub/arquiteto", "..\\arquiteto", "../../arquiteto"];
for (const q of caminhos) await call(q, { thoth: () => true });
out.caminhos = { chamados: log.map((item) => item.id), replicas: replicaSpy.length, corposPersona: log.map((item) => item.body) };

// 11) renomeado: o nome antigo vira comum; o novo nome vai para o agente
const dirR = path.join(scratch, "renomeado", "agents");
agentFile(dirR, "revisao.md", { name: "Auditor", description: "audita", model: "anthropic/x" });
reset();
await call("Revisão Final", { thoth: () => false, listar: () => rot.listAgents(dirR) });
await call("Auditor", { thoth: () => false, listar: () => rot.listAgents(dirR) });
out.renomeado = { chamados: log.map((item) => item.id) };

// 12) novo: antes de existir é comum; depois de criado, vai para ele
const dirN = path.join(scratch, "novo", "agents");
agentFile(dirN, "padrao.md", { name: "Padrao", description: "padrão", model: "anthropic/x" }); // o comum precisa de um modelo remoto de MEUS AGENTES
reset();
await call("novo", { thoth: () => false, listar: () => rot.listAgents(dirN) });
agentFile(dirN, "novo.md", { name: "Novo", description: "n", model: "anthropic/x" });
await call("novo", { thoth: () => false, listar: () => rot.listAgents(dirN) });
out.novo = { chamados: log.map((item) => item.id) };

// 13) sem `agente` e sem modelo remoto: erro sem spawn
reset();
const semPadrao = await call(undefined, { listar: () => rot.listAgents(soLocal) });
out.semPadrao = { isError: semPadrao.isError === true, chamados: log.length };
// comum sem nenhum modelo remoto em MEUS AGENTES: a decisão do dono diz "sem erro"; o código devolve erro (achado, não corrigido aqui)
reset();
const comumVazio = await call("fantasma", { thoth: () => false, listar: () => rot.listAgents(path.join(scratch, "vazio-agents")) });
out.comumSemModelo = { isError: comumVazio.isError === true, chamados: log.length, texto: comumVazio.content[0].text.slice(0, 120) };

// ---------------------------------------------------------------- CLI externo e reserva (runPink com start falso)
const bin = path.join(scratch, "bin");
const vazio = path.join(scratch, "vazio");
mkdirSync(bin, { recursive: true });
mkdirSync(vazio, { recursive: true });
for (const name of ["claude.exe", "codex.exe", "opencode.cmd"]) writeFileSync(path.join(bin, name), "");
const pathOriginal = process.env.PATH;
const starts = [];
let stdinRecebido;
let scripts = [];
const startFalso = (command, args, opts) => {
	starts.push({ command, args: [...args], shell: Boolean(opts?.shell) });
	return fakeChild(scripts.shift() ?? ok("resposta cli"), (text) => { stdinRecebido = text; });
};
const agentOf = (model, fallback = [], body = "") => ({ name: "t", model, fallback, skills: [], body });
const base = (command) => path.basename(String(command ?? "").replace(/"/g, ""));
const modelosTentados = () => starts.map((item) => item.args[item.args.indexOf("--model") + 1] ?? item.args[item.args.indexOf("-m") + 1]);

process.env.PATH = bin;
starts.length = 0; stdinRecebido = undefined; scripts = [];
const cl = await srv.runPink("faz algo", scratch, startFalso, agentOf("claude/sonnet", [], "Corpo X"));
out.claudeCli = { error: cl.error, command: base(starts[0]?.command), args: starts[0]?.args, stdin: stdinRecebido };

starts.length = 0; stdinRecebido = undefined;
const cx = await srv.runPink("faz algo", scratch, startFalso, agentOf("codex/gpt-5", [], "Corpo X"));
out.codexCli = { error: cx.error, command: base(starts[0]?.command), args: starts[0]?.args, stdin: stdinRecebido };

// com edita: true o codex grava na pasta (workspace-write)
starts.length = 0; stdinRecebido = undefined;
const cxe = await srv.runPink("faz algo", scratch, startFalso, agentOf("codex/gpt-5", [], "Corpo X"), true);
out.codexEditaCli = { error: cxe.error, command: base(starts[0]?.command), args: starts[0]?.args, stdin: stdinRecebido };

starts.length = 0; stdinRecebido = undefined;
const oc = await srv.runPink("faz algo", scratch, startFalso, agentOf("opencode/anthropic/claude-x"));
out.opencodeCli = { error: oc.error, command: base(starts[0]?.command), shell: starts[0]?.shell, args: starts[0]?.args };

// CLI ausente: sem claude no PATH, a reserva nativa segue
process.env.PATH = vazio;
starts.length = 0;
const ausente = await srv.runPink("faz algo", scratch, startFalso, agentOf("claude/sonnet", ["anthropic/b"]));
out.cliAusente = { error: ausente.error, spawns: starts.length, modelos: modelosTentados(), comandoNativo: starts[0] ? starts[0].command === process.execPath : false };

// reserva local descartada: o modelo local da reserva nunca roda
process.env.PATH = bin;
starts.length = 0; scripts = [cansado, ok("resposta reserva")];
const local = await srv.runPink("faz algo", scratch, startFalso, agentOf("anthropic/a", ["ollama/x", "openai/b"]));
out.reservaLocalDescartada = { error: local.error, modelos: modelosTentados() };

// modelo nativo como antes: um `pink -p --model` com o processo do Node
starts.length = 0; scripts = [];
const nativo = await srv.runPink("faz algo", scratch, startFalso, agentOf("anthropic/a"));
out.nativo = { error: nativo.error, comandoNativo: starts[0]?.command === process.execPath, modelos: modelosTentados(), temPFlag: starts[0]?.args.includes("-p") === true };
process.env.PATH = pathOriginal;

console.log(JSON.stringify(out));
