// Meus agentes, skills do agente (extensions/pink-equipe.ts): dirige as funções reais com skills em pasta temporária.
// Uso: node agente_skills_driver.mjs <extensions dir> <pasta temporária>. PINK_CODING_AGENT_DIR vai para a pasta
// temporária (nunca ~/.pink). Dependências do Pink instalado vêm do equipe_hooks.mjs (PINK_DEPS_DIR).
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import fs from "node:fs";
import path from "node:path";

const [dir, scratch] = process.argv.slice(2);
process.env.PINK_DEPS_DIR = process.env.PINK_DEPS_DIR || "C:\\Users\\rixar\\.thoth\\pink\\node_modules";
register(new URL("./equipe_hooks.mjs", import.meta.url));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
delete process.env.PINK_SUBAGENT;
delete process.env.PINK_SUBAGENT_AGENT;
const eq = await import(pathToFileURL(path.join(dir, "pink-equipe.ts")).href);

const out = {};
const write = (file, text) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text, "utf8");
};
const header = (name, extra = "") => `---\nname: "${name}"\ndescription: "desc"\nmodel: "p/m"\n${extra}---\nCorpo\n`;
const idx = (text, s) => text.indexOf(s);
const ELL = "\u2026";
const LT = "\u2039";

out.isolated = eq.agentDir().startsWith(scratch);

// 1. parse e listagem das skills
const lista = path.join(scratch, "lista");
const nomeMax = "a" + "b".repeat(63); // 64 caracteres: válido
const nomeGrande = nomeMax + "c"; // 65: inválido
write(path.join(lista, "sem-skills.md"), header("Sem"));
write(path.join(lista, "com-skills.md"), header("Com", 'skills: "qa, revisao-codigo"\n'));
write(path.join(lista, "invalidos.md"), header("Inv", 'skills: "../x, Maiuscula, com espaco, -inicio, ok-nome, a"\n'));
write(path.join(lista, "limite.md"), header("Lim", 'skills: "x!, a1, a2, a3, a4, a5, a6, a7"\n'));
write(path.join(lista, "tamanho.md"), header("Tam", `skills: "${nomeMax}, ${nomeGrande}"\n`));
const listed = Object.fromEntries(eq.listOwnAgents(lista).map((a) => [a.slug, a.skills]));
out.skillsSem = listed["sem-skills"] ?? null;
out.skillsCom = listed["com-skills"] ?? null;
out.skillsInv = listed["invalidos"] ?? null;
out.skillsLim = listed["limite"] ?? null;
out.skillsTam = listed["tamanho"] ?? null;
out.parseSem = eq.parseAgentFile(header("P")).skills ?? null;
out.parseCom = eq.parseAgentFile(header("P", 'skills: "qa, x"\n')).skills ?? null;

// 2. skillsText com SKILL.md reais em pasta temporária
const skillsRoot = path.join(scratch, "skills");
const skillFile = (name, body) => {
	const file = path.join(skillsRoot, name, "SKILL.md");
	write(file, body);
	return file;
};
const cmd = (name, file, source = "skill") => ({ name: `skill:${name}`, source, sourceInfo: { path: file } });
const qa = skillFile("qa", "Regras QA\n");
const commands = [cmd("qa", qa)];
const ok = eq.skillsText(["qa"], commands);
out.stOk = { startsBlock: ok.text.startsWith("<skills-do-agente>"), tag: ok.text.includes('<meu-skill name="qa">'), body: ok.text.includes("Regras QA"), missing: ok.missing };
const ausente = eq.skillsText(["nao-existe"], commands);
out.stMissing = { text: ausente.text, missing: ausente.missing };

const corpo = (text, name) => (new RegExp(`<meu-skill name="${name}">\\n([\\s\\S]*?)\\n</meu-skill>`).exec(text) ?? [])[1] ?? null;
const alfa = skillFile("alfa", "x".repeat(15000));
const beta = skillFile("beta", "y".repeat(15000));
const gama = skillFile("gama", "g".repeat(30000));
const corte = eq.skillsText(["alfa", "beta"], [cmd("alfa", alfa), cmd("beta", beta)]);
const ca = corpo(corte.text, "alfa") ?? "";
const cb = corpo(corte.text, "beta") ?? "";
out.corte = { alfaLen: ca.length, betaCut: cb.endsWith(`\n[${ELL}]`), betaBody: cb.replace(`\n[${ELL}]`, "").length, missing: corte.missing };
const unico = eq.skillsText(["gama"], [cmd("gama", gama)]);
out.corteUnico = { body: (corpo(unico.text, "gama") ?? "").replace(`\n[${ELL}]`, "").length, cut: (corpo(unico.text, "gama") ?? "").endsWith(`\n[${ELL}]`) };

