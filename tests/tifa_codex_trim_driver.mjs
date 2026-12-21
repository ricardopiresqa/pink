// driver de teste (Tifa, 1.0.83): a pergunta do requestUserInput do Codex com espaco no comeco/fim ainda mapeia a resposta.
// O handler de extensions/pink-external-agents.ts pede askQuestions (pink-agente.ts) e busca a resposta pela pergunta com trim().
// Uso: node tifa_codex_trim_driver.mjs <pink root>. Saida: JSON com a resposta achada pelo mesmo caminho do handler.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root] = process.argv.slice(2);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tifa-codex-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
// pink-agente.ts importa examples/extensions/subagent/external.ts (fora do repo): stub gravado na pasta temporaria
const stub = path.join(scratch, "external.mjs");
fs.writeFileSync(stub, "export const closeKept = () => {}, externalAgents = () => [], listModels = () => [], pinkExtras = () => ({}), runExternal = () => {}, subagentEnd = () => false, steerClaude = () => false, warmKept = () => {}, setKeptModel = () => false, viaAgent = () => undefined, remoteDb = () => ({ prepare: () => ({ all: async () => [], get: async () => undefined }), close() {} });\n");
// subagent/background.ts (idleLimitMs) também falta no repo: sem ele o import do pink-agente.ts quebra (ERR_MODULE_NOT_FOUND)
const bgStub = path.join(scratch, "background.mjs");
fs.writeFileSync(bgStub, "export const idleLimitMs = () => 60000;\n"); // prazo longo: a inatividade não encerra nada no meio do teste
const hooks = path.join(scratch, "stub_hooks.mjs");
fs.writeFileSync(hooks, "import { pathToFileURL } from 'node:url';\nexport async function resolve(specifier, context, next) {\n  if (specifier.endsWith('subagent/external.ts')) return { url: pathToFileURL(" + JSON.stringify(stub) + ").href, shortCircuit: true };\n  if (specifier.endsWith('subagent/background.ts')) return { url: pathToFileURL(" + JSON.stringify(bgStub) + ").href, shortCircuit: true };\n  return next(specifier, context);\n}\n");
register(pathToFileURL(hooks).href);
const agente = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const out = {};

// mesmo formato que o handler do Codex monta (pink-external-agents.ts, item/tool/requestUserInput)
async function codexResponde(perguntas, escolha) {
	const questions = perguntas;
	const show = (input) => agente.askQuestions({ hasUI: true, ui: { select: async (header, labels) => labels.find((l) => l === escolha) ?? labels[0] } }, input);
	const answered = await show({ questions: questions.map((item) => ({ header: item.header, question: item.question, options: (item.options ?? []).map((o) => ({ label: o.label, description: o.description })), multiSelect: false })) });
	if (!answered) return {};
	return Object.fromEntries(questions.map((item) => [item.id, { answers: answered[item.question.trim()] ? [answered[item.question.trim()]] : [] }]));
}

out.espacoInicioFim = await codexResponde([{ id: "q1", header: "Card", question: "  Qual card abrir?  ", options: [{ label: "Card A" }, { label: "Card B" }] }], "Card B");
out.semEspaco = await codexResponde([{ id: "q2", header: "Card", question: "Qual card abrir?", options: [{ label: "Card A" }, { label: "Card B" }] }], "Card A");
out.espacoSoFim = await codexResponde([{ id: "q3", header: "", question: "Escolha?   ", options: [{ label: "Sim" }, { label: "Nao" }] }], "Nao");
console.log(JSON.stringify(out));
