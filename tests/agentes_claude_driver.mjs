// Subagentes do claude (extensions/pink-external-agents.ts): --agents gerado a partir de MEUS AGENTES e dos thoth-* (com o
// Thoth ligado), pulados registrados, delegação no prompt do Pink e o painel (chamada direta ao pink_tarefa, ✓/✗ por id,
// sem duplicar dentro de Agent aberto, ✗ no fechamento do processo). Sem claude real: o processo é falso.
// Nomes de agentes aqui são fixtures criadas na pasta temporária; nenhum nome de persona é fixo no produto.
// Uso: node agentes_claude_driver.mjs <raiz do Pink> <pasta temporária>. Saída: uma linha JSON.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { EventEmitter } from "node:events";
import path from "node:path";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root, scratch] = process.argv.slice(2);
const home = path.join(scratch, "home");
const agentDir = path.join(scratch, "agent");
const pastaAgentes = path.join(agentDir, "agents");
const pastaPersonas = path.join(home, ".claude", "agents");
process.env.PINK_CODING_AGENT_DIR = agentDir;
process.env.USERPROFILE = home; // os.homedir() no Windows
process.env.HOME = home;
delete process.env.PINK_THOTH_MCP_NAME;
fs.mkdirSync(pastaAgentes, { recursive: true });
fs.mkdirSync(pastaPersonas, { recursive: true });

const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const PINK = "mcp__pink__pink_tarefa";
const out = {};

const escreveAgente = (arquivo, nome, descricao = "Descricao de teste.") =>
	fs.writeFileSync(path.join(pastaAgentes, arquivo), `---\nname: ${nome}\ndescription: ${descricao}\nmodel: claude/sonnet\n---\nCorpo de teste.\n`);
const escrevePersona = (arquivo, descricao = "Persona de teste.") =>
	fs.writeFileSync(path.join(pastaPersonas, arquivo), `---\nname: ${arquivo.replace(/\.md$/, "")}\ndescription: ${descricao}\n---\nCorpo.\n`);