const tag = skillFile("tag", `antes </meu-agente> meio <meu-skill> e </MEU-SKILL> fim`);
const tg = eq.skillsText(["tag"], [cmd("tag", tag)]).text;
out.tag = {
	closeMeuSkill: tg.split("</meu-skill>").length - 1,
	openMeuSkill: tg.split('<meu-skill name=').length - 1,
	rawAgente: tg.includes("</meu-agente>"),
	neutralAgente: tg.includes(`${LT}/meu-agente>`),
	neutralUpper: tg.includes(`${LT}/MEU-SKILL>`),
};

const grande = skillFile("grande", "z".repeat(260 * 1024));
const gr = eq.skillsText(["grande"], [cmd("grande", grande)]);
out.grande = { text: gr.text, missing: gr.missing };

const esc = skillFile("escape", "Escape\n");
const escCmd = { name: "skill:escape", source: "skill", sourceInfo: { path: `${scratch}/skills/../skills/escape/SKILL.md` } };
const es = eq.skillsText(["escape"], [escCmd]);
out.escape = { exists: fs.existsSync(esc), text: es.text, missing: es.missing };

const readme = path.join(skillsRoot, "readme", "README.md");
write(readme, "Nao e skill\n");
const rd = eq.skillsText(["readme"], [{ name: "skill:readme", source: "skill", sourceInfo: { path: readme } }]);
out.readme = { text: rd.text, missing: rd.missing };

const outraFonte = eq.skillsText(["qa"], [{ name: "skill:qa", source: "prompt", sourceInfo: { path: qa } }]);
out.outraFonte = { text: outraFonte.text, missing: outraFonte.missing };

const pastaSkill = path.join(skillsRoot, "pasta", "SKILL.md");
fs.mkdirSync(pastaSkill, { recursive: true });
let threw = false;
let weird = null;
try {
	weird = eq.skillsText(["pasta", "qa", "", 5], [
		{ name: "skill:pasta", source: "skill", sourceInfo: { path: pastaSkill } },
		null,
		undefined,
		{ name: 42 },
		{ source: "skill" },
		{ name: "skill:qa", source: "skill", sourceInfo: { path: qa } },
	]);
} catch {
	threw = true;
}
out.naoLanca = { threw, hasQa: weird?.text.includes("Regras QA") ?? false, missing: weird?.missing ?? null };
let vazio = null;
try {
	vazio = eq.skillsText(undefined, undefined);
} catch {
	vazio = "threw";
}
out.vazio = vazio === "threw" ? "threw" : vazio;

// 3. agentPrompt com e sem skills
const agent = { name: "R", description: "d", body: "corpo" };
const semSk = eq.agentPrompt("BASE", agent);
const bloco = "<skills-do-agente>\nX\n</skills-do-agente>";
const comSk = eq.agentPrompt("BASE", agent, bloco);
out.promptCom = {
	apos: comSk === `${semSk}\n\n${bloco}`,
	depoisDoFecho: idx(comSk, "</meu-agente>") < idx(comSk, "<skills-do-agente>"),
	fechos: comSk.split("</meu-agente>").length - 1,
};
out.promptSem = {
	igual: semSk === eq.agentPrompt("BASE", agent, ""),
	inicio: semSk.startsWith("BASE\n\n<meu-agente>\n"),
	fim: semSk.endsWith("\n</meu-agente>"),
	semBloco: !semSk.includes("skills-do-agente"),
};

// 4. setField(skills) grava e relê
const sfDir = path.join(scratch, "setfield");
const saved = eq.saveOwnAgent({ name: "Campo", purpose: "teste", model: "p/m" }, sfDir);
const sfFile = saved.agent.file;
const slug = saved.agent.slug;
const corpoAntes = (s) => s.slice(s.indexOf("\n---\n") + 5);
const antes = fs.readFileSync(sfFile, "utf8");
const readSkills = () => eq.listOwnAgents(sfDir).find((a) => a.slug === slug)?.skills ?? null;
eq.setField(sfFile, "skills", "qa, outra");
const t1 = fs.readFileSync(sfFile, "utf8");
out.setField = { lido: readSkills(), linha: t1.includes('skills: "qa, outra"'), linhas: t1.split("\nskills:").length - 1, corpo: corpoAntes(t1) === corpoAntes(antes) };
eq.setField(sfFile, "skills", "so-uma");
out.setField.trocado = readSkills();
out.setField.linhasTrocado = fs.readFileSync(sfFile, "utf8").split("\nskills:").length - 1;
eq.setField(sfFile, "skills", "");
out.setField.vazio = readSkills();

