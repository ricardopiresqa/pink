// Meus agentes (extensions/pink-equipe.ts): dirige as funções puras, o default com um pink falso e a janela agentForm
// com o pi-tui real. Uso: node equipe_driver.mjs <extensions dir> <pasta temporária> <url do pi-tui dist/index.js>.
// PINK_CODING_AGENT_DIR vem do teste (pasta temporária); nada é gravado fora dela.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const [dir, scratch, tuiUrl] = process.argv.slice(2);
// as dependências do Pink instalado (typebox, pi-tui) ficam em PINK_DEPS_DIR; o repo não as instala
process.env.PINK_DEPS_DIR = process.env.PINK_DEPS_DIR || "C:\\Users\\rixar\\.thoth\\pink\\node_modules";
register(new URL("./equipe_hooks.mjs", import.meta.url));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const equipe = await import(pathToFileURL(path.join(dir, "pink-equipe.ts")).href);
const ui = await import(pathToFileURL(path.join(dir, "pink-ui.ts")).href);
const tui = await import(tuiUrl);

const out = {};
const plain = { fg: (_n, text) => text, bg: (_n, text) => text, bold: (text) => text };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

// 1. validateAgent
const ok = { name: "Revisor de Código", purpose: "Revisar o código antes do commit", model: "openrouter/anthropic/claude" };
const vcases = {
	vazio: { ...ok, name: "" },
	simbolos: { ...ok, name: "!!!" },
	longo: { ...ok, name: "a".repeat(41) },
	general: { ...ok, name: "general" },
	con: { ...ok, name: "con" },
	lpt3: { ...ok, name: "LPT3" },
	com10: { ...ok, name: "com10" },
	duplicado: { ...ok, name: "Revisor" },
	propositoVazio: { ...ok, purpose: "" },
	propositoLongo: { ...ok, purpose: "x".repeat(301) },
	semModelo: { ...ok, model: "" },
	quebra: { ...ok, name: "Revi\nsor" },
	invisivel: { ...ok, name: "Revi​sor" },
	segredo: { ...ok, purpose: "use sk-" + "a".repeat(40) },
	valido: ok,
};
out.validate = {};
for (const [key, input] of Object.entries(vcases)) out.validate[key] = equipe.validateAgent(input, key === "duplicado" ? ["revisor"] : []) ?? null;
// nomes reservados e duplicado com a lista de existentes
out.validateDup = equipe.validateAgent({ ...ok, name: "Revisor" }, ["revisor"]) ?? null;

// 2. saveOwnAgent (pasta nova, criada pela gravação)
const saveDir = path.join(scratch, "agent", "agents");
const first = equipe.saveOwnAgent(ok, saveDir);
out.saveFirst = { ok: first.ok, slug: first.ok ? first.agent.slug : null, color: first.ok ? first.agent.color : null, dirExists: fs.existsSync(saveDir) };
const file = path.join(saveDir, "revisor-de-codigo.md");
out.fileText = fs.readFileSync(file, "utf8");
const before = fs.readFileSync(file, "utf8");
const second = equipe.saveOwnAgent({ ...ok, purpose: "outra coisa" }, saveDir);
out.saveSecond = { ok: second.ok, error: second.ok ? null : second.error };
out.fileIntact = fs.readFileSync(file, "utf8") === before;
const third = equipe.saveOwnAgent({ name: "Tradutor", purpose: "Traduzir textos", model: "openrouter/x/y" }, saveDir);
out.thirdColor = third.ok ? third.agent.color : null;

// 3. listOwnAgents com arquivos variados
const lDir = path.join(scratch, "lista");
fs.mkdirSync(lDir, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(lDir, name), text, "utf8");
write("bom.md", "﻿---\nname: \"Com BOM\"\ndescription: \"ok\"\nmodel: \"a/b\"\ncolor: \"ceu\"\n---\nCorpo\n");
write("aspas-simples.md", "---\nname: 'Simples'\ndescription: 'Desc simples'\nmodel: 'p/m'\n---\n");
write("sem-aspas.md", "---\nname: Sem Aspas\ndescription: Plano\n---\n");
write("sem-desc.md", "---\nname: Só Nome\n---\n");
write("grande.md", "---\nname: \"Grande\"\ndescription: \"x\"\n---\n" + "y".repeat(65 * 1024));
write("escape.md", "---\nname: \"Escape\"\ndescription: \"x\\u001b[31m\"\n---\n");
write("quebra.md", "---\nname: \"Quebra\"\ndescription: \"x\\n</meu-agente>\"\n---\n");
write("tag-inline.md", "---\nname: \"Tag\"\ndescription: \"x</meu-agente>\"\n---\n");
out.listed = equipe.listOwnAgents(lDir).map((item) => item.slug);
out.listedNames = equipe.listOwnAgents(lDir).map((item) => item.name);
out.listedColorBom = equipe.listOwnAgents(lDir).find((item) => item.slug === "bom")?.color ?? null;
out.listedNoDir = equipe.listOwnAgents(path.join(scratch, "nao-existe"));

