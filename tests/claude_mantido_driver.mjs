// driver do test_pink_claude_mantido.py: runExternal/openClaude de extensions/pink-external-agents.ts com spawn falso.
// Uso: node claude_mantido_driver.mjs <pink root> [real]. "real": roda o claude de verdade (haiku) em duas mensagens.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { EventEmitter } from "node:events";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const modo = process.argv[3] ?? "falso";
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "claude-mantido-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ext = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const out = {};

// processo falso: stdin grava o que chega; stdout Ã© onde o teste "fala" como o claude
const filhos = [];
function fakeSpawn(command, args, opts) {
  const child = new EventEmitter();
  child.pid = undefined; // sem pid: o closeKept forÃ§ado nÃ£o chama o taskkill de verdade
  child.exitCode = null;
  child.killed = false;
  child.args = args;
  child.writes = [];
  child.stdin = { write: (s) => child.writes.push(s), end: () => (child.ended = true) };
  child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  child.stderr = new EventEmitter();
  child.kill = () => {
    child.killed = true;
    child.exitCode = 0;
    child.emit("close", 0);
  };
  filhos.push(child);
  return child;
}
const fala = (child, evento) => child.stdout.emit("data", JSON.stringify(evento) + "\n");
const linhas = (child) => child.writes.map((w) => { try { return JSON.parse(w); } catch { return w; } });
const agente = (model) => ({ name: "Teste", command: "claude", model, args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", extras: undefined, fallback: [], source: "builtin", filePath: "teste.md", description: "" });
const esperaPara = (fn, ms = 1000) => new Promise((ok, no) => {
  const t0 = Date.now();
  const cheque = () => { if (fn()) return ok(); if (Date.now() - t0 > ms) return no(new Error("tempo")); setTimeout(cheque, 5); };
  cheque();
});
const vazio = () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } });
const resultado =(texto = "ok") => ({ type: "result", subtype: "success", is_error: false, result: texto, session_id: "S1", usage: { input_tokens: 1, output_tokens: 1 } });

