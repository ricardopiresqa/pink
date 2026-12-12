// edita (extensions/pink-mcp-server.mjs): a flag edita de pink_tarefa e a montagem do claude. Sem PTY, sem claude real:
// claude/codex/opencode falsos entram no PATH (findCli só olha se o arquivo existe) e o processo (start) é injetado.
// Uso: node edita_claude_driver.mjs <raiz do Pink> <pasta temporária>. Imprime uma linha JSON.
import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [root, scratch] = process.argv.slice(2);
delete process.env.PINK_MCP_DEPTH;
delete process.env.PINK_SUBAGENT;
delete process.env.PINK_MUX_CHILD;
delete process.env.PINK_THOTH_MCP_NAME;

const bin = path.join(scratch, "bin");
mkdirSync(bin, { recursive: true });
for (const nome of ["claude.exe", "codex.exe", "opencode.exe"]) writeFileSync(path.join(bin, nome), "");
process.env.PATH = bin;

const srvFile = path.join(root, "extensions", "pink-mcp-server.mjs");
const srv = await import(pathToFileURL(srvFile).href);
const out = {};

// processo falso: registra o comando; "falhas" primeiras tentativas caem com cota antes de qualquer saída
const chamadas = [];
let falhas = 0;
const start = (command, args) => {
	chamadas.push({ command: path.basename(command), args: [...args] });
	const child = new EventEmitter();
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	child.stdin = { on() {}, end() {} };
	child.kill = () => child.emit("close", null);
	setImmediate(() => {
		if (falhas > 0) { falhas--; child.stderr.emit("data", "rate limit: quota exceeded"); child.emit("close", 1); }
		else { child.stdout.emit("data", "ok"); child.emit("close", 0); }
	});
	return child;
};
const agente = (model, fallback = []) => ({ model, fallback, body: "", skills: [] });
const rodar = async (model, edita, fallback = []) => {
	chamadas.length = 0;
	const r = await srv.runPink("tarefa de teste", scratch, start, agente(model, fallback), edita);
	return { r, calls: chamadas.map((c) => ({ command: c.command, args: c.args })) };
};
const TRES = ["mcp__thoth__thoth_triage", "mcp__thoth__thoth_whoami", "mcp__thoth__thoth_project_brief"];

// 1) claude sem edita: --allowedTools com exatamente as três ferramentas e sem --permission-mode
{
	const { calls } = await rodar("claude/sonnet", false);
	const a = calls[0].args;
	const i = a.indexOf("--allowedTools");
	out.semEdita = { chamadas: calls.length, temPermissao: a.includes("--permission-mode"), allowedExatas: i >= 0 && JSON.stringify(a.slice(i + 1)) === JSON.stringify(TRES) };
}

// 2) claude com edita true: --permission-mode acceptEdits antes de --disallowedTools, --allowedTools por último
{
	const { calls } = await rodar("claude/sonnet", true);
	const a = calls[0].args;
	const p = a.indexOf("--permission-mode");
	const d = a.indexOf("--disallowedTools");
	const i = a.indexOf("--allowedTools");
	out.comEdita = {
		acceptEdits: p >= 0 && a[p + 1] === "acceptEdits",
		ordem: p >= 0 && p < d && d < i,
		allowedUltimo: i >= 0 && i + 1 + TRES.length === a.length && JSON.stringify(a.slice(i + 1)) === JSON.stringify(TRES),
		disallowedPink: a[d + 1] === "mcp__pink__pink_tarefa",
	};
}

// 3) nenhuma ferramenta com * nem fora da lista (nas duas formas)
{
	const semEdita = (await rodar("claude/sonnet", false)).calls[0].args;
	const comEdita = (await rodar("claude/sonnet", true)).calls[0].args;
	const todos = [...semEdita, ...comEdita];
	const i = semEdita.indexOf("--allowedTools");
	out.curinga = {
		asterisco: todos.some((x) => x.includes("*")),
		foraDaLista: semEdita.slice(i + 1).some((x) => !TRES.includes(x)),
	};
}

// 4) nome inválido do servidor Thoth (PINK_THOTH_MCP_NAME) recusa o claude e a reserva segue
{
	const resultados = {};
	for (const [chave, valor] of [["espaco", "a b"], ["asterisco", "*"], ["parenteses", "x(*)"]]) {
		process.env.PINK_THOTH_MCP_NAME = valor;
		chamadas.length = 0;
		const r = await srv.runPink("tarefa", scratch, start, agente("claude/sonnet", ["codex/gpt-5"]), true);
		resultados[chave] = { claudeNaoRodou: !chamadas.some((c) => c.command === "claude.exe"), reservaRodou: chamadas.length === 1 && chamadas[0].command === "codex.exe", erroFinal: Boolean(r.error) };
	}
	delete process.env.PINK_THOTH_MCP_NAME;
	out.nomeInvalido = resultados;
	// nome válido personalizado entra nas ferramentas, com o mesmo formato
	process.env.PINK_THOTH_MCP_NAME = "meu-thoth";
	const { calls } = await rodar("claude/sonnet", false);
	delete process.env.PINK_THOTH_MCP_NAME;
	const a = calls[0].args;
	const i = a.indexOf("--allowedTools");
	out.nomeValido = { allowed: JSON.stringify(a.slice(i + 1)) === JSON.stringify(["mcp__meu-thoth__thoth_triage", "mcp__meu-thoth__thoth_whoami", "mcp__meu-thoth__thoth_project_brief"]) };
}

