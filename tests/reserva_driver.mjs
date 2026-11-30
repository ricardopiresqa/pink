// Modelo reserva (1.0.42, card 1dfwh7kh4bu): lista do agente e do Pink principal, falha de resposta, troca de modelo.
// Uso: node reserva_driver.mjs <extensions dir>. PINK_CODING_AGENT_DIR em pasta temporária. Dependências por equipe_hooks.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const dir = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "reserva-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
delete process.env.PINK_SUBAGENT_AGENT;
const eq = await import(pathToFileURL(path.join(dir, "pink-equipe.ts")).href);
const out = {};

// 1. fallback no cabeçalho
out.parsedFallback = eq.parseAgentFile('---\nname: "A"\nmodel: "p/x"\nfallback: "a/b, c/d"\n---\ncorpo\n').fallback;
const qa = eq.saveOwnAgent({ name: "QA", purpose: "testa", model: "p/x" }).agent;
out.listEmpty = eq.listOwnAgents().find((a) => a.slug === "qa").fallback;
eq.setField(qa.file, "fallback", "a/b, c/d");
out.listFallback = eq.listOwnAgents().find((a) => a.slug === "qa").fallback;
eq.setField(qa.file, "fallback", "z/q");
out.setFieldReplace = fs.readFileSync(qa.file, "utf8").match(/^fallback: .*$/m)?.[0];
out.setFieldCount = (fs.readFileSync(qa.file, "utf8").match(/^fallback:/gm) ?? []).length;
// fallback ausente no cabeçalho: setField acrescenta
const semFb = eq.saveOwnAgent({ name: "Sem", purpose: "x", model: "p/x" }).agent;
eq.setField(semFb.file, "fallback", "k/l");
out.setFieldAdds = fs.readFileSync(semFb.file, "utf8").includes('fallback: "k/l"');

// 2. reserva do Pink principal
const reserve = eq.reserveFile();
out.reserveFileName = path.basename(reserve);
out.readMissing = eq.readMainReserve(reserve);
fs.mkdirSync(path.dirname(reserve), { recursive: true });
fs.writeFileSync(reserve, "{não é json", "utf8");
out.readBad = eq.readMainReserve(reserve);
fs.writeFileSync(reserve, JSON.stringify({ principal: ["p/m1", "semBarra", 3, "p/m2"] }), "utf8");
out.readFiltered = eq.readMainReserve(reserve);
eq.saveMainReserve(["p/m1", "p/m2"], reserve);
out.saved = JSON.parse(fs.readFileSync(reserve, "utf8"));
out.savedTmpLeft = fs.readdirSync(path.dirname(reserve)).some((n) => n.endsWith(".tmp"));

// 3. nextFallback e failedEntry
out.next = eq.nextFallback(["a/b", "c/d"], ["a/b"]);
out.nextNone = eq.nextFallback(["a/b"], ["a/b"]) ?? null;
const errCtx = (message, stop = "error") => ({
	contextMessages: [{ role: "user" }, { role: "assistant", stopReason: stop, errorMessage: message }],
	contextEntries: [{ sourceEntry: { id: "e1" }, messages: [{ role: "user" }] }, { sourceEntry: { id: "e2" }, messages: [{ role: "assistant", stopReason: "error" }] }],
});
out.failed = eq.failedEntry(errCtx("rate limit exceeded"));
out.failedOverflow = eq.failedEntry(errCtx("prompt is too long: maximum context"));
out.failedNotError = eq.failedEntry(errCtx("x", "stop")) ?? null;

// 4. agent_before_settle e before_agent_start (pink falso)
const handlers = {};
const commands = {};
const setCalls = [];
const flags = { failSet: false };
const pink = new Proxy({}, { get: (_t, key) => (key === "on" ? (name, fn) => { (handlers[name] ??= []).push(fn); } : key === "registerCommand" ? (name, spec) => { commands[name] = spec; } : key === "setModel" ? async (target) => { setCalls.push(`${target.provider}/${target.id}`); return target.id === "m1" && flags.failSet ? false : true; } : () => undefined) });
// cada caso é um pedido novo: todos os ouvintes de before_agent_start (o Pink chama todos, como no pi)
const newRequest = () => handlers.before_agent_start.forEach((fn) => fn({ messageType: "user" }, ctx()));
const settleHandler = (event, c) => handlers.agent_before_settle[0](event, c);
eq.default(pink);
const models = [{ provider: "p", id: "x" }, { provider: "p", id: "m1" }, { provider: "p", id: "m2" }];
const ctx = (extra = {}) => ({ model: { provider: "a", id: "x" }, modelRegistry: { getAvailable: () => models, find: (p, id) => models.find((m) => m.provider === p && m.id === id) }, ui: { notify: () => {} }, ...extra });
const settle = (outcome, context) => settleHandler({ outcome, context }, ctx());
const withReserve = (list) => eq.saveMainReserve(list, reserve);