if (modo === "falso") {
  // 1) duas mensagens no mesmo resume.keep: um spawn, duas linhas user, sem fechar
  const resume = { keep: true };
  const r1 = vazio();
  const p1 = ext.runExternal(agente("sonnet"), "um", os.tmpdir(), undefined, r1, () => {}, fakeSpawn, () => undefined, resume);
  await esperaPara(() => filhos.length === 1 && filhos[0].writes.length === 1);
  const f = filhos[0];
  fala(f, { type: "system", subtype: "init", session_id: "S1" });
  fala(f, resultado("primeiro"));
  const rr1 = await p1;
  const r2 = vazio();
  const p2 = ext.runExternal(agente("sonnet"), "dois", os.tmpdir(), undefined, r2, () => {}, fakeSpawn, () => undefined, resume);
  await esperaPara(() => f.writes.length === 2);
  fala(f, resultado("segundo"));
  const rr2 = await p2;
  out.c1 = {
    spawns: filhos.length,
    linhas: linhas(f).map((l) => ({ type: l.type, texto: l.message?.content?.[0]?.text })),
    fechou: Boolean(f.ended) || f.killed,
    stop1: rr1.stopReason, stop2: rr2.stopReason,
    viva: f.exitCode == null,
    liveMantido: resume.live?.child === f,
    idSessao: resume.id,
  };
  // 2) mudar o modelo: fecha o processo antigo e abre outro com --resume <id>
  const r3 = vazio();
  const p3 = ext.runExternal(agente("haiku"), "tres", os.tmpdir(), undefined, r3, () => {}, fakeSpawn, () => undefined, resume);
  await esperaPara(() => filhos.length === 2 && filhos[1].writes.length === 1);
  const g = filhos[1];
  fala(g, resultado("terceiro"));
  await p3;
  out.c2 = {
    spawns: filhos.length,
    antigoFechado: f.killed || Boolean(f.ended),
    novoArgs: g.args.join(" "),
    temResume: g.args.includes("--resume") && g.args[g.args.indexOf("--resume") + 1] === "S1",
    modeloNovo: g.args[g.args.indexOf("--model") + 1],
  };

  // 3) evento sem turno aberto: vai para late.fresh(); o result chama deliver uma vez
  const entregas = [];
  const late = { fresh: () => ({ messages: [], stderr: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, stopReason: undefined }), deliver: (r) => entregas.push(r) };
  const resume3 = { keep: true, late };
  const r4 = vazio();
  const p4 = ext.runExternal(agente("sonnet"), "quatro", os.tmpdir(), undefined, r4, () => {}, fakeSpawn, () => undefined, resume3);
  await esperaPara(() => filhos.length === 3 && filhos[2].writes.length === 1);
  const h = filhos[2];
  fala(h, resultado("quarto"));
  await p4;
  // a partir daqui, sem turno: o worker respondeu sozinho
  fala(h, { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "A tarefa em segundo plano terminou" }] } });
  fala(h, resultado("tarde"));
  out.c3 = { entregas: entregas.length, textoEntregue: entregas[0]?.messages?.map((m) => m.text ?? m.content?.[0]?.text).join("|") ?? null };

  // 4) Esc: manda control_request interrupt; com result o processo segue vivo; sem result em 8 s, closeKept force
  const captura = [];
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms === 8000 ? (captura.push(fn), { unref() {}, ref() {} }) : realSetTimeout(fn, ms, ...rest));
  try {
    const ac = new AbortController();
    const resume4 = { keep: true };
    const r5 = vazio();
    const p5 = ext.runExternal(agente("sonnet"), "cinco", os.tmpdir(), ac.signal, r5, () => {}, fakeSpawn, () => undefined, resume4);
    await esperaPara(() => filhos.length === 4 && filhos[3].writes.length === 1);
    const i = filhos[3];
    ac.abort();
    const interrupt = linhas(i).some((l) => l?.type === "control_request" && l.request?.subtype === "interrupt");
    fala(i, resultado("interrompido"));
    const erroEsc = await p5.then(() => null, (e) => String(e.message));
    out.c4a = { interrupt, vivoAposResult: !i.killed, erro: erroEsc, timerAgendado: captura.length };

    // 4b) sem result: o prazo de 8 s roda e fecha Ã  forÃ§a
    const ac2 = new AbortController();
    const resume5 = { keep: true };
    const p6 = ext.runExternal(agente("sonnet"), "seis", os.tmpdir(), ac2.signal, vazio(), () => {}, fakeSpawn, () => undefined, resume5);
    await esperaPara(() => filhos.length === 5 && filhos[4].writes.length === 1);
    const j = filhos[4];
    ac2.abort();
    const antes = j.killed;
    captura[captura.length - 1]?.(); // o prazo de 8 s disparou
    const erroForca = await p6.then(() => null, (e) => String(e.message));
    out.c4b = { antesDoPrazoMorto: antes, depoisMorto: j.killed, liveLimpo: resume5.live === undefined, erro: erroForca };
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }

  // 5) processo sai no meio do turno: turno termina com stopReason error e resume.live limpo
  const resume6 = { keep: true };
  const r7 = vazio();
  const p7 = ext.runExternal(agente("sonnet"), "sete", os.tmpdir(), undefined, r7, () => {}, fakeSpawn, () => undefined, resume6);
  await esperaPara(() => filhos.length === 6 && filhos[5].writes.length === 1);
  const k = filhos[5];
  k.exitCode = 1;
  k.emit("close", 1);
  const rr7 = await p7;
  out.c5 = { stopReason: rr7.stopReason, erro: String(rr7.errorMessage ?? "").slice(0, 60), liveLimpo: resume6.live === undefined };
}

if (modo === "real") {
  // 7) ponta a ponta com o claude de verdade (haiku), no mesmo processo: turno 1 e turno 2
  const { execFileSync } = await import("node:child_process");
  const claude = execFileSync(process.platform === "win32" ? "where" : "which", ["claude"], { encoding: "utf8" }).split(/\r?\n/).find(Boolean)?.trim();
  const agent = { name: "Haiku", command: claude, model: "haiku", args: ["-p", "--output-format", "stream-json", "--verbose"], external: "claude", systemPrompt: "", extras: undefined, fallback: [], source: "builtin", filePath: "x.md", description: "" };
  const resume = { keep: true };
  const t1 = vazio();
  await ext.runExternal(agent, "Responda sÃ³: ok", os.tmpdir(), undefined, t1, () => {}, undefined, () => undefined, resume);
  const viva = resume.live?.child;
  const pidDepois = viva?.pid;
  const t2 = vazio();
  await ext.runExternal(agent, "Responda sÃ³: segunda", os.tmpdir(), undefined, t2, () => {}, undefined, () => undefined, resume);
  out.real = {
    t1Stop: t1.stopReason, t2Stop: t2.stopReason,
    t1Texto: t1.messages.flatMap((m) => (m.content ?? []).map((p) => p.text ?? "")).join(" ").slice(0, 80),
    t2Texto: t2.messages.flatMap((m) => (m.content ?? []).map((p) => p.text ?? "")).join(" ").slice(0, 80),
    mesmoProcesso: Boolean(viva) && resume.live?.child === viva,
    pid: pidDepois ?? null,
  };
  ext.closeKept(resume, true);
}

console.log(JSON.stringify(out));