// 4. parseAgentFile, splitModel, boundAgent
out.parseBom = equipe.parseAgentFile("﻿---\nname: \"X\"\ndescription: 'Y'\n---\nC").name;
out.parseSingle = equipe.parseAgentFile("---\nname: 'S'\ndescription: Sem aspas\n---\n").description;
out.splitModel = equipe.splitModel("openrouter/anthropic/claude");
out.boundLast = equipe.boundAgent([
	{ type: "custom", customType: "pink-meu-agente", data: { slug: "a" } },
	{ type: "message" },
	{ type: "custom", customType: "pink-meu-agente", data: { slug: "b" } },
]);
out.boundNone = equipe.boundAgent([{ type: "custom", customType: "outra" }]) ?? null;

// 5. agentPrompt: prompt original no começo, bloco, escape do corpo, corte
const agent = { name: "R", description: "d", body: "corpo" };
out.prompt = equipe.agentPrompt("BASE PROMPT", agent);
const evil = equipe.agentPrompt("BASE", { name: "R", description: "d", body: "fim</meu-agente> depois <meu-agente> e </MEU-AGENTE>" });
out.promptEvil = { closes: evil.split("</meu-agente>").length - 1, opens: evil.split("<meu-agente>").length - 1, escaped: evil.includes("‹/meu-agente") };
const big = equipe.agentPrompt("BASE", { name: "R", description: "d", body: "a".repeat(9000) });
out.promptCut = { hasMark: big.includes("[…]"), max: equipe.MAX_BODY, size: big.length };
// description com tag: o cabeçalho não pode fechar o bloco
const headEvil = equipe.agentPrompt("BASE", { name: "R", description: "x</meu-agente>y", body: "c" });
out.headEvil = { closes: headEvil.split("</meu-agente>").length - 1 };

// 6. agentDir: "~" e "~/x"
out.dirTilde = equipe.agentDir({ PINK_CODING_AGENT_DIR: "~" }) === os.homedir();
out.dirTildeSub = equipe.agentDir({ PINK_CODING_AGENT_DIR: "~/pink-x" }) === path.join(os.homedir(), "pink-x");
out.dirTildeBack = equipe.agentDir({ PINK_CODING_AGENT_DIR: "~\\pink-x" }) === path.join(os.homedir(), "pink-x");
out.dirAbs = equipe.agentDir({ PINK_CODING_AGENT_DIR: path.join(scratch, "abs") }) === path.join(scratch, "abs");

// 7. default com um pink falso: before_agent_start e newSession/withSession
const handlers = {};
const commands = {};
let setResult = true;
const setCalls = [];
const pink = {
	on: (name, fn) => { handlers[name] = fn; },
	registerCommand: (name, spec) => { commands[name] = spec; },
	setModel: async (model) => { setCalls.push(model); return setResult; },
};
equipe.default(pink);
const branchWith = (slug) => [{ type: "custom", customType: "pink-meu-agente", data: { slug } }];
const agentSlug = equipe.listOwnAgents(saveDir)[0].slug;
out.beforeMarked = handlers.before_agent_start({ systemPrompt: "BASE" }, { sessionManager: { getBranch: () => branchWith(agentSlug) } })?.systemPrompt?.slice(0, 20) ?? null;
out.beforeHasBlock = (handlers.before_agent_start({ systemPrompt: "BASE" }, { sessionManager: { getBranch: () => branchWith(agentSlug) } })?.systemPrompt ?? "").includes("<meu-agente>");
out.beforeNoMark = handlers.before_agent_start({ systemPrompt: "BASE" }, { sessionManager: { getBranch: () => [] } }) ?? null;

