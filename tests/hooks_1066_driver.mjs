// Hooks do Pink (extensions/pink-hooks.ts) nos eventos novos de 1.0.66: UserPromptSubmit, PreCompact, Notification,
// SubagentStop, mais fail-open e timeout. Hooks são scripts reais (node) que gravam o stdin em <base>/log/<tag>.jsonl.
// Uso: node hooks_1066_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
const hk = await import(pathToFileURL(path.join(root, "extensions", "pink-hooks.ts")).href);
const out = {};
const LOG = path.join(base, "log");
const agentDir = path.join(base, "agent");
const projDir = path.join(base, "proj");
fs.mkdirSync(agentDir, { recursive: true });
fs.mkdirSync(projDir, { recursive: true });

// script de hook: grava o stdin e sai conforme o modo
const script = path.join(base, "hook.mjs");
fs.writeFileSync(script, `
import fs from "node:fs";
const [mode, tag] = process.argv.slice(2);
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", async () => {
	fs.mkdirSync(${JSON.stringify(LOG)}, { recursive: true });
	fs.appendFileSync(${JSON.stringify(LOG)} + "/" + tag + ".jsonl", input.trim() + "\\n");
	if (mode === "sleep") await new Promise((r) => setTimeout(r, 6000));
	if (mode === "block2") { process.stderr.write("motivo-exit2\\n"); process.exit(2); }
	if (mode === "blockjson") { process.stdout.write(JSON.stringify({ decision: "block", reason: "motivo-json" })); process.exit(0); }
	if (mode === "plaintext") { process.stdout.write("block"); process.exit(0); }
	if (mode === "fail") { process.stderr.write("quebrou\\n"); process.exit(1); }
	process.exit(0);
});
`);
const cmd = (mode, tag) => `node "${script}" ${mode} ${tag}`;
const logOf = (tag) => {
	const file = path.join(LOG, `${tag}.jsonl`);
	if (!fs.existsSync(file)) return null;
	return fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
};
const calls = (tag) => logOf(tag)?.length ?? 0;
const writeHooks = (obj) => fs.writeFileSync(path.join(agentDir, "hooks.json"), JSON.stringify(obj));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// pink falso: registra os handlers por nome
function mkPink() {
	const handlers = {};
	const commands = {};
	const pink = {
		on: (name, fn) => (handlers[name] ??= []).push(fn),
		events: { on: () => {} },
		registerCommand: (name, spec) => (commands[name] = spec),
	};
	return { pink, handlers, commands };
}
const notes = [];
const ctx = {
	cwd: projDir,
	hasUI: true,
	isProjectTrusted: () => false,
	sessionManager: { getSessionId: () => "sess-123" },
	ui: { notify: (text, level) => notes.push({ text, level }) },
};
const notesText = () => notes.map((n) => n.text).join("\n");
const setup = (deps = {}) => {
	const p = mkPink();
	hk.hooksExtension(p.pink, { env: { PINK_CODING_AGENT_DIR: agentDir, ...(deps.env ?? {}) }, ...(deps.run ? { run: deps.run } : {}) });
	return p;
};
const reset = () => {
	fs.rmSync(LOG, { recursive: true, force: true });
	notes.length = 0;
};

// 1. eventos registrados
out.h1_events = hk.EVENTS;

// 2. UserPromptSubmit com exit 2 bloqueia e recebe o payload certo
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("block2", "ups-block") }] }] });
{
	const { handlers } = setup();
	out.h2_result = (await handlers.input[0]({ source: "user", text: "oi, tudo bem?" }, ctx))?.action ?? null;
	out.h2_payload = logOf("ups-block")?.[0] ?? null;
	out.h2_note = notesText().includes("Mensagem bloqueada por hook: motivo-exit2");
}

// 3. decision block no stdout (exit 0) também bloqueia
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("blockjson", "ups-json") }] }] });
{
	const { handlers } = setup();
	out.h3_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx))?.action ?? null;
}

// 4. saída que não é 2 nem decision block não bloqueia; falha (exit 1) também não
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("plaintext", "ups-plain") }] }] });
{
	const { handlers } = setup();
	out.h4_plaintext_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx)) ?? null;
}
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("fail", "ups-fail") }] }] });
{
	const { handlers } = setup();
	out.h4_fail_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx)) ?? null;
	out.h4_fail_note = notesText().includes("falhou");
}

// 5. comando "/..." e mensagem de extensão não passam pelo hook; texto comum passa (controle)
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("ok", "ups-ok") }] }] });
{
	const { handlers } = setup();
	await handlers.input[0]({ source: "user", text: "/goal status" }, ctx);
	await handlers.input[0]({ source: "extension", text: "mensagem interna" }, ctx);
	out.h5_calls_for_command_and_extension = calls("ups-ok");
	await handlers.input[0]({ source: "user", text: "texto normal" }, ctx);
	out.h5_calls_for_plain_text = calls("ups-ok");
}

// 6. timeout do UserPromptSubmit: para, avisa e não bloqueia
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("sleep", "ups-slow"), timeout: 1 }] }] });
{
	const { handlers } = setup();
	const t0 = Date.now();
	out.h6_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx)) ?? null;
	out.h6_elapsed_ms = Date.now() - t0;
	out.h6_note = notesText().includes("passou de 1 s e foi parado");
}

