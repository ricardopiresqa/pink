// Meus agentes, parte 2 (card 1dfwh7kh4bu): instruções pela tela, memória por agente, equipes, ferramentas do agente
// principal, editar/apagar e a lateral com subagentes ao vivo. Uso: node equipe2_driver.mjs <extensions dir>.
// PINK_CODING_AGENT_DIR vai para pasta temporária (nunca ~/.pink). Dependências do Pink instalado pelo equipe_hooks.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const dir = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "equipe2-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");

register(new URL("./equipe_hooks.mjs", import.meta.url)); // typebox e pi-tui vêm do Pink instalado
const eq = await import(pathToFileURL(path.join(dir, "pink-equipe.ts")).href);
const ui = await import(pathToFileURL(path.join(dir, "pink-ui.ts")).href);
const memo = await import(pathToFileURL(path.join(dir, "pink-memory.ts")).href);
const out = {};
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const plain = { fg: (_n, text) => text, bg: (_n, text) => text, bold: (text) => text };
const agentsDir = eq.agentsDir();
const teamsPath = eq.teamsFile();
const ENTRY = eq.ENTRY;

// agentes de teste
const revisor = eq.saveOwnAgent({ name: "Revisor", purpose: "revisa", model: "openrouter/anthropic/claude" }).agent;
const tradutor = eq.saveOwnAgent({ name: "Tradutor", purpose: "traduz", model: "x/y" }).agent;
const agentFile = revisor.file;

// 1. setInstructions
const before = fs.readFileSync(agentFile, "utf8");
out.instrErr = eq.setInstructions(agentFile, "Regra nova: teste em Gherkin.");
const after = fs.readFileSync(agentFile, "utf8");
out.instrHeadKept = after.split("\n---\n")[0] === before.split("\n---\n")[0];
out.instrBodyNew = after.endsWith("Regra nova: teste em Gherkin.\n");
out.instrTmpLeft = fs.readdirSync(path.dirname(agentFile)).some((name) => name.endsWith(".tmp"));
out.instrTooBig = eq.setInstructions(agentFile, "x".repeat(eq.MAX_BODY + 1));
out.instrSecret = eq.setInstructions(agentFile, "use sk-" + "a".repeat(40));
const semHead = path.join(agentsDir, "sem-cabecalho.md");
fs.writeFileSync(semHead, "só texto\n", "utf8");
out.instrNoHead = eq.setInstructions(semHead, "x");
out.instrStillAfterErrors = fs.readFileSync(agentFile, "utf8") === after;

// 2. agentMemoryDir e __pinkAgentMemory
out.memDir = eq.agentMemoryDir("revisor") === path.join(scratch, "agent", "agent-memory", "revisor");

// 3. equipes: readTeams ignora malformadas
fs.mkdirSync(path.dirname(teamsPath), { recursive: true });
fs.writeFileSync(teamsPath, JSON.stringify({ ok: { name: "Ok", lead: "revisor", members: ["tradutor", 3] }, bad: { name: 1 }, nul: null }), "utf8");
out.readTeams = eq.readTeams().ok;
out.readTeamsKeys = Object.keys(eq.readTeams());
fs.unlinkSync(teamsPath);
const agents = eq.listOwnAgents(agentsDir);
out.saveEmpty = eq.saveTeam({ name: "  ", lead: "revisor", members: ["tradutor"] }, agents);
out.saveHidden = eq.saveTeam({ name: "Time​B", lead: "revisor", members: ["tradutor"] }, agents);
out.saveLeadOut = eq.saveTeam({ name: "Time A", lead: "nao-existe", members: ["tradutor"] }, agents);
out.saveOnlyLead = eq.saveTeam({ name: "Time A", lead: "revisor", members: ["revisor", "fantasma"] }, agents);
out.saveOk = eq.saveTeam({ name: "Time A", lead: "revisor", members: ["tradutor", "revisor", "fantasma"] }, agents);
out.teamsAfterSave = eq.readTeams();
out.saveDup = eq.saveTeam({ name: "time a", lead: "revisor", members: ["tradutor"] }, agents);
out.saveSecond = eq.saveTeam({ name: "Time B", lead: "tradutor", members: ["revisor"] }, agents);
out.teamsKeepExisting = Object.keys(eq.readTeams()).sort();
out.teamsTmpLeft = fs.readdirSync(path.dirname(teamsPath)).some((name) => name.endsWith(".tmp"));

