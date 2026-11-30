const __keep = setInterval(() => {}, 1000); // remoteDb usa filho unref: sem timer ativo a consulta some
// Agentes com modelo opencode/… (Pink, card 1dfwh7kh4bu): asOpencode (com e sem opencode no PATH, reserva lida do arquivo,
// modelo que não é opencode) e a cadeia de runExternal com um servidor ACP falso (tests/fake_acp.mjs).
// Pasta temporária e PINK_CODING_AGENT_DIR isolado. Uso: node reserva_opencode_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "reserva-oc-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const out = {};

// PATH falso: uma pasta com o opencode (e o .cmd, para o Windows); outra vazia
const bin = path.join(scratch, "bin");
const empty = path.join(scratch, "vazio");
fs.mkdirSync(bin, { recursive: true });
fs.mkdirSync(empty, { recursive: true });
fs.writeFileSync(path.join(bin, "opencode"), "");
fs.writeFileSync(path.join(bin, "opencode.cmd"), "");
const envBin = { PATH: bin, PATHEXT: ".COM;.EXE;.BAT;.CMD" };
const envEmpty = { PATH: empty, PATHEXT: ".COM;.EXE;.BAT;.CMD" };

// arquivo de agente com a linha de reserva
const agentFile = path.join(scratch, "teste.md");
fs.writeFileSync(agentFile, "---\nname: Teste\nmodel: opencode/nao-existe-free\nfallback: opencode/big-pickle, anthropic/claude-haiku-4-5\n---\nResponda só OK.\n", "utf8");
const agent = (over = {}) => ({ name: "Teste", description: "d", systemPrompt: "Responda só OK.", filePath: agentFile, model: "opencode/nao-existe-free", ...over });

// ---- asOpencode
{
	const r = ext.asOpencode(agent(), envBin);
	out.comOpencode = r ? { external: r.external, args: r.args, model: r.model, fallback: r.fallback, instructions: r.extras?.instructions, command: Boolean(r.command) } : null;
}
out.semOpencode = ext.asOpencode(agent(), envEmpty) ?? null;
out.modeloNaoOpencode = ext.asOpencode(agent({ model: "anthropic/claude-haiku-4-5" }), envBin) ?? null;
out.jaExterno = ext.asOpencode(agent({ external: "acp" }), envBin) ?? null;
out.semLinhaReserva = (() => {
	const f = path.join(scratch, "sem.md");
	fs.writeFileSync(f, "---\nname: Sem\nmodel: opencode/x-y\n---\ncorpo\n", "utf8");
	return ext.asOpencode(agent({ filePath: f, model: "opencode/x-y" }), envBin)?.fallback ?? null;
})();

// ---- cadeia do runExternal com o ACP falso
const fake = path.join(root, "tests", "fake_acp.mjs");
const startWith = (bad) => (command, args, opts) => spawn(process.execPath, [fake], { ...opts, env: { ...process.env, FAKE_ACP_BAD: bad, FAKE_ACP_START: "opencode/big-pickle" } });
const newResult = () => ({ messages: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 }, stopReason: undefined, errorMessage: undefined, model: undefined, stderr: "" });
const acpAgent = (model, fallback) => ({ name: "Teste", description: "d", systemPrompt: "", source: "builtin", filePath: agentFile, external: "acp", command: "opencode", args: ["acp"], model, fallback, extras: { mcp: {}, instructions: "" } });
const texts = (result) => result.messages.flatMap((m) => (m.content ?? []).filter((p) => p.type === "text").map((p) => p.text));

// A: o primeiro falha, o segundo responde
{
	const a = acpAgent("opencode/falha", ["opencode/big-pickle"]);
	const result = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, result, () => {}, startWith("opencode/falha"), () => undefined);
	out.cadeiaA = { stopReason: result.stopReason ?? null, model: result.model, agentModel: a.model, agentFallback: a.fallback, notice: texts(result).some((t) => t.includes("opencode/falha falhou") && t.includes("seguindo na reserva opencode/big-pickle")), answer: texts(result).some((t) => t.includes("OK de opencode/big-pickle")) };
}
// B: os dois falham: erro, e o modelo do agente não muda
{
	const a = acpAgent("opencode/falha", ["opencode/falha2"]);
	const result = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, result, () => {}, startWith("opencode/falha,opencode/falha2"), () => undefined);
	out.cadeiaB = { stopReason: result.stopReason ?? null, hasError: Boolean(result.errorMessage), agentModel: a.model, notice: texts(result).some((t) => t.includes("seguindo na reserva opencode/falha2")) };
}

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
clearInterval(__keep);