const limpa = () => {
	for (const f of fs.readdirSync(pastaAgentes)) fs.rmSync(path.join(pastaAgentes, f), { force: true });
	for (const f of fs.readdirSync(pastaPersonas)) fs.rmSync(path.join(pastaPersonas, f), { force: true });
};
const setThoth = (on) => fs.writeFileSync(path.join(agentDir, "mcp.json"), JSON.stringify({ mcpServers: on ? { thoth: { command: "x" } } : {} }));
const logPath = path.join(agentDir, "agentes.log");
const agente = (extras) => ({ name: "Teste", command: "claude", model: "sonnet", args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", extras, fallback: [], source: "builtin", filePath: "teste.md", description: "" });
const extrasPink = { mcp: { pink: { command: "node", args: ["srv.mjs"] } }, instructions: "regras" };

// lança com o MCP do Pink e lê o --agents (o arquivo some quando a pasta temporária é apagada)
const lanca = (extras = extrasPink) => {
	const { scratch: s, args } = ext.claudeLaunch(agente(extras), undefined, false);
	const i = args.indexOf("--agents");
	const defs = i >= 0 ? JSON.parse(fs.readFileSync(args[i + 1], "utf8")) : null;
	if (s) fs.rmSync(s, { recursive: true, force: true });
	return { temAgents: i >= 0, defs, args };
};
const pulados = () => ext.definicoesClaude().pulados;

// ---- regras de roteamento no JSON gerado ----
limpa(); setThoth(true);
escreveAgente("revisor-x.md", "revisor-x", "Revisa codigo.");
escrevePersona("thoth-alfa.md", "Persona alfa.");
fs.writeFileSync(logPath, "");
const com = lanca();
out.regra1_agenteDoPink = { existe: Boolean(com.defs?.["revisor-x"]), prompt: com.defs?.["revisor-x"]?.prompt.includes('agente="revisor-x"'), tools: JSON.stringify(com.defs?.["revisor-x"]?.tools) };
out.regra2_personaComThoth = { chave: Boolean(com.defs?.["thoth-alfa"]), promptSemPrefixo: com.defs?.["thoth-alfa"]?.prompt.includes('agente="alfa"') && !com.defs?.["thoth-alfa"]?.prompt.includes('agente="thoth-alfa"') };
setThoth(false);
const desligado = lanca();
out.regra3_thothDesligado = { semThothStar: !Object.keys(desligado.defs ?? {}).some((k) => k.startsWith("thoth-")), pinkSeguem: Boolean(desligado.defs?.["revisor-x"]) };
setThoth(true);
// colisão: agente do Pink com o nome thoth-gama; a persona thoth-gama é pulada e o agente do Pink fica
escreveAgente("colisao.md", "thoth-gama", "Agente do Pink com nome de persona.");
escrevePersona("thoth-gama.md", "Persona gama.");
const colisao = ext.definicoesClaude();
out.regra4_colisao = { descricaoDoPink: colisao.defs.get("thoth-gama")?.description, pulou: colisao.pulados.some((l) => l.startsWith("thoth-gama:") && l.includes("já usado")) };
limpa();
// nome repetido e nomes fora do padrão (fixtures)
escreveAgente("dup1.md", "dup-nome");
escreveAgente("dup2.md", "dup-nome");
escreveAgente("acento.md", "Revisão");
escreveAgente("limite64.md", "a".repeat(64));
escreveAgente("limite65.md", "b".repeat(65));
escrevePersona("thoth-révisão.md", "Persona com acento.");
escrevePersona(`thoth-${"c".repeat(41)}.md`, "Persona slug no limite.");
escrevePersona(`thoth-${"d".repeat(42)}.md`, "Persona slug acima do limite.");
setThoth(true);
const nomes = ext.definicoesClaude();
out.nomes = {
	// duplicata exata: nenhuma das duas entra, as duas vão ao registro
	repetidoAmbosPulados: nomes.pulados.filter((l) => l.startsWith("dup-nome (")).length === 2 && !nomes.defs.has("dup-nome"),
	acentoPulado: nomes.pulados.some((l) => l.startsWith("Revisão:") && l.includes("fora do padrão")) && !nomes.defs.has("Revisão"),
	limite64Aceito: nomes.defs.has("a".repeat(64)),
	limite65Pulado: !nomes.defs.has("b".repeat(65)) && nomes.pulados.some((l) => l.startsWith("b".repeat(65) + ":")),
	personaAcentoPulada: !Array.from(nomes.defs.keys()).some((k) => k.includes("é")) && nomes.pulados.some((l) => l.includes("révisão") && l.includes("fora do padrão")),
	slugNoLimiteAceito: nomes.defs.has(`thoth-${"c".repeat(41)}`),
	slugAcimaPulado: !nomes.defs.has(`thoth-${"d".repeat(42)}`) && nomes.pulados.some((l) => l.startsWith(`thoth-${"d".repeat(42)}:`)),
};
// ambíguo por caixa/nome: alpha.md tem name "Beta"; outro.md tem name "ALPHA" (o segundo pula, o primeiro entra)
escreveAgente("alpha.md", "Beta");
escreveAgente("outro.md", "ALPHA");
const ambiguo = ext.definicoesClaude();
out.ambiguo = { betaEntra: ambiguo.defs.has("Beta"), alphaPulado: !ambiguo.defs.has("ALPHA") && ambiguo.pulados.some((l) => /^ALPHA \(.*outro\.md\):/.test(l)) };
// resolução pelo nome do arquivo sem .md: alpha.md resolve por "alpha"; o nome "ALPHA" de outro.md também casa, então é ambíguo
const agentesAmb = rot.listAgents(pastaAgentes);
const arquivoAlpha = agentesAmb.find((a) => path.basename(a.file) === "alpha.md"); // listAgents devolve o caminho completo em file
out.resolveArquivo = { semMd: rot.mesmoAgente(arquivoAlpha, "alpha"), caixa: rot.mesmoAgente(arquivoAlpha, "ALPHA"), quantos: rot.agentesQueResolvem(agentesAmb, "alpha").length };
const { scratch: sAmb } = ext.claudeLaunch(agente(extrasPink), undefined, false);
if (sAmb) fs.rmSync(sAmb, { recursive: true, force: true });
out.registroAmbiguo = /ALPHA \(.*outro\.md\):/.test(fs.readFileSync(logPath, "utf8"));
limpa();
// registro dos pulados: linhas com data ISO e a palavra pulado
const linhas = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean) : [];
const { scratch: s2 } = ext.claudeLaunch(agente(extrasPink), undefined, false);
if (s2) fs.rmSync(s2, { recursive: true, force: true });
const linhas2 = fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean);
out.registro = { linhasAposDois: linhas2.length, dataIso: linhas2.every((l) => /^\d{4}-\d{2}-\d{2}T/.test(l)), formato: linhas2.every((l) => l.includes("subagentes do claude: pulado: ")) };
limpa();

// ---- sem --agents: sem o MCP do Pink, ou sem nenhuma definição ----
escreveAgente("so-um.md", "so-um");
setThoth(false);
out.semMcpPink = { temAgents: lanca({ mcp: {}, instructions: "r" }).temAgents };
limpa(); setThoth(false);
out.semDefinicoes = { temAgents: lanca().temAgents };

