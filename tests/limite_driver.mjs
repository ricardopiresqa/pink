const __keep = setInterval(() => {}, 1000); // remoteDb usa filho unref: sem timer ativo a consulta some\n// Limite grátis do opencode (Pink, card 1dfwh7kh4bu): limitError lê provider.free-limit no banco do opencode (node:sqlite
// falso, pasta temporária) e, sem erro no banco, o aviso curto no texto; e a cadeia do runExternal troca para a reserva.
// Uso: node limite_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "limite-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const xdg = path.join(scratch, "xdg");
fs.mkdirSync(path.join(xdg, "opencode"), { recursive: true });
process.env.XDG_DATA_HOME = xdg; // o banco padrão do opencode (opencodeDbFile) é este
const dbFile = path.join(xdg, "opencode", "opencode.db");
process.env.FAKE_ACP_DB = dbFile;
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const { DatabaseSync } = await import("node:sqlite");
const out = {};
const NOW = Date.now();

// ---- banco falso com session_message (data JSON com o erro do provedor)
const db = new DatabaseSync(path.join(scratch, "unit.db"));
db.exec("CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)");
const put = (id, sid, seq, when, data) => db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(id, sid, seq, "assistant", when, when, JSON.stringify(data));
put("m1", "s-novo", 1, NOW + 1000, { error: { type: "provider.free-limit", message: "Free usage limit reached" } });
put("m2", "s-velho", 1, NOW - 600000, { error: { type: "provider.free-limit", message: "Free usage limit reached (antigo)" } });
db.close();
const unitDb = path.join(scratch, "unit.db");
const result = (messages = [], stopReason = "stop") => ({ messages, stopReason, errorMessage: undefined, usage: {} });
const assist = (text) => ({ role: "assistant", content: [{ type: "text", text }] });

// U1: erro fresco no banco → a mensagem do provedor
out.u1 = await ext.limitError(result([assist("OK")]), "s-novo", NOW, unitDb);
// U2: erro antigo, antes do início da tentativa → nada
out.u2 = await ext.limitError(result([assist("OK")]), "s-velho", NOW, unitDb) ?? null;
// U3: texto longo que cita "rate limit" (trabalho, não aviso) → nada
out.u3 = await ext.limitError(result([assist(`${"x".repeat(20)} rate limit ${"y".repeat(420)}`)]), "s-sem", NOW, path.join(scratch, "nao.db")) ?? null;
// U4: texto curto com o aviso, sem banco → o próprio texto
out.u4 = await ext.limitError(result([assist("Free usage limit reached")]), undefined, NOW, path.join(scratch, "nao.db"));

// ---- cadeia do runExternal com o servidor ACP falso
const fake = path.join(root, "tests", "fake_acp.mjs");
const startFake = (command, args, opts) => spawn(process.execPath, [fake], { ...opts, env: { ...process.env } });
const newResult = () => ({ messages: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 }, stopReason: undefined, errorMessage: undefined, model: undefined, stderr: "" });
const acpAgent = (model, fallback) => ({ name: "Teste", description: "d", systemPrompt: "", source: "builtin", filePath: path.join(scratch, "x.md"), external: "acp", command: "opencode", args: ["acp"], model, fallback, extras: { mcp: {}, instructions: "" } });
const texts = (r) => r.messages.flatMap((m) => (m.content ?? []).filter((p) => p.type === "text").map((p) => p.text));
const reset = () => {
	delete process.env.FAKE_ACP_LIMIT;
	delete process.env.FAKE_ACP_TEXT_MODEL;
	delete process.env.FAKE_ACP_TEXT;
	fs.rmSync(dbFile, { force: true }); // cada cenário parte de um banco vazio
	const d = new DatabaseSync(dbFile);
	d.exec("CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)");
	d.close();
};

// C1: erro de limite gravado pelo opencode no banco → troca para a reserva
reset();
process.env.FAKE_ACP_LIMIT = "opencode/falso-free";
{
	const a = acpAgent("opencode/falso-free", ["opencode/big-pickle"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => undefined);
	out.c1 = { stopReason: r.stopReason ?? null, model: r.model, agentModel: a.model, notice: texts(r).some((t) => t.includes("opencode/falso-free falhou (Free usage limit reached) → seguindo na reserva opencode/big-pickle")), answer: texts(r).some((t) => t.includes("OK de opencode/big-pickle")) };
}

// C2: aviso curto no texto da resposta (sem erro no banco) → troca
reset();
process.env.FAKE_ACP_TEXT_MODEL = "opencode/falso-txt";
process.env.FAKE_ACP_TEXT = "Free usage limit reached for today";
{
	const a = acpAgent("opencode/falso-txt", ["opencode/big-pickle"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => undefined);
	out.c2 = { stopReason: r.stopReason ?? null, model: r.model, agentModel: a.model };
}

// C3: texto longo que cita "rate limit" → não troca: a resposta fica com o modelo que deu
reset();
process.env.FAKE_ACP_TEXT_MODEL = "opencode/falso-longo";
process.env.FAKE_ACP_TEXT = `Relatório: ${"x".repeat(20)} rate limit ${"y".repeat(420)}`;
{
	const a = acpAgent("opencode/falso-longo", ["opencode/big-pickle"]);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => undefined);
	out.c3 = { stopReason: r.stopReason ?? null, model: r.model, agentModel: a.model };
}

// C4: limite sem reserva: o erro fica e o modelo do agente não muda
reset();
process.env.FAKE_ACP_LIMIT = "opencode/falso-free";
{
	const a = acpAgent("opencode/falso-free", []);
	const r = newResult();
	await ext.runExternal(a, "oi", scratch, undefined, r, () => {}, startFake, () => undefined);
	out.c4 = { stopReason: r.stopReason ?? null, hasLimitError: String(r.errorMessage ?? "").includes("Free usage limit reached"), agentModel: a.model };
}

process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