// 4. teamPrompt e boundTeam
const team = eq.readTeams()["time-a"];
const tp = eq.teamPrompt(team, agents);
out.teamPrompt = { list: tp.includes("- Tradutor: traduz") && !tp.includes("- Revisor:"),max3: tp.includes("no máximo 3"), twice: tp.includes("mais de 2 vezes"), tag: tp.startsWith('<equipe nome="Time A">') };
out.boundTeam = [eq.boundTeam([{ type: "custom", customType: ENTRY, data: { slug: "a", team: "x" } }, { type: "custom", customType: ENTRY, data: { slug: "b", team: "y" } }]), eq.boundTeam([{ type: "custom", customType: ENTRY, data: { slug: "a" } }])];

// 5. liveSteps
out.liveSteps = eq.liveSteps({ messages: [{ role: "assistant", content: [{ type: "toolCall", name: "read", arguments: { path: "src/a.ts" } }, { type: "text", text: "linha 1\n​linha 2\n\nlinha 3\nlinha 4\nlinha 5\nlinha 6\nlinha 7" }] }, { role: "user", content: [] }] });

// 6. setField, deletePlan, deleteAgent, deleteTeam
eq.setField(agentFile, "name", "Revisor Novo");
const renamed = fs.readFileSync(agentFile, "utf8");
out.setFieldName = renamed.includes('name: "Revisor Novo"') && renamed.includes("Regra nova: teste em Gherkin.");
eq.setField(agentFile, "model", "a/b");
out.setFieldModel = fs.readFileSync(agentFile, "utf8").includes('model: "a/b"');
fs.writeFileSync(semHead, "---\nname: \"X\"\n---\ncorpo\n", "utf8");
eq.setField(semHead, "model", "m/n");
out.setFieldAdds = fs.readFileSync(semHead, "utf8").includes('model: "m/n"');
const semCab2 = path.join(agentsDir, "sem-cab2.md");
fs.writeFileSync(semCab2, "só texto\n", "utf8");
out.setFieldNoHead = (() => { try { eq.setField(semCab2, "name", "x"); return "no-throw"; } catch (error) { return String(error.message); } })();
const teams2 = { lead: { name: "L", lead: "revisor", members: ["tradutor"] }, solo: { name: "S", lead: "tradutor", members: ["revisor"] }, many: { name: "M", lead: "tradutor", members: ["revisor", "outro"] } };
out.deletePlan = eq.deletePlan("revisor", teams2);

fs.writeFileSync(teamsPath, JSON.stringify({ lead: { name: "L", lead: "revisor", members: ["tradutor"] }, many: { name: "M", lead: "tradutor", members: ["revisor", "outro"] }, keep: { name: "K", lead: "tradutor", members: ["outro"] } }), "utf8");
eq.deleteAgent("revisor", agentsDir, teamsPath);
out.afterDeleteAgent = { md: fs.existsSync(agentFile), teams: Object.keys(eq.readTeams()).sort(), many: eq.readTeams().many?.members ?? null };
eq.deleteTeam("keep", teamsPath);
out.afterDeleteTeam = Object.keys(eq.readTeams()).sort();