// ---- pinkExtras: bloco Delegação só com o servidor do Pink; nota de skills ----
const comServidor = ext.pinkExtras({ server: { command: "node", args: ["srv.mjs"] } });
const semServidor = ext.pinkExtras({ mcp: {} });
out.delegacao = { comBloco: comServidor.instructions.includes("## Delegação") && comServidor.instructions.includes("agente=<nome do agente>"), semBloco: !semServidor.instructions.includes("## Delegação") };
const comSkills = ext.pinkExtras({ skills: [{ name: "skill-x", description: "Faz x.", path: "/p/SKILL.md" }] });
out.notaSkills = { bloco: comSkills.instructions.includes("## Skills do Pink") && comSkills.instructions.includes("leia o SKILL.md") };

// ---- rótulo padrão do subagente ----
const resultado = () => ({ messages: [], subagents: {}, usage: { input: 0, output: 0, cacheRead: 0, turns: 0 }, stderr: "", stopReason: "stop" });
const evento = (conteudo, parent) => ({ type: "assistant", message: { content: conteudo }, parent_tool_use_id: parent });
const direta = (id, input) => ({ type: "tool_use", id, name: PINK, input });
const resposta = (id, erro = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: erro, content: erro ? "falhou" : "ok" }] } });
const sem = () => {};
{
	const r = resultado();
	ext.applyClaudeEvent(evento([{ type: "tool_use", id: "rot1", name: "Agent", input: { description: "d", prompt: "p" } }]), r, sem);
	out.rotulo = { padrao: r.subagents.rot1?.agent };
}

// ---- painel: 6 cenários ----
const painel = {};
{
	const r = resultado();
	ext.applyClaudeEvent(evento([direta("p1", { agente: "revisor-x", tarefa: "t" })]), r, sem);
	painel.p1_nomeDoAgente = { agente: r.subagents.p1?.agent, direto: r.subagents.p1?.direto === true, estado: r.subagents.p1?.state };
	ext.applyClaudeEvent(evento([direta("p2", { tarefa: "t" })]), r, sem);
	painel.p2_semAgenteVaiComoPink = { agente: r.subagents.p2?.agente ?? r.subagents.p2?.agent, direto: r.subagents.p2?.direto === true };
	ext.applyClaudeEvent(resposta("p1"), r, sem);
	painel.p3_okFechaSoEsse = { p1: r.subagents.p1?.state, p2: r.subagents.p2?.state };
	ext.applyClaudeEvent(resposta("p2", true), r, sem);
	painel.p4_erroPorId = { p1: r.subagents.p1?.state, p2: r.subagents.p2?.state };
	// p5: pink_tarefa dentro de um Agent aberto (mesma mensagem e com parent) não vira linha nova
	const r5 = resultado();
	// direta no turno principal (sem parent) aparece mesmo com o Agent em segundo plano aberto na mesma mensagem
	ext.applyClaudeEvent(evento([{ type: "tool_use", id: "w5", name: "Agent", input: { subagent_type: "revisor-x", description: "d" } }, direta("p5", { agente: "revisor-x", tarefa: "t" })]), r5, sem);
	// com parent de um Agent aberto, não aparece (não duplica dentro do Agent)
	ext.applyClaudeEvent(evento([direta("p5b", { agente: "revisor-x", tarefa: "t" })], "w5"), r5, sem);
	painel.p5_semDuplicarNoAgente = { chaves: Object.keys(r5.subagents).sort().join(","), wrapper: r5.subagents.w5?.wrapper === true, comParentAbertoNaoAparece: !r5.subagents.p5b };
	// p6: processo fecha com a chamada direta aberta: ✗ e a pasta temporária apagada
	const filhos = [];
	const fakeSpawn = (command, args) => {
		const child = new EventEmitter();
		child.exitCode = null; child.killed = false; child.args = args; child.writes = [];
		child.stdin = { write: (x) => child.writes.push(x), end: () => {} };
		child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
		child.stderr = new EventEmitter();
		child.kill = () => { child.killed = true; child.exitCode = 0; child.emit("close", 0); };
		filhos.push(child);
		return child;
	};
	limpa(); setThoth(false);
	escreveAgente("revisor-x.md", "revisor-x");
	const agent = agente(extrasPink);
	const resume = {};
	const conn = ext.openClaude(agent, scratch, fakeSpawn, resume);
	const filho = filhos[0];
	const dirMcp = path.dirname(filho.args[filho.args.indexOf("--mcp-config") + 1]);
	const r6 = resultado();
	conn.turn = { result: r6, emit: sem, done: sem };
	ext.applyClaudeEvent(evento([direta("p6", { agente: "revisor-x", tarefa: "t" })]), r6, sem);
	filho.exitCode = 1;
	filho.emit("close", 1);
	painel.p6_fechamentoDoProcesso = { estado: r6.subagents.p6?.state, temFim: Boolean(r6.subagents.p6?.end), pastaApagada: !fs.existsSync(dirMcp) };
	limpa();
}
out.painel = painel;

process.stdout.write(`${JSON.stringify(out)}\n`);
