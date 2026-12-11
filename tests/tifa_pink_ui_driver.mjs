// driver de teste (Tifa, 1.0.84-1.0.88): funcoes de extensions/pink-ui.ts e o handler "input" do install().
// Uso: node tifa_pink_ui_driver.mjs <pink root> <pasta com png de teste> <pasta com arquivo grande>
// Saida: uma linha JSON com os resultados (sem chave de API, sem ~/.pink: PINK_CODING_AGENT_DIR isolado).
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const [root, dir, big] = process.argv.slice(2);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tifa-ui-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);
const out = {};
const png = path.join(dir, "teste imagem.png");
const png2 = path.join(dir, "outra.png");
const pdf = path.join(dir, "doc.pdf");
fs.writeFileSync(pdf, "x");
fs.copyFileSync(png, png2);
const inexistente = path.join(dir, "nao-existe.png");

// imagesFromPaths
const resumo = (r) => (r ? { text: r.text, n: r.images.length, mimes: r.images.map((i) => i.mimeType), bytes: r.images.map((i) => Buffer.from(i.data, "base64").length) } : null);
out.semAspas = resumo(ui.imagesFromPaths(png));
out.comAspas = resumo(ui.imagesFromPaths(`"${png}"`));
out.aspasSimples = resumo(ui.imagesFromPaths(`'${png}'`));
out.varios = resumo(ui.imagesFromPaths(`veja ${png} e "${png2}" ok`));
out.inexistente = resumo(ui.imagesFromPaths(`${inexistente} fim`));
out.naoImagem = resumo(ui.imagesFromPaths(`${pdf}`));
out.grande = resumo(ui.imagesFromPaths(big ? `${big}` : `${pdf}`));
out.comIndice = resumo(ui.imagesFromPaths(png, 2));
out.textoSemCaminho = resumo(ui.imagesFromPaths("so texto"));

// pastedImagePath
out.colaCaminho = ui.pastedImagePath(png);
out.colaComAspas = ui.pastedImagePath(`"${png}"`);
out.colaComEspacos = ui.pastedImagePath(`  ${png}  `);
out.colaInexistente = ui.pastedImagePath(inexistente);
out.colaNaoImagem = ui.pastedImagePath(pdf);
out.colaFrase = ui.pastedImagePath(`veja ${png}`);
out.colaGrande = big ? ui.pastedImagePath(big) : "sem arquivo";

// externalModelName / externalModel
out.nomes = {
	sonnet: ui.externalModelName("sonnet"),
	claudeSonnet: ui.externalModelName("claude-sonnet-5-5"),
	opus: ui.externalModelName("claude-opus-5-0-20260101"),
	haiku: ui.externalModelName("claude-haiku-5-5"),
	gpt: ui.externalModelName("gpt-6.1-terra"),
	vazio: ui.externalModelName(""),
	nulo: ui.externalModelName(undefined),
};
out.externalModel = ui.externalModel({ name: "claude", model: "claude-sonnet-5-5" });
out.externalModelVazio = ui.externalModel({ name: "claude", model: "" });
out.externalModelGpt = ui.externalModel({ name: "codex", model: "gpt-6.1-terra" });

// handler "input": fake pink que guarda o handler
let handler;
const fakePink = new Proxy({ on: (ev, fn) => { if (ev === "input") handler = fn; }, exec: () => Promise.resolve({ stdout: "" }) }, { get: (t, p) => (p in t ? t[p] : () => undefined) });
const fakeCtx = { cwd: scratch, hasUI: false, ui: {} };
try {
	ui.install(fakePink, fakeCtx, { CustomEditor: class {}, SessionManager: class {}, version: "t" });
} catch (e) {
	out.installErro = String(e?.message ?? e).slice(0, 120);
}
const marker = (r) => (r ? r.action : null);
const ev = (text, images) => ({ source: "user", text, images });
if (handler) {
	globalThis.__pinkPasteImage(png);
	out.pastaInput = handler(ev("[Image #1] explique"));
	delete globalThis.__pinkExternalAgent;
	// marcador de colagem, sem agente externo
	const p = globalThis.__pinkPasteImage(png);
	out.marcadorDevolvido = p;
	out.inputComMarcador = handler(ev(`${p} explique`));
	// caminho digitado direto, sem marcador
	out.inputCaminhoDigitado = handler(ev(`${png} o que e isso`));
	// com agente externo ligado: o caminho fica como texto
	globalThis.__pinkExternalAgent = { name: "claude", model: "sonnet" };
	const p2 = globalThis.__pinkPasteImage(png);
	out.externoMarcadorDevolvido = p2;
	out.externoInput = handler(ev(`${p2} explique`));
	out.externoCaminhoDigitado = handler(ev(`${png} o que e isso`));
	delete globalThis.__pinkExternalAgent;
} else {
	out.semHandler = true;
}
console.log(JSON.stringify(out, null, 0));