// 4b) o padrão TOOL_NAME_OK: aceita os nomes da lista e recusa espaço, * e parênteses
{
	const m = /const TOOL_NAME_OK = (\/.*\/);/.exec(readFileSync(srvFile, "utf8"));
	const re = new Function(`return ${m[1]}`)();
	out.regex = { aceita: re.test("mcp__thoth__thoth_triage") && re.test("mcp__thoth__thoth_project_brief"), recusa: !re.test("a b") && !re.test("*") && !re.test("mcp__x(*)") };
}

// 5) edita: só true literal liga a edição (handle repassa args.edita === true)
{
	const dirA = path.join(scratch, "agentes");
	mkdirSync(dirA, { recursive: true });
	writeFileSync(path.join(dirA, "a.md"), "---\nname: a\ndescription: teste\nmodel: claude/sonnet\n---\nCorpo.\n");
	const vistos = [];
	const run = async (tarefa, cwd, s, agent, edita) => { vistos.push(edita); return { text: "ok", error: false }; };
	const valores = [true, "sim", 1, "true", undefined, false];
	for (const v of valores) {
		const args = { tarefa: "x", agente: "a" };
		if (v !== undefined) args.edita = v;
		await srv.handle({ method: "tools/call", params: { name: "pink_tarefa", arguments: args } }, run, null, () => srv.listAgents(dirA), false);
	}
	out.edita = { valores: vistos, soTrueLiga: JSON.stringify(vistos) === JSON.stringify([true, false, false, false, false, false]) };
}

// 6) codex e opencode não mudam com edita
{
	const cod0 = (await rodar("codex/gpt-5", false)).calls[0];
	const cod1 = (await rodar("codex/gpt-5", true)).calls[0];
	const op0 = (await rodar("opencode/modelo", false)).calls[0];
	const op1 = (await rodar("opencode/modelo", true)).calls[0];
	out.outrosCli = { codexIgual: JSON.stringify(cod0) === JSON.stringify(cod1), opencodeIgual: JSON.stringify(op0) === JSON.stringify(op1), codexSemFlag: !cod1.args.includes("--permission-mode"), opencodeSemFlag: !op1.args.includes("--permission-mode"), codexSemEdita: cod0.args.join(" "), codexComEdita: cod1.args.join(" ") };
}

// 8) a reserva repassa edita em todas as tentativas (duas primeiras caem com cota, a terceira roda no codex)
{
	falhas = 2;
	const com = await rodar("claude/a", true, ["claude/b", "codex/c"]);
	falhas = 2;
	const sem = await rodar("claude/a", false, ["claude/b", "codex/c"]);
	const flagEm = (calls) => calls.filter((c) => c.command === "claude.exe").map((c) => c.args.includes("acceptEdits"));
	out.reserva = {
		tentativas: com.calls.map((c) => c.command),
		comEditaEmTodas: JSON.stringify(flagEm(com.calls)) === JSON.stringify([true, true]),
		semEditaEmTodas: JSON.stringify(flagEm(sem.calls)) === JSON.stringify([false, false]),
		terminou: !com.r.error,
	};
}

// 9) Pink nativo: não leva --tools (nem com nem sem edita: quebrava memória, subagentes e MCPs); a ressalva diz que edita não é imposto
{
	const semR = await rodar("provedor/modelo", false);
	const comR = await rodar("provedor/modelo", true);
	const PINK_RES = "O Pink nativo não impõe a flag edita";
	out.nativo = { semTools: !semR.calls[0].args.includes("--tools"), comTools: !comR.calls[0].args.includes("--tools"), ressalvaSem: semR.r.text.includes(PINK_RES), ressalvaCom: comR.r.text.includes(PINK_RES) };
	falhas = 1;
	const rr = await rodar("claude/a", true, ["provedor/modelo"]);
	out.nativo.ressalvaReserva = rr.r.text.includes(PINK_RES);
}

// 10) opencode: a ressalva "não impõe a flag edita" aparece em todo caso, inclusive quando ele entra pela reserva
{
	const r0 = (await rodar("opencode/modelo", false)).r;
	const r1 = (await rodar("opencode/modelo", true)).r;
	falhas = 1;
	const rr = (await rodar("claude/a", true, ["opencode/m"])).r;
	out.ressalvaOpencode = { semEdita: r0.text.includes("não impõe a flag edita"), comEdita: r1.text.includes("não impõe a flag edita"), reserva: rr.text.includes("não impõe a flag edita") };
}

process.stdout.write(`${JSON.stringify(out)}\n`);