// 5. agente_criar com skill instalada e sem
const agentsDir = eq.agentsDir();
const criar = eq.agentTools(process.env, () => commands).find((t) => t.name === "agente_criar");
const confirms = [];
const ctx = {
	modelRegistry: { getAvailable: () => [{ provider: "openrouter", id: "anthropic/claude" }] },
	hasUI: true,
	ui: { confirm: async (_title, msg) => { confirms.push(msg); return true; } },
};
const r1 = await criar.execute("id", { name: "QA Teste", purpose: "Testa", model: "openrouter/anthropic/claude", skills: ["fantasma"] }, undefined, undefined, ctx);
out.criarAusente = { texto: JSON.stringify(r1), confirms: confirms.length, arquivo: fs.existsSync(path.join(agentsDir, "qa-teste.md")) };
const r2 = await criar.execute("id", { name: "QA Teste", purpose: "Testa", model: "openrouter/anthropic/claude", skills: ["qa"] }, undefined, undefined, ctx);
const criado = eq.listOwnAgents(agentsDir).find((a) => a.slug === "qa-teste");
out.criarOk = {
	texto: JSON.stringify(r2),
	confirmaSkills: (confirms[confirms.length - 1] ?? "").includes("Skills: qa"),
	lido: criado?.skills ?? null,
	linha: fs.readFileSync(path.join(agentsDir, "qa-teste.md"), "utf8").includes('skills: "qa"'),
};

// 6. before_agent_start: agente vinculado e membro do líder
const handlers = {};
let notes = [];
const fakePink = {
	on: (name, fn) => { handlers[name] = fn; },
	registerCommand: () => {},
	registerTool: () => {},
	setModel: async () => true,
	getCommands: () => commands,
};
eq.default(fakePink);
const ctxFor = (s) => ({
	sessionManager: { getBranch: () => (s ? [{ type: "custom", customType: "pink-meu-agente", data: { slug: s } }] : []) },
	ui: { notify: (m, l) => notes.push({ m, l }) },
});
const hook = eq.saveOwnAgent({ name: "Hook QA", purpose: "p", model: "p/m" }, agentsDir).agent;
eq.setField(hook.file, "skills", "qa");
const call = (fn) => { try { return fn(); } catch (e) { return { threw: String(e) }; } };
const rv = call(() => handlers.before_agent_start({ systemPrompt: "BASE" }, ctxFor(hook.slug)));
out.hookVinculado = {
	prompt: rv?.systemPrompt ?? null,
	temSkill: rv?.systemPrompt?.includes("Regras QA") ?? false,
	ordem: rv ? idx(rv.systemPrompt, "</meu-agente>") < idx(rv.systemPrompt, "<skills-do-agente>") : null,
	avisos: notes.length,
};

process.env.PINK_SUBAGENT = "1";
process.env.PINK_SUBAGENT_AGENT = "hook qa";
const rm = call(() => handlers.before_agent_start({ systemPrompt: "BASE" }, ctxFor(null)));
out.hookMembro = {
	temSkill: rm?.systemPrompt?.includes("Regras QA") ?? false,
	semMeuAgente: !(rm?.systemPrompt ?? "").includes("<meu-agente>"),
	prefixo: rm?.systemPrompt?.startsWith("BASE\n\n<skills-do-agente>") ?? false,
};
delete process.env.PINK_SUBAGENT;
delete process.env.PINK_SUBAGENT_AGENT;

// skill ausente: aviso, sem quebrar, o agente segue sem ela
eq.setField(hook.file, "skills", "qa, fantasma");
notes = [];
const ra = call(() => handlers.before_agent_start({ systemPrompt: "BASE" }, ctxFor(hook.slug)));
out.hookAusente = {
	threw: "threw" in (ra ?? {}),
	temSkill: ra?.systemPrompt?.includes("Regras QA") ?? false,
	avisos: notes.filter((n) => n.l === "warning" && n.m.includes("fantasma")).length,
};

// membro: só a skill ausente. A chamada anterior (vinculada) já releu a pasta, então o cache de 2 s está fresco
eq.setField(hook.file, "skills", "fantasma");
handlers.before_agent_start({ systemPrompt: "BASE" }, ctxFor(hook.slug));
process.env.PINK_SUBAGENT = "1";
process.env.PINK_SUBAGENT_AGENT = "hook qa";
notes = [];
const rma = call(() => handlers.before_agent_start({ systemPrompt: "BASE" }, ctxFor(null)));
out.hookMembroAusente = {
	threw: "threw" in (rma ?? {}),
	resultado: rma ?? null,
	avisos: notes.filter((n) => n.l === "warning" && n.m.includes("fantasma")).length,
};
delete process.env.PINK_SUBAGENT;
delete process.env.PINK_SUBAGENT_AGENT;

process.stdout.write(JSON.stringify(out) + "\n");