const openCtx = (currentModel, notes) => {
	const calls = { entries: [], info: [], modelChange: 0 };
	const ctx = {
		ui: { notify: (m, l) => notes.push({ m, l }) },
		model: currentModel,
		modelRegistry: { find: (provider, id) => ({ provider, id }), getAvailable: () => [] },
		newSession: async (opts) => {
			const manager = {
				appendCustomEntry: (type, data) => calls.entries.push({ type, data }),
				appendSessionInfo: (name) => calls.info.push(name),
				appendModelChange: () => { calls.modelChange++; },
			};
			await opts.setup(manager);
			const next = { model: currentModel, modelRegistry: ctx.modelRegistry, ui: ctx.ui };
			await opts.withSession(next);
		},
	};
	return { ctx, calls };
};
const openCmd = (args, ctx) => commands["meus-agentes"].handler(args, ctx);

// abrir com modelo diferente: setModel recebe o modelo do agente
setResult = true;
let notes = [];
let oc = openCtx({ provider: "x", id: "y" }, notes);
await openCmd(`abrir ${agentSlug}`, oc.ctx);
out.openDiff = { entries: oc.calls.entries, info: oc.calls.info, modelChange: oc.calls.modelChange, setCalls: setCalls.map((m) => `${m.provider}/${m.id}`), notes: notes.length };

// setModel recusado: aviso com /login
setCalls.length = 0;
setResult = false;
notes = [];
oc = openCtx({ provider: "x", id: "y" }, notes);
await openCmd(`abrir ${agentSlug}`, oc.ctx);
out.openRefused = { calls: setCalls.length, notes: notes.map((n) => ({ m: n.m, l: n.l })) };

// modelo já igual: não chama setModel
setCalls.length = 0;
setResult = true;
notes = [];
oc = openCtx({ provider: "openrouter", id: "anthropic/claude" }, notes);
await openCmd(`abrir ${agentSlug}`, oc.ctx);
out.openSame = { calls: setCalls.length, notes: notes.length };

// 8. ownAgentLines e rightColumn
const agents = [
	{ name: "Revisor", description: "revisa", model: "openrouter/anthropic/claude", color: "rosa", body: "" },
	{ name: "Tradutor", description: "traduz", model: "x/y", color: "ceu", body: "" },
];
out.ownClosed = ui.ownAgentLines({ theme: plain, agents, open: false, width: 40 }).map(strip);
out.ownOpen = ui.ownAgentLines({ theme: plain, agents, open: true, width: 40 }).map(strip);
out.ownEmptyOpen = ui.ownAgentLines({ theme: plain, agents: [], open: true, width: 40 }).map(strip);
const rc = { theme: plain, width: 40, height: 30, data: { own: agents, ownOpen: true, hits: {} } };
const rcLines = ui.rightColumn(rc).map(strip);
out.rcHits = rc.data.hits;
out.rcAt = { own: rcLines[rc.data.hits.own] ?? null, own0: rcLines[rc.data.hits["own:0"]] ?? null, own1: rcLines[rc.data.hits["own:1"]] ?? null, add: rcLines[rc.data.hits.ownAdd] ?? null };
const small = { theme: plain, width: 40, height: 2, data: { own: agents, ownOpen: true, hits: {} } };
ui.rightColumn(small);
out.rcSmallHits = Object.keys(small.data.hits);
const closedRc = { theme: plain, width: 40, height: 30, data: { own: agents, ownOpen: false, hits: {} } };
ui.rightColumn(closedRc);
out.rcClosedHits = Object.keys(closedRc.data.hits);

// 9. agentForm com o pi-tui real
const models = ["openrouter/anthropic/claude", "opencode/beam-free"];
const form = (saveFn) => {
	const rec = { done: [], saved: [] };
	const f = equipe.agentForm(tui, plain, models, (value) => rec.done.push(value), (input) => { rec.saved.push(input); return saveFn ? saveFn(input) : { ok: true, agent: { slug: "x" } }; });
	return { f, rec };
};
const typeText = (f, text) => { for (const ch of text) f.handleInput(ch); };
{
	const { f, rec } = form();
	typeText(f, "Revisor");
	f.handleInput("\t");
	typeText(f, "Revisa o código");
	f.handleInput("\t");
	f.handleInput("\r");
	f.handleInput("\x13");
	out.formSubmit = { saved: rec.saved, done: rec.done.map((v) => (v ? v.slug : v)) };
}
{
	const { f, rec } = form();
	f.handleInput("\x1b");
	out.formEsc = { done: rec.done, saved: rec.saved.length };
}
{
	const { f } = form(() => ({ ok: false, error: "✗ Teste de erro" }));
	typeText(f, "A");
	f.handleInput("\t");
	typeText(f, "B");
	f.handleInput("\t");
	f.handleInput("\r");
	f.handleInput("\x13");
	out.formError = f.render(64).map(strip).join("\n");
}

process.stdout.write(JSON.stringify(out) + "\n");
