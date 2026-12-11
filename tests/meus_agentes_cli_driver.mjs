// driver do test_pink_meus_agentes_via_cli.py: asOpencode de extensions/pink-external-agents.ts com PATH falso
// (claude e codex, ou nenhum). Uso: node meus_agentes_cli_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meus-agentes-cli-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);

// PATH falso: uma pasta com claude e codex (e os .cmd/.exe, para o Windows); outra vazia
const bin = path.join(scratch, "bin");
const vazio = path.join(scratch, "vazio");
fs.mkdirSync(bin, { recursive: true });
fs.mkdirSync(vazio, { recursive: true });
for (const nome of ["claude", "claude.exe", "claude.cmd", "codex", "codex.exe", "codex.cmd", "opencode", "opencode.cmd"]) fs.writeFileSync(path.join(bin, nome), "");
const comPrograma = { PATH: bin, Path: bin };
const semPrograma = { PATH: vazio, Path: vazio };

const agente = (model, fallback = "") => ({
  name: "Teste",
  description: "agente de teste",
  model,
  systemPrompt: "corpo",
  filePath: path.join(scratch, "teste.md"),
  external: undefined,
});
const lerReserva = (linha) => () => `---\nname: Teste\nfallback: "${linha}"\n---\ncorpo\n`;

const out = {};
const resumo = (a) => (a ? { external: a.external, model: a.model, args: a.args, fallback: a.fallback, filePath: a.filePath ? path.basename(a.filePath) : undefined } : null);

// 1) claude/sonnet e codex/gpt-6.1-terra com o programa no PATH
out.claudeSonnet = resumo(ext.asOpencode(agente("claude/sonnet"), comPrograma, lerReserva("")));
out.codexTerra = resumo(ext.asOpencode(agente("codex/gpt-6.1-terra"), comPrograma, lerReserva("")));

// 2) sem o programa no PATH: cai no caminho normal
out.semClaude = ext.asOpencode(agente("claude/sonnet"), semPrograma, lerReserva("")) ?? null;
out.semCodex = ext.asOpencode(agente("codex/gpt-6.1-terra"), semPrograma, lerReserva("")) ?? null;

// 3) reserva: o mesmo programa (codex) fica; opencode e cline saem. Agente opencode mantém o comportamento antigo.
out.reservaCodex = resumo(ext.asOpencode(agente("codex/gpt-6-terra"), comPrograma, lerReserva("codex/gpt-6-luna, opencode/x, cline/y")))?.fallback;
out.reservaClaudeNaoMisturaCodex = resumo(ext.asOpencode(agente("claude/sonnet"), comPrograma, lerReserva("codex/gpt-6-luna, claude/haiku")))?.fallback;
out.reservaOpencode = resumo(ext.asOpencode(agente("opencode/x"), comPrograma, lerReserva("codex/gpt-6-luna, opencode/y, cline/z")))?.fallback;

// 4) modelos do próprio Pink continuam fora (openai-codex/ não é codex/)
out.anthropic = ext.asOpencode(agente("anthropic/claude-sonnet"), comPrograma, lerReserva("")) ?? null;
out.openaiCodex = ext.asOpencode(agente("openai-codex/gpt-5"), comPrograma, lerReserva("")) ?? null;
out.cline = ext.asOpencode(agente("cline/y"), comPrograma, lerReserva("")) ?? null;

// viaAgent: a referência certa para cada prefixo
out.viaClaude = ext.viaAgent("claude/haiku") ?? null;
out.viaCodex = ext.viaAgent("codex/gpt-6-luna") ?? null;
out.viaOpenai = ext.viaAgent("openai-codex/gpt-5") ?? null;

console.log(JSON.stringify(out));
