// driver do test_pink_pergunta.py: ask() de extensions/pink-agente.ts com ctx falso, e o pink_pergunta de ponta a ponta:
// telaBridge do pink-agente.ts (o Pink) <-> telaBridge do pink-mcp-server.mjs (o MCP). Uso: node pergunta_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pergunta-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const agente = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const mcp = await import(pathToFileURL(path.join(root, "extensions", "pink-mcp-server.mjs")).href);
const out = {};

const ui = (select, input) => ({ hasUI: true, ui: { select, input } });
const resumo = (r) => ({ text: r.content?.[0]?.text ?? null, isError: r.isError });

// 1) escolha de uma opção
let vistas = [];
out.escolheu = resumo(await agente.ask(ui(async (q, lista) => ((vistas = lista), lista[1])), { pergunta: "Commit e push?", opcoes: ["Commit e push agora", "Só commit", "Eu faço"] }));
out.listaVista = vistas;

// 2) "Outra resposta" com texto
out.outra = resumo(await agente.ask(ui(async (q, lista) => lista.at(-1), async () => "espera a revisão"), { pergunta: "Qual card?", opcoes: ["Card A", "Card B"] }));

// 2b) "Outra resposta" sem texto
out.outraVazia = resumo(await agente.ask(ui(async (q, lista) => lista.at(-1), async () => "   "), { pergunta: "Qual card?", opcoes: ["Card A"] }));

// 3) fechou sem escolher
out.fechou = resumo(await agente.ask(ui(async () => undefined), { pergunta: "Aprova?", opcoes: ["Aprovo", "Não aprovo"] }));

// 4) sem pergunta, sem opções, opções que não são lista
out.semPergunta = resumo(await agente.ask(ui(async () => "x"), { opcoes: ["A", "B"] }));
out.semOpcoes = resumo(await agente.ask(ui(async () => "x"), { pergunta: "Aprova?", opcoes: [] }));
out.opcoesNaoLista = resumo(await agente.ask(ui(async () => "x"), { pergunta: "Aprova?", opcoes: "A" }));

// 5) sem UI (pink -p): isError, pede pergunta em texto
out.semUi = resumo(await agente.ask({ hasUI: false }, { pergunta: "Aprova?", opcoes: ["A", "B"] }));
out.semSelect = resumo(await agente.ask({ hasUI: true, ui: {} }, { pergunta: "Aprova?", opcoes: ["A", "B"] }));

// 6) mais de 6 opções: as 6 primeiras, mais a "outra resposta"
const oito = ["1", "2", "3", "4", "5", "6", "7", "8"];
let recebida = [];
await agente.ask(ui(async (q, lista) => ((recebida = lista), undefined)), { pergunta: "Escolha", opcoes: oito });
out.cortadas = recebida;

// 7) ponta a ponta pelo pipe: o Pink (telaBridge do pink-agente) e o MCP (telaBridge do pink-mcp-server)
const pink = agente.telaBridge(() => ui(async (q, lista) => lista[2]));
await new Promise((ok) => setTimeout(ok, 300));
const tela = mcp.telaBridge(pink.pipe, pink.key);
out.tools = (await mcp.handle({ method: "tools/list" }, undefined, tela)).tools.map((t) => t.name);
out.ponta = await mcp.handle({ method: "tools/call", params: { name: "pink_pergunta", arguments: { pergunta: "Commit e push?", opcoes: ["Commit e push agora", "Só commit", "Eu faço"] } } }, undefined, tela);
out.chaveErrada = await mcp.handle({ method: "tools/call", params: { name: "pink_pergunta", arguments: { pergunta: "Commit?", opcoes: ["Sim", "Não"] } } }, undefined, mcp.telaBridge(pink.pipe, "chave-errada"));
out.semTela = (await mcp.handle({ method: "tools/list" }, undefined)).tools.map((t) => t.name);
pink.close();

// 8) instruções do agente: a regra da pink_pergunta só entra quando há --tela (como a da pink_tela)
const ext = await import(pathToFileURL(path.join(root, "examples", "extensions", "subagent", "external.ts")).href);
const comTela = ext.pinkExtras({ server: { command: "node", args: ["mcp.mjs", "--tela", "\\\\.\\pipe\\x", "k"] } });
const semTela = ext.pinkExtras({ server: { command: "node", args: ["mcp.mjs"] } });
out.instrComTela = comTela.instructions.includes("pink_pergunta");
out.instrSemTela = semTela.instructions.includes("pink_pergunta");
out.instrComTelaTambemTela = comTela.instructions.includes("pink_tela");

console.log(JSON.stringify(out));
