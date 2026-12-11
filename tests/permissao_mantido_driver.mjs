// driver do test_pink_permissao_mantido.py (1.0.80): permission(), claudeLaunch, claude mantido, setKeptModel e pink_permissao
// pelo pipe. Roda contra o pacote construído (argv[2]); processos falsos, sem agente de verdade.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { EventEmitter } from "node:events";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "permissao-mantido-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ext = await import(pathToFileURL(path.join(root, "examples", "extensions", "subagent", "external.ts")).href);
const agenteTs = await import(pathToFileURL(path.join(root, "extensions", "pink-agente.ts")).href);
const mcp = await import(pathToFileURL(path.join(root, "extensions", "pink-mcp-server.mjs")).href);
const out = {};
const parse = (r) => JSON.parse(r.content[0].text);
// o pink-ui instala __pinkPermissionMode como getter sem setter: redefine como valor configurável para o teste
Object.defineProperty(globalThis, "__pinkPermissionMode", { value: undefined, writable: true, configurable: true });

// 1) permission(): aprova, nega, sem janela, e o corpo mostrado
let visto = null;
globalThis.__pinkExternalAsk = async (titulo, corpo) => ((visto = { titulo, corpo }), true);
out.aprova = parse(await agenteTs.permission({ tool_name: "Bash", input: { command: "ls -la" } }));
out.aprovaCorpo = visto.corpo;
out.aprovaTitulo = visto.titulo;
globalThis.__pinkExternalAsk = async () => false;
out.nega = parse(await agenteTs.permission({ tool_name: "Write", input: { file_path: "C:/x/a.txt", content: "ok" } }));
delete globalThis.__pinkExternalAsk;
out.semJanela = parse(await agenteTs.permission({ tool_name: "Bash", input: { command: "rm -rf x" } }));
globalThis.__pinkExternalAsk = async (t, c) => ((visto = { titulo: t, corpo: c }), true);
await agenteTs.permission({ tool_name: "WebFetch", input: { url: "https://exemplo.test/p" } });
out.corpoUrl = visto.corpo;
await agenteTs.permission({ tool_name: "Edit", input: { path: "src/a.ts", old: 1 } });
out.corpoPath = visto.corpo;
await agenteTs.permission({ tool_name: "Other", input: { foo: 1 } });
out.corpoJson = visto.corpo;
out.entradaSemObjeto = parse(await agenteTs.permission({ tool_name: "Bash" }));
globalThis.__pinkExternalAsk = undefined;

// 2) claudeLaunch: --tela leva a flag e a ferramenta no allowedTools; sem --tela ou com "all", não leva
const agente = (args, modo) => ({ name: "T", command: "claude", model: "haiku", args: ["-p"], external: "claude", systemPrompt: "", fallback: [], source: "builtin", filePath: "t.md", description: "",
  extras: { mcp: { pink: { command: "node", args } }, instructions: "regras" } });
globalThis.__pinkPermissionMode = undefined;
const comTela = ext.claudeLaunch(agente(["mcp.mjs", "--tela", "\\\\.\\pipe\\x", "k"])).args;
out.flagComTela = comTela.includes("--permission-prompt-tool") && comTela[comTela.indexOf("--permission-prompt-tool") + 1] === "mcp__pink__pink_permissao";
out.allowedComTela = comTela.join(" ").includes("mcp__pink__pink_permissao");
const semTela = ext.claudeLaunch(agente(["mcp.mjs"])).args;
out.flagSemTela = semTela.includes("--permission-prompt-tool");
globalThis.__pinkPermissionMode = "all";
const modoAll = ext.claudeLaunch(agente(["mcp.mjs", "--tela", "p", "k"])).args;
out.flagModoAll = modoAll.includes("--permission-prompt-tool");
out.bypassModoAll = modoAll.includes("bypassPermissions");
globalThis.__pinkPermissionMode = undefined;