// 7. ferramentas do agente principal (ctx falso)
const tools = eq.agentTools(process.env);
const agenteCriar = tools.find((tool) => tool.name === "agente_criar");
const equipeCriar = tools.find((tool) => tool.name === "equipe_criar");
const modelCtx = (extra = {}) => ({ modelRegistry: { getAvailable: () => [{ provider: "openrouter", id: "anthropic/claude" }] }, hasUI: true, ui: { confirm: async () => true }, ...extra });
out.toolModelo = (await agenteCriar.execute("1", { name: "QA", purpose: "testa", model: "nao/existe" }, undefined, undefined, modelCtx())).content[0].text.slice(0, 60);
out.toolSemTela = (await agenteCriar.execute("2", { name: "QA", purpose: "testa", model: "openrouter/anthropic/claude" }, undefined, undefined, modelCtx({ hasUI: false }))).isError;
out.toolNaoAprovou = (await agenteCriar.execute("3", { name: "QA", purpose: "testa", model: "openrouter/anthropic/claude" }, undefined, undefined, modelCtx({ ui: { confirm: async () => false } }))).content[0].text.slice(0, 40);
out.toolNaoAprovouGravou = fs.existsSync(path.join(agentsDir, "qa.md"));
out.toolSegredo = (await agenteCriar.execute("4", { name: "QA", purpose: "testa", model: "openrouter/anthropic/claude", instructions: "use sk-" + "a".repeat(40) }, undefined, undefined, modelCtx())).isError;
out.toolOk = (await agenteCriar.execute("5", { name: "QA", purpose: "testa", model: "openrouter/anthropic/claude", instructions: "Regra: Gherkin." }, undefined, undefined, modelCtx())).isError;
out.toolOkGravou = fs.existsSync(path.join(agentsDir, "qa.md")) && fs.readFileSync(path.join(agentsDir, "qa.md"), "utf8").includes("Regra: Gherkin.");
out.toolDuplicado = (await agenteCriar.execute("6", { name: "QA", purpose: "outro", model: "openrouter/anthropic/claude" }, undefined, undefined, modelCtx())).isError;
const equipeOk = await equipeCriar.execute("7", { name: "Site", lead: "QA", members: ["tradutor"] }, undefined, undefined, modelCtx());
out.equipeOk = equipeOk.isError ? equipeOk.content[0].text.slice(0, 60) : "ok";
out.equipeMissing = (await equipeCriar.execute("8", { name: "X", lead: "ninguem", members: ["tradutor"] }, undefined, undefined, modelCtx())).content[0].text.slice(0, 40);
out.equipeCaseInsensitive = (await equipeCriar.execute("9", { name: "Site2", lead: "qa", members: ["TRADUTOR"] }, undefined, undefined, modelCtx({ ui: { confirm: async () => false } }))).content[0].text.slice(0, 30);

// 8. default(pink): before_agent_start, open equipe, __pinkOwnAgents, __pinkAgentMemory
// (o passo 6 apagou o revisor: recria agentes e a equipe "time-a" para os passos seguintes)
eq.saveOwnAgent({ name: "Revisor", purpose: "revisa", model: "openrouter/anthropic/claude" });
fs.writeFileSync(teamsPath, JSON.stringify({ "time-a": { name: "Time A", lead: "revisor", members: ["tradutor"] } }), "utf8");
const handlers = {};
const commands = {};
const pink = new Proxy({}, { get: (_t, key) => (key === "on" ? (name, fn) => { handlers[name] = fn; } : key === "registerCommand" ? (name, spec) => { commands[name] = spec; } : () => undefined) });
eq.default(pink);
const list = globalThis.__pinkOwnAgents();
out.ownList = list.map((item) => ({ slug: item.slug, team: item.team === true, name: item.name }));
out.ownTeamColor = list[0] ? { color: list[0].color, model: list[0].model ?? null } : null;
const branchFor = (data) => [{ type: "custom", customType: ENTRY, data }];
const memCtx = { sessionManager: { getBranch: () => branchFor({ slug: "qa" }) } };
out.memAgent = globalThis.__pinkAgentMemory(memCtx) ? { name: globalThis.__pinkAgentMemory(memCtx).name, dir: globalThis.__pinkAgentMemory(memCtx).dir.endsWith(path.join("agent-memory", "qa")) } : null;
out.memNone = globalThis.__pinkAgentMemory({ sessionManager: { getBranch: () => [] } }) ?? null;
const bas = { systemPrompt: "BASE" };
void bas;
const teamCtx = { sessionManager: { getBranch: () => branchFor({ slug: "revisor", team: "time-a" }) } };
const withTeam = handlers.before_agent_start({ systemPrompt: "BASE" }, teamCtx);
out.beforeTeam = { hasEquipe: withTeam.systemPrompt.includes('<equipe nome="Time A">'), hasAgent: withTeam.systemPrompt.includes("<meu-agente>"), startsBase: withTeam.systemPrompt.startsWith("BASE") };
const soloCtx = { sessionManager: { getBranch: () => branchFor({ slug: "revisor" }) } };
const solo = handlers.before_agent_start(bas, soloCtx);
out.beforeSolo = { hasEquipe: solo.systemPrompt.includes("<equipe"), hasAgent: solo.systemPrompt.includes("<meu-agente>") };
const entries = [];
let info = null;
const notes = [];
const openCtx = {
	ui: { notify: (m, l) => notes.push({ m, l }) },
	newSession: async (opts) => {
		const manager = { appendCustomEntry: (type, data) => entries.push({ type, data }), appendSessionInfo: (name) => { info = name; } };
		await opts.setup(manager);
	},
};
await commands["meus-agentes"].handler("abrir equipe:time-a", openCtx);
out.openTeam = { entries, info, notes: notes.length };