withReserve(["p/m1", "p/m2"]);
newRequest();
setCalls.length = 0;
out.settleOk = (await settle("ok", errCtx("rate limit"))) ?? null;
const r1 = await settle("error", errCtx("rate limit exceeded"));
out.settleFirst = { entries: r1?.entries ?? null, cont: r1?.continue ?? null, set: setCalls.slice() };

// setModel recusado (sem login) pula para o próximo
newRequest();
setCalls.length = 0;
flags.failSet = true;
const r2 = await settle("error", errCtx("rate limit exceeded"));
out.settleSkipsRefused = { target: r2?.entries?.[0]?.targetId ?? null, set: setCalls.slice() };
flags.failSet = false;

// modelo inexistente pula
withReserve(["p/fantasma", "p/m2"]);
newRequest();
setCalls.length = 0;
const r3 = await settle("error", errCtx("rate limit exceeded"));
out.settleSkipsMissing = { set: setCalls.slice(), cont: r3?.continue ?? null, target: r3?.entries?.[0]?.targetId ?? null };

// lista vazia: nada a tentar
withReserve([]);
newRequest();
out.settleEmpty = (await settle("error", errCtx("rate limit exceeded"))) ?? null;

// o mesmo modelo não se repete no mesmo pedido; a mensagem do usuário zera a lista de tentados
withReserve(["p/m1", "p/m2"]);
newRequest();
setCalls.length = 0;
await settle("error", errCtx("rate limit exceeded")); // tenta m1
await settle("error", errCtx("rate limit exceeded")); // m1 já tentado: vai para m2
const sameRequest = setCalls.slice();
newRequest();
setCalls.length = 0;
await settle("error", errCtx("rate limit exceeded")); // pedido novo: m1 volta a ser o primeiro
out.resetPerRequest = { sameRequest, afterUser: setCalls.slice() };

// membro: a lista do próprio agente vale, nome sem diferenciar maiúsculas; sem lista própria → principal
withReserve(["p/m2"]);
newRequest();
// a lista dos agentes tem cache de 2 s (own()): espera passar para o arquivo editado valer
const waitCache = () => new Promise((resolve) => setTimeout(resolve, 2100));
process.env.PINK_SUBAGENT_AGENT = "QA";
eq.setField(qa.file, "fallback", "p/m1");
await waitCache();
setCalls.length = 0;
await settle("error", errCtx("rate limit exceeded"));
out.memberOwnList = setCalls.slice();
delete process.env.PINK_SUBAGENT_AGENT;
newRequest();
eq.setField(semFb.file, "fallback", "");
process.env.PINK_SUBAGENT_AGENT = "Sem";
withReserve(["p/m2"]);
await waitCache();
setCalls.length = 0;
await settle("error", errCtx("rate limit exceeded"));
out.memberNoListUsesMain = setCalls.slice();
delete process.env.PINK_SUBAGENT_AGENT;

// /reserva: escolhe um a um, "Sem reserva" limpa, exclui o modelo do próprio agente (não aplicável aqui)
const script = ["p/m1", "p/m2"];
const uiSelect = async (_title, options) => {
	const want = script.length ? script.shift() : "DONE";
	if (want === "DONE") return options.find((o) => o.startsWith("✓"));
	if (want === "NONE") return options.find((o) => o.startsWith("✗"));
	return want;
};
const saved = [];
let notes = [];
await commands.reserva.handler("", { ...ctx(), ui: { select: uiSelect, notify: (m) => notes.push(m) } });
out.reservaSaved = eq.readMainReserve(reserve);
script.push("NONE");
await commands.reserva.handler("", { ...ctx(), ui: { select: uiSelect, notify: () => {} } });
out.reservaCleared = eq.readMainReserve(reserve);
void saved;

process.stdout.write(JSON.stringify(out) + "\n");