// 7. PreCompact: payload com trigger e instruções; não bloqueia; matcher filtra
reset();
writeHooks({
	PreCompact: [
		{ hooks: [{ type: "command", command: cmd("block2", "pc-any") }] },
		{ matcher: "auto", hooks: [{ type: "command", command: cmd("ok", "pc-auto") }] },
	],
});
{
	const { handlers } = setup();
	const res = await handlers.session_before_compact[0]({ reason: "manual", customInstructions: "foque no teste" }, ctx);
	out.h7_result = res ?? null;
	out.h7_payload = logOf("pc-any")?.[0] ?? null;
	out.h7_auto_hook_called_for_manual = calls("pc-auto");
	out.h7_note = notesText().includes("Aviso do hook PreCompact: motivo-exit2");
}

// 8. Notification: dispara sem esperar o hook (sem await)
reset();
writeHooks({ Notification: [{ hooks: [{ type: "command", command: cmd("ok", "notif") }] }] });
{
	const { handlers } = setup();
	const ret = handlers.ui_prompt_start[0]({ title: "Permitir bash?", kind: "confirm" }, ctx);
	out.h8_returns_sync = ret ?? null;
	await wait(800);
	out.h8_payload = logOf("notif")?.[0] ?? null;
}

// 9. SubagentStop síncrono (tool_result de subagent) com matcher por agente
reset();
writeHooks({
	SubagentStop: [
		{ matcher: "revisor", hooks: [{ type: "command", command: cmd("ok", "ss-rev") }] },
		{ matcher: "outro", hooks: [{ type: "command", command: cmd("ok", "ss-outro") }] },
	],
});
{
	const { handlers } = setup();
	// dois handlers de tool_result: PostToolUse e SubagentStop; todos recebem o evento, como no host
	const emit = (event) => handlers.tool_result.forEach((fn) => fn(event, ctx));
	emit({ toolName: "subagent", isError: false, details: { results: [{ agent: "revisor" }] } });
	await wait(800);
	out.h9_payload = logOf("ss-rev")?.[0] ?? null;
	out.h9_other_matcher_calls = calls("ss-outro");
	// tool_result de outra ferramenta não é fim de subagente
	emit({ toolName: "bash", details: { results: [{ agent: "revisor" }] } });
	await wait(300);
	out.h11_bash_result_calls = calls("ss-rev");
}

// 10. SubagentStop de segundo plano (mensagem subagent-result) com falha
reset();
writeHooks({ SubagentStop: [{ hooks: [{ type: "command", command: cmd("ok", "ss-bg") }] }] });
{
	const { handlers } = setup();
	handlers.message_end[0]({ message: { role: "custom", customType: "subagent-result", details: { agent: "revisor", failed: true } } }, ctx);
	await wait(800);
	out.h10_payload = logOf("ss-bg")?.[0] ?? null;
}

// 11. fail-open: o runner quebra; o Pink segue sem bloquear e avisa
reset();
writeHooks({ PreToolUse: [{ hooks: [{ type: "command", command: "echo x" }] }], UserPromptSubmit: [{ hooks: [{ type: "command", command: "echo x" }] }] });
{
	const { handlers } = setup({ run: async () => { throw new Error("boom-run"); } });
	out.h12_pre_tool_result = (await handlers.tool_call[0]({ toolName: "bash", input: {} }, ctx)) ?? null;
	out.h12_input_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx)) ?? null;
	out.h12_note = notesText().includes("com erro, seguindo sem ele: boom-run");
}

// 12. subagente filho: só ferramenta; eventos novos não são registrados
{
	const p = mkPink();
	hk.hooksExtension(p.pink, { env: { PINK_SUBAGENT: "1", PINK_CODING_AGENT_DIR: agentDir } });
	out.h13_subagent_events = Object.keys(p.handlers).sort();
}

// 13. PreToolUse com exit 2 bloqueia só a ferramenta do matcher
reset();
writeHooks({ PreToolUse: [{ matcher: "bash", hooks: [{ type: "command", command: cmd("block2", "pre-bash") }] }] });
{
	const { handlers } = setup();
	out.h14_other_tool = (await handlers.tool_call[0]({ toolName: "write", input: {} }, ctx)) ?? null;
	out.h14_bash = (await handlers.tool_call[0]({ toolName: "bash", input: { command: "ls" } }, ctx)) ?? null;
}

// 14. a primeira barreira que bloqueia encerra a cadeia: o segundo hook não roda
reset();
writeHooks({ UserPromptSubmit: [{ hooks: [{ type: "command", command: cmd("block2", "chain-1") }, { type: "command", command: cmd("ok", "chain-2") }] }] });
{
	const { handlers } = setup();
	await handlers.input[0]({ source: "user", text: "x" }, ctx);
	out.h16_second_hook_calls = calls("chain-2");
}

// 15. hooks.json inválido e matcher inválido: avisam, não derrubam
reset();
fs.writeFileSync(path.join(agentDir, "hooks.json"), "{nao-e-json");
{
	const { handlers } = setup();
	out.h17_input_result = (await handlers.input[0]({ source: "user", text: "x" }, ctx)) ?? null;
	out.h17_note = notesText().includes("Hooks:");
}
reset();
writeHooks({ PreToolUse: [{ matcher: "(", hooks: [{ type: "command", command: "echo x" }] }] });
{
	const { handlers } = setup();
	out.h18_tool_result = (await handlers.tool_call[0]({ toolName: "bash", input: {} }, ctx)) ?? null;
	out.h18_note = notesText().includes("matcher inválido");
}

console.log(JSON.stringify(out));
