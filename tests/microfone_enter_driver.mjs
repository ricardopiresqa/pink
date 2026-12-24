// Ditado do Pink com o Enter (owner 2026-12-11): a gravação para, a caixa limpa e a transcrição que chega depois não volta.
// Motor e microfone são falsos (sem microfone real). Uso: node microfone_enter_driver.mjs <url do pink-microfone.ts> <pasta da casa falsa>
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

const [micUrl, home] = process.argv.slice(2);
const mic = await import(micUrl);
const env = { PINK_CODING_AGENT_DIR: home };
const dir = mic.micDir(env);
const touch = (file) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, "x"));
for (const name of mic.ENGINE) touch(path.join(dir, "node_modules", name, "package.json"));
touch(path.join(dir, "node_modules", "decibri", "models", "silero_vad.onnx"));
touch(path.join(dir, "cohere", "cohere-transcribe-2.0-nano-Q8_0.gguf"));

const mics = [];
class Microphone extends EventEmitter {
	constructor(opts) { super(); this.opts = opts; this.stopped = false; mics.push(this); }
	stop() { this.stopped = true; }
}
// VAD falso: trecho de voz é o que passa de 0,3 de amplitude; o silêncio fecha o trecho
class Vad {
	constructor() { this.done = []; this.cur = []; this.on = false; }
	acceptWaveform(w) {
		if (w.some((x) => Math.abs(x) > 0.3)) { this.on = true; this.cur.push(...w); }
		else if (this.on) this.close();
	}
	close() { this.done.push({ samples: Float32Array.from(this.cur) }); this.cur = []; this.on = false; }
	isDetected() { return this.on; }
	isEmpty() { return this.done.length === 0; }
	front() { return this.done[0]; }
	pop() { this.done.shift(); }
	flush() { if (this.on) this.close(); }
}
// o reconhecedor só termina de decodificar quando o teste solta: é a transcrição "tardia"
let hold = null;
const sherpa = { Vad };
// transcribe-cpp (Cohere Transcribe 2.0 Nano): TranscribeModel.load(arquivo) -> m.transcribe(amostras) -> { text }
const transcribe = {
	TranscribeModel: {
		load: async () => ({ transcribe: async (samples) => { if (hold) await hold(); return { text: ` fala${Math.round(samples.length / 1600)} ` }; } }),
	},
};

let clock = 10_000;
const m = mic.createMicrofone({ env, load: () => ({ sherpa, decibri: { Microphone }, transcribe }), now: () => clock, every: () => ({}), stopEvery: () => {} });
const pcm = (seconds, loud) => {
	const b = Buffer.alloc(Math.round(seconds * 16000) * 2);
	if (loud) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(i % 2 ? 20000 : -20000, i * 2);
	return b;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

// caixa falsa: conta as escritas (texto que volta para a caixa depois do Enter é o defeito)
const editor = {
	text: "", writes: 0, sent: [],
	getText() { return this.text; },
	setText(t) { this.text = t; this.writes++; },
	handleInput(data) {
		if (data !== "\r") return;
		if (this.text.trim()) this.sent.push(this.text);
		this.text = "";
		this.writes++;
	},
};
// o que o pink-ui faz no Enter e no ctrl+enter: para o ditado (abandon) e só então envia a caixa
const enter = (busy = false) => {
	if (editor.text.trim()) m.abandon();
	if (busy) { (editor.queue ??= []).push(editor.text); editor.text = ""; editor.writes++; return; }
	editor.handleInput("\r");
};

const out = {};
await m.act("start", editor, () => {});
out.started = m.view().state;

// trecho 1: fala, o VAD fecha, o texto entra na caixa
mics[0].emit("data", pcm(0.5, true));
mics[0].emit("data", pcm(0.3, false));
for (let i = 0; i < 5; i++) await tick();
out.boxBeforeEnter = editor.text;

// trecho 2: fala e fica com a transcrição ainda não terminada quando a pessoa aperta Enter
let release;
hold = () => new Promise((r) => (release = r));
mics[0].emit("data", pcm(0.5, true));
mics[0].emit("data", pcm(0.3, false));
for (let i = 0; i < 3; i++) await tick();
const before = editor.text;
const writesAtEnter = editor.writes;
enter();
const writesAfterEnter = editor.writes;
out.sent1 = editor.sent.slice();
out.stateAfterEnter = m.view().state;
out.micStopped = mics[0].stopped;
out.boxAfterEnter = editor.text;
out.sentBeforeEnter = before;
// a transcrição que chega depois do Enter não pode pôr o texto de volta
release();
for (let i = 0; i < 5; i++) await tick();
out.boxAfterLate = editor.text;
out.writesAfterLate = editor.writes - writesAfterEnter; // só a limpeza do Enter escreve na caixa; a tardia não
out.writesEnterOnly = writesAfterEnter - writesAtEnter;
out.stateAfterLate = m.view().state;

// ctrl+enter, com o agente ocupado: a mensagem entra na fila e a gravação também para
hold = null;
await m.act("start", editor, () => {});
out.restarted = m.view().state;
out.mics = mics.length;
mics[1].emit("data", pcm(0.5, true));
mics[1].emit("data", pcm(0.3, false));
for (let i = 0; i < 5; i++) await tick();
out.boxBeforeBusy = editor.text;
enter(true);
out.queued = editor.queue ?? [];
out.stateAfterBusy = m.view().state;
out.micStoppedBusy = mics[1].stopped;
for (let i = 0; i < 3; i++) await tick();
out.boxAfterBusy = editor.text;

// o botão "➤ enviar" continua mandando o texto uma vez (para, deixa na caixa e envia)
await m.act("start", editor, () => {});
mics[2].emit("data", pcm(0.5, true));
mics[2].emit("data", pcm(0.3, false));
for (let i = 0; i < 5; i++) await tick();
await m.act("send", editor, () => {});
out.sentByButton = editor.sent.slice(1);
out.boxAfterButton = editor.text;

console.log(JSON.stringify(out));