// 9. pink-memory: dirFor com a memória do agente, prompt e ferramenta
const cwd = path.join(scratch, "projeto");
fs.mkdirSync(cwd, { recursive: true });
out.dirForAgent = memo.dirFor(cwd, memCtx) === eq.agentMemoryDir("qa");
out.dirForProject = memo.dirFor(cwd, { sessionManager: { getBranch: () => [] } }) !== eq.agentMemoryDir("qa");
fs.mkdirSync(eq.agentMemoryDir("qa"), { recursive: true });
fs.writeFileSync(path.join(eq.agentMemoryDir("qa"), "MEMORY.md"), "- [Gherkin](gherkin.md) — testes em Gherkin\n", "utf8");
out.readIndexAgent = memo.readIndex(cwd, process.env, eq.agentMemoryDir("qa")).includes("Gherkin");
const mp = memo.MEMORY_PROMPT(eq.agentMemoryDir("qa"), "- x", "QA");
out.memoryPrompt = mp.startsWith("# Memória do agente QA (Pink)") && mp.includes("<memory-index>");
const memTool = memo.memoryTool(() => cwd, process.env);
try {
	const untrusted = await memTool.execute("m0", { action: "save", name: "nao-grava", description: "d", type: "feedback", content: "c" }, undefined, undefined, { ...memCtx, isProjectTrusted: () => false });
	out.memUntrusted = { error: untrusted.isError === true, written: fs.existsSync(path.join(eq.agentMemoryDir("qa"), "nao-grava.md")) };
	const res = await memTool.execute("m1", { action: "save", name: "pref-gherkin", description: "usa Gherkin", type: "feedback", content: "Escreva em Gherkin." }, undefined, undefined, { ...memCtx, isProjectTrusted: () => true });
	out.memSaveText = String(res.content?.[0]?.text ?? "").slice(0, 160);
	out.memSave = { error: res.isError === true, inAgent: fs.existsSync(path.join(eq.agentMemoryDir("qa"), "pref-gherkin.md")), inProject: fs.existsSync(path.join(cwd, ".pink", "memory", "pref-gherkin.md")) };
} catch (error) {
	out.memSave = { thrown: String(error?.message ?? error).slice(0, 120) };
}

// 10. pink-ui: trackSubagent / trackLive, lateral com subagentes e ◆ da equipe
const map = new Map();
ui.trackSubagent(map, { toolName: "subagent", toolCallId: "c1", type: "tool_execution_start", input: { tasks: [{ agent: "a", task: "t1" }, { agent: "b", task: "t2" }] } });
out.trackLive = { index1: map.get("c1")?.[1]?.live ?? null, n: map.get("c1")?.length ?? 0 };
const liveMap = new Map();
ui.trackLive(liveMap, { toolName: "subagent", toolCallId: "c1", type: "tool_execution_update", partialResult: { details: { results: [{ messages: [] }] } } });
out.liveSet = Array.isArray(liveMap.get("c1"));
ui.trackLive(liveMap, { toolName: "subagent", toolCallId: "c1", type: "tool_execution_end" });
out.liveCleared = liveMap.has("c1") === false;
const now = Date.now();
const col = ui.rightColumn({ theme: plain, width: 40, height: 40, data: { input: 0, output: 0, cost: 0, now, hits: {}, agents: [{ agent: "a", task: "t", started: now, live: { id: "c", index: 0 } }, { agent: "b", task: "u", started: now }] } });
const rcHits = {};
ui.rightColumn({ theme: plain, width: 40, height: 40, data: { input: 0, output: 0, cost: 0, now, hits: rcHits, agents: [{ agent: "a", task: "t", started: now, live: { id: "c", index: 0 } }, { agent: "b", task: "u", started: now }] } });
out.subHits = Object.keys(rcHits);
out.subHeader = col.map(strip).some((line) => line.includes("SUBAGENTES"));
const teamLine = ui.ownAgentLines({ theme: plain, agents: [{ slug: "equipe:time-a", name: "Time A", description: "equipe · líder Revisor", model: "x/y", color: "ceu", team: true }, { slug: "tradutor", name: "Tradutor", description: "traduz", model: "x/y", color: "rosa" }], open: true, width: 40 }).map(strip);
out.teamDiamond = teamLine[1].includes("◆") && teamLine[2].includes("●");

process.stdout.write(JSON.stringify(out) + "\n");