// 3) MCP pelo pipe: pink_permissao na lista, decisão como JSON, chave errada recusada
globalThis.__pinkExternalAsk = async () => true;
const pink = agenteTs.telaBridge(() => ({ hasUI: true, ui: {} }));
await new Promise((ok) => setTimeout(ok, 200));
const tela = mcp.telaBridge(pink.pipe, pink.key);
out.tools = (await mcp.handle({ method: "tools/list" }, undefined, tela)).tools.map((t) => t.name);
const dec = await mcp.handle({ method: "tools/call", params: { name: "pink_permissao", arguments: { tool_name: "Bash", input: { command: "echo oi" } } } }, undefined, tela);
out.decisaoPipe = JSON.parse(dec.content[0].text);
out.chaveErrada = await mcp.handle({ method: "tools/call", params: { name: "pink_permissao", arguments: { tool_name: "Bash", input: {} } } }, undefined, mcp.telaBridge(pink.pipe, "errada"));
pink.close();
delete globalThis.__pinkExternalAsk;

// 4) claude mantido: duas mensagens = um spawn; trocar o modelo reabre com --resume
const filhos = [];
function fakeSpawn(command, args) {
  const child = new EventEmitter();
  child.pid = undefined;
  child.exitCode = null;
  child.killed = false;
  child.args = args;
  child.writes = [];
  child.stdin = { write: (s) => child.writes.push(s), end: () => (child.ended = true) };
  child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  child.stderr = new EventEmitter();
  child.kill = () => { child.killed = true; child.exitCode = 0; child.emit("close", 0); };
  filhos.push(child);
  return child;
}
const vazio = () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } });
const resultado = (texto) => ({ type: "result", subtype: "success", is_error: false, result: texto, session_id: "S1", usage: { input_tokens: 1, output_tokens: 1 } });
const esperaPara = (fn, ms = 1500) => new Promise((ok, no) => { const t0 = Date.now(); const c = () => { if (fn()) return ok(); if (Date.now() - t0 > ms) return no(new Error("tempo")); setTimeout(c, 5); }; c(); });
const ag = (model) => ({ name: "Teste", command: "claude", model, args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", extras: undefined, fallback: [], source: "builtin", filePath: "x.md", description: "" });
const resume = { keep: true };
const p1 = ext.runExternal(ag("sonnet"), "um", os.tmpdir(), undefined, vazio(), () => {}, fakeSpawn, () => undefined, resume);
await esperaPara(() => filhos.length === 1 && filhos[0].writes.length === 1);
filhos[0].stdout.emit("data", JSON.stringify({ type: "system", subtype: "init", session_id: "S1" }) + "\n");
filhos[0].stdout.emit("data", JSON.stringify(resultado("1")) + "\n");
await p1;
const p2 = ext.runExternal(ag("sonnet"), "dois", os.tmpdir(), undefined, vazio(), () => {}, fakeSpawn, () => undefined, resume);
await esperaPara(() => filhos[0].writes.length === 2);
filhos[0].stdout.emit("data", JSON.stringify(resultado("2")) + "\n");
await p2;
out.mantido = { spawns: filhos.length, mensagens: filhos[0].writes.length };
const p3 = ext.runExternal(ag("haiku"), "tres", os.tmpdir(), undefined, vazio(), () => {}, fakeSpawn, () => undefined, resume);
await esperaPara(() => filhos.length === 2 && filhos[1].writes.length === 1);
filhos[1].stdout.emit("data", JSON.stringify(resultado("3")) + "\n");
await p3;
out.trocaModelo = { spawns: filhos.length, antigoFechado: filhos[0].killed || Boolean(filhos[0].ended), resume: filhos[1].args.includes("--resume") && filhos[1].args[filhos[1].args.indexOf("--resume") + 1] === "S1" };

// 5) troca ao vivo: setKeptModel
out.semProcesso = ext.setKeptModel({}, ag("haiku"));
const vivoClaude = { claude: true, child: { exitCode: null, killed: false, stdin: { write() {} } } };
out.claudeVivo = ext.setKeptModel({ live: vivoClaude }, ag("opus"));
out.codexVivo = ext.setKeptModel({ live: { codex: true, child: { exitCode: null, killed: false } } }, { ...ag("gpt-6-terra"), external: "codex" });
const acpCliente = { request: () => Promise.resolve({}) };
out.acpVivo = ext.setKeptModel({ live: { child: { exitCode: null, killed: false }, client: acpCliente, sessionId: "s", model: "a" } }, { ...ag("modelo-b"), external: "acp" });
out.processoMorto = ext.setKeptModel({ live: { claude: true, child: { exitCode: 0, killed: false } } }, ag("opus"));

console.log(JSON.stringify(out));
