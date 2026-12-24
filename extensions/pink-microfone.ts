// Microfone opcional (owner 2026-11-25): o botão "◉ falar" na caixa de digitar grava, a fala vira texto ao vivo na caixa,
// e "‖ pausar", "■ parar" (o texto fica na caixa) e "➤ enviar" (manda ao agente). O modelo é o Cohere Transcribe 2.0 Nano
// (Apache-2.0), lido pelo transcribe-cpp (MIT, o motor do Handy); o áudio nunca sai da máquina. O sherpa-onnx fica só no VAD.
// Nada vem instalado: /microfone instalar (com o ok da pessoa) põe em ~/.pink/agent/microfone o motor (pelo npm ci do lock que
// vem com o Pink, conferido pelo sha512 de cada pacote) e o modelo (aproveita o arquivo que o Handy já baixou, conferido pelo
// SHA-256; senão baixa do Hugging Face). O VAD (Silero) é o que vem dentro do decibri.
import { spawn } from "node:child_process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Choice, choose, completeFrom, t, unknown } from "./pink-i18n.ts";

export const MODEL = {
	name: "cohere-transcribe-2.0-nano-q8_0",
	repo: "handy-computer/cohere-transcribe-2.0-nano-gguf",
	rev: "e964315c3683c5c767418452ccce0819f455ac11",
	file: "cohere-transcribe-2.0-nano-Q8_0.gguf",
	url: "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q8_0.gguf",
	sha256: "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
	bytes: 527797280,
};
// o Parakeet (versão anterior) fica nesta pasta até a pessoa dizer sim para trocar
export const OLD_MODEL_FILES = ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"];
export const ENGINE = ["sherpa-onnx-node", "decibri", "transcribe-cpp"];
export const SAMPLE_RATE = 16000;
const WINDOW = 512; // o Silero VAD lê janelas de 512 amostras a 16 kHz
const PARTIAL_MS = 1200; // de quanto em quanto tempo a fala em curso é transcrita de novo (o texto "ao vivo")
// marca de carga em "auto", uma por processo (carregando-<pid>): se o processo morreu com ela, a placa de vídeo derrubou o Pink
const MARK = "carregando-";
export const SIZE_MB = 600; // motor (~99 MB, com o sherpa do VAD) + modelo (~503 MB), medido numa instalação; para a pergunta de instalar

export const micDir = (env = process.env) => path.join(env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent"), "microfone");
const modelDir = (env = process.env) => path.join(micDir(env), "cohere");
const modelFile = (env = process.env) => path.join(modelDir(env), MODEL.file);
const oldModelDir = (env = process.env) => path.join(micDir(env), "model");
const vadModel = (env = process.env) => path.join(micDir(env), "node_modules", "decibri", "models", "silero_vad.onnx");
// o arquivo que o Handy já baixou (cache do Hugging Face, revisão fixa): só é lido e ligado; nada dele muda ou some
export const handyCopy = (env = process.env) =>
	path.join(env.HF_HOME ? path.join(env.HF_HOME, "hub") : path.join(os.homedir(), ".cache", "huggingface", "hub"), `models--${MODEL.repo.replace("/", "--")}`, "snapshots", MODEL.rev, MODEL.file);

export function installed(env = process.env, exists = fs.existsSync): boolean {
	const dir = micDir(env);
	return ENGINE.every((name) => exists(path.join(dir, "node_modules", name, "package.json"))) && exists(modelFile(env)) && exists(vadModel(env));
}
// instalação do Parakeet (versão anterior): o Pink avisa para trocar, em vez de sumir em silêncio
export const hasOldModel = (env = process.env, exists = fs.existsSync) => exists(path.join(oldModelDir(env), OLD_MODEL_FILES[0]));

const lockFile = () => path.join(path.dirname(fileURLToPath(import.meta.url)), "pink-microfone-lock.json");

type Fetch = (url: string, init?: any) => Promise<any>;
type Run = (cmd: string, args: string[], opts: { cwd: string; shell: boolean; timeout: number }) => Promise<{ status: number | null; stderr: string; error?: any }>;

// npm assíncrono: a janela não congela enquanto o npm roda; a saída de erro fica guardada (a causa está nela)
const runAsync: Run = (cmd, args, opts) =>
	new Promise((resolve) => {
		// com shell (Windows: npm é um .cmd) o comando vai como texto; os argumentos são constantes do código, nada do usuário
		const opcoes = { cwd: opts.cwd, shell: opts.shell, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] as ["ignore", "ignore", "pipe"] };
		const child = opts.shell ? spawn([cmd, ...args].join(" "), opcoes) : spawn(cmd, args, opcoes);
		let stderr = "";
		child.stderr.on("data", (d) => {
			if (stderr.length < 20_000) stderr += d;
		});
		// no Windows o npm é um cmd que abre node: taskkill /T leva a árvore toda, não só o cmd
const matar = () => (process.platform === "win32" && child.pid ? spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()) : child.kill());
const timer = setTimeout(matar, opts.timeout);
		child.on("error", (error) => {
			clearTimeout(timer);
			resolve({ status: null, stderr, error });
		});
		child.on("close", (status) => {
			clearTimeout(timer);
			resolve({ status, stderr });
		});
	});

// o motor só tem build para estes sistemas (no lock, com os opcionais da plataforma). Recusa antes de baixar qualquer coisa
const glibc = () => {
	try {
		return Boolean(process.report?.getReport?.().header?.glibcVersionRuntime);
	} catch {
		return false;
	}
};
export function suporte({ platform = process.platform, arch = process.arch, glibcOk = glibc(), node = process.versions.node } = {}): string | undefined {
	if (Number(String(node).split(".")[0]) < 22) return t(`o motor precisa do Node 22 ou mais novo (este é ${node})`, `el motor necesita Node 22 o más nuevo (este es ${node})`, `the engine needs Node 22 or newer (this is ${node})`);
	const ok = (platform === "darwin" && arch === "arm64") || (platform === "win32" && arch === "x64") || (platform === "linux" && (arch === "x64" || arch === "arm64") && glibcOk);
	if (ok) return undefined;
	const sistema = `${platform} ${arch}${platform === "linux" && !glibcOk ? " (musl)" : ""}`;
	return t(`não há motor do microfone para ${sistema}; funciona em Mac com Apple Silicon, Windows x64 e Linux x64 ou arm64 com glibc. Nada foi baixado`, `no hay motor del micrófono para ${sistema}; funciona en Mac con Apple Silicon, Windows x64 y Linux x64 o arm64 con glibc. No se descargó nada`, `there is no microphone engine for ${sistema}; it works on Mac with Apple Silicon, Windows x64 and Linux x64 or arm64 with glibc. Nothing was downloaded`);
}
// a causa útil: as linhas de erro (ou as últimas), sem caminho enorme
export function resumo(texto: unknown, limite = 240): string {
	const linhas = String(texto ?? "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/complete log|log files|\bhelp\b|npm error Note/i.test(l));
	// a linha "npm error code X" é a causa; o resto do npm (ajuda, caminho do log) não entra
const codigo = linhas.filter((l) => /error code/i.test(l));
	const erros = codigo.length ? codigo : linhas.filter((l) => /\berr!|\berror\b/i.test(l));
	return (erros.length ? erros : linhas).slice(-2).join(" · ").replace(/[A-Za-z]:\\\S+|\/\S{30,}/g, "…").slice(0, limite);
}
export function mensagem(erro: any): string {
	const base = resumo(erro?.message ?? erro);
	const causa = erro?.cause ? resumo(erro.cause?.message ?? erro.cause) : "";
	return causa && causa !== base ? `${base} (${causa})` : base;
}
const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e: any) {
		return e?.code === "EPERM";
	}
};
// a placa de vídeo derrubou o processo (o "auto" caiu sem terminar): a CPU fica até a pessoa reinstalar (/microfone instalar)
const PLACA_FALHOU = `${MARK}cpu`;
export const placaFalhou = (env = process.env) => fs.existsSync(path.join(micDir(env), PLACA_FALHOU));

// o modelo vai para o disco em pedaços (são ~528 MB: nada de guardar tudo na memória); erro de disco ou de rede apaga o parcial
async function download(url: string, file: string, fetcher: Fetch, progress?: (percent: number) => void): Promise<string> {
	const response = await fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(60 * 60_000) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const hash = crypto.createHash("sha256");
	let got = 0;
	let shown = -1;
	const conta = new Transform({
		transform(chunk: Buffer, _enc, cb) {
			got += chunk.length;
			if (got > MODEL.bytes * 1.05) return cb(new Error(t("o download é maior que o esperado", "la descarga es más grande de lo esperado", "the download is larger than expected")));
			hash.update(chunk);
			const percent = Math.floor((got / MODEL.bytes) * 10) * 10;
			if (percent !== shown) progress?.((shown = percent));
			cb(null, chunk);
		},
	});
	try {
		await pipeline(Readable.fromWeb(response.body as any), conta, fs.createWriteStream(file));
	} catch (error) {
		try {
			fs.rmSync(file, { force: true });
		} catch {}
		throw error;
	}
	return hash.digest("hex");
}

async function hashFile(file: string): Promise<string> {
	const hash = crypto.createHash("sha256");
	for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
	return hash.digest("hex");
}

// ordem: suporte e trava; o motor (npm ci, com os opcionais da plataforma) numa pasta de trabalho; o modelo (do Handy ou download);
// o motor e o modelo abertos de verdade; só então a troca. Uma falha em qualquer etapa deixa a instalação anterior como está
const SWEEP_AGE_MS = 2 * 60 * 60_000; // baixando-* e cópias .antigo-* só saem depois de 2 h: outra aba pode estar usando
// varre o que sobrou de uma instalação que não terminou; o que ainda pode estar em uso fica
const sweep = (folder: string, match: RegExp) => {
	if (!fs.existsSync(folder)) return;
	for (const name of fs.readdirSync(folder)) {
		const full = path.join(folder, name);
		try {
			const stamp = /\.antigo-(\d+)$/.exec(name)?.[1];
			const age = stamp ? Date.now() - Number(stamp) : Date.now() - fs.statSync(full).mtimeMs;
			if (match.test(name) && age > SWEEP_AGE_MS) fs.rmSync(full, { recursive: true, force: true });
		} catch {} // o que não sai fica para a próxima instalação
	}
};
const LOCK = "instalando.lock";
// uma instalação por vez: o arquivo guarda o pid de quem instala; pid morto deixa a trava para trás
export function travar(env = process.env): (() => void) | undefined {
	const file = path.join(micDir(env), LOCK);
	for (let tentativa = 0; tentativa < 2; tentativa++) {
		try {
			fs.writeFileSync(file, String(process.pid), { flag: "wx" });
			return () => fs.rmSync(file, { force: true });
		} catch (error: any) {
			if (error?.code !== "EEXIST") throw error;
			// trava vazia, ilegível, com pid que não vale ou com mais de 2 h é de instalação morta; pid vivo (inclusive este) segura
			let dono = NaN;
			let idade = Infinity;
			try {
				dono = Number(fs.readFileSync(file, "utf8"));
				idade = Date.now() - fs.statSync(file).mtimeMs;
			} catch {}
			if (Number.isInteger(dono) && dono > 1 && idade <= 2 * 60 * 60_000 && alive(dono)) return undefined;
			fs.rmSync(file, { force: true });
		}
	}
	return undefined;
}
// a troca pode ter morrido no meio (processo caiu): a cópia .antigo volta ao lugar do item que sumiu, em vez de ser apagada
export function recuperar(env = process.env) {
	const dir = micDir(env);
	for (const live of [path.join(dir, "node_modules"), modelFile(env), path.join(dir, "package.json"), path.join(dir, "package-lock.json")]) {
		const pasta = path.dirname(live);
		if (fs.existsSync(live) || !fs.existsSync(pasta)) continue;
		const base = path.basename(live);
		const copias = fs
			.readdirSync(pasta)
			.filter((n) => n.startsWith(`${base}.antigo-`))
			.map((n) => ({ n, quando: Number(/\.antigo-(\d+)$/.exec(n)?.[1] ?? 0) }))
			.sort((a, b) => b.quando - a.quando);
		if (copias.length) fs.renameSync(path.join(pasta, copias[0].n), live);
	}
}
// abre o motor e o modelo de verdade (CPU, um silêncio) e o VAD: se algo não abre neste sistema, nada da instalação anterior sai
export async function provarMotor(root: string, modelo: string): Promise<void> {
	const eng = await loadEngineAt(root);
	const m = await eng.transcribe.TranscribeModel.load(modelo, { backend: "cpu" });
	try {
		await m.transcribe(new Float32Array(SAMPLE_RATE), {});
	} finally {
		m.dispose?.();
	}
	void new eng.sherpa.Vad({ sileroVad: { model: path.join(root, "node_modules", "decibri", "models", "silero_vad.onnx"), threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.25, windowSize: WINDOW, maxSpeechDuration: 20 }, sampleRate: SAMPLE_RATE, numThreads: 1, debug: 0 }, 60);
}

export async function install({ env = process.env, fetcher = globalThis.fetch as unknown as Fetch, sync = runAsync, probe = provarMotor, progress = undefined as ((text: string) => void) | undefined, removeOld = false } = {}): Promise<string> {
	const dir = micDir(env);
	const fail = (why: string) => t(`Microfone: ${why}; a instalação anterior segue como estava.`, `Micrófono: ${why}; la instalación anterior sigue igual.`, `Microphone: ${why}; the previous install is unchanged.`);
	const bloqueio = suporte();
	if (bloqueio) return `Microfone: ${bloqueio}`;
	fs.mkdirSync(dir, { recursive: true });
	let soltar: (() => void) | undefined;
	try {
		soltar = travar(env);
	} catch (error) {
		return fail(mensagem(error));
	}
	if (!soltar) return fail(t("outra janela está instalando o microfone agora", "otra ventana está instalando el micrófono ahora", "another window is installing the microphone now"));
	let work = "";
	try {
		recuperar(env);
		sweep(dir, /^baixando-/);
		sweep(dir, /\.antigo-\d+$/);
		sweep(modelDir(env), /\.antigo-\d+$/);
		// as marcas de carga e de placa são da instalação anterior: reinstalar as limpa
		for (const name of fs.readdirSync(dir)) if (name.startsWith(MARK)) fs.rmSync(path.join(dir, name), { force: true });
		work = fs.mkdtempSync(path.join(dir, "baixando-"));
		const undo: { live: string; kept?: string }[] = []; // o que a troca mexeu, para voltar na ordem inversa
		// 1) o motor: package.json e package-lock.json do Pink, npm ci sem scripts de instalação, tudo na pasta de trabalho
		const { package: pkg, lock } = JSON.parse(fs.readFileSync(lockFile(), "utf8"));
		const engine = path.join(work, "motor");
		fs.mkdirSync(engine);
		fs.writeFileSync(path.join(engine, "package.json"), JSON.stringify(pkg, null, 2));
		fs.writeFileSync(path.join(engine, "package-lock.json"), JSON.stringify(lock, null, 2));
		progress?.(t("Microfone: instalando o motor (transcribe-cpp, sherpa-onnx e decibri)…", "Micrófono: instalando el motor (transcribe-cpp, sherpa-onnx y decibri)…", "Microphone: installing the engine (transcribe-cpp, sherpa-onnx and decibri)…"));
		// assíncrono (a janela segue viva); --include=optional traz o pacote nativo desta plataforma
		const npm = await sync("npm", ["ci", "--ignore-scripts", "--omit=dev", "--include=optional", "--no-audit", "--no-fund"], { cwd: engine, shell: process.platform === "win32", timeout: 10 * 60_000 });
		if (npm.status !== 0 || npm.error) {
			const motivo = resumo(npm.stderr) || mensagem(npm.error) || (npm.status === null ? t("tempo esgotado", "tiempo agotado", "timed out") : t("sem detalhe", "sin detalle", "no detail"));
			return fail(t(`o npm ci falhou (${motivo})`, `npm ci falló (${motivo})`, `npm ci failed (${motivo})`));
		}
		// 2) o modelo: o do Handy, se o SHA-256 bater (lido pelo caminho real, porque o cache pode ser link simbólico), ou o download
		const model = path.join(work, MODEL.file);
		const local = handyCopy(env);
		const source = fs.existsSync(local) ? fs.realpathSync(local) : undefined;
		if (source && (await hashFile(source)) === MODEL.sha256) {
			// só cópia (nunca link): escrever na cópia não pode alterar o arquivo do Handy; FICLONE clona sem ocupar disco onde houver suporte
			try {
				fs.copyFileSync(source, model, fs.constants.COPYFILE_FICLONE);
				if ((await hashFile(model)) !== MODEL.sha256) throw new Error("a cópia tem SHA-256 diferente do conferido");
			} catch (erro) {
				fs.rmSync(model, { force: true });
				return fail(t(`não consegui copiar o modelo do Handy (${mensagem(erro)})`, `no pude copiar el modelo de Handy (${mensagem(erro)})`, `could not copy the Handy model (${mensagem(erro)})`));
			}
			progress?.(t("Microfone: usando o modelo que o Handy já baixou (sem baixar de novo)", "Micrófono: usando el modelo que Handy ya descargó (sin volver a bajarlo)", "Microphone: using the model Handy already downloaded (no new download)"));
		} else {
			const sum = await download(MODEL.url, model, fetcher, (percent) => progress?.(t(`Microfone: baixando o modelo Cohere… ${percent}%`, `Micrófono: descargando el modelo Cohere… ${percent}%`, `Microphone: downloading the Cohere model… ${percent}%`)));
			if (sum !== MODEL.sha256) return fail(t("o modelo baixado não bate com o SHA-256 conferido", "el modelo descargado no coincide con el SHA-256 verificado", "the downloaded model does not match the verified SHA-256"));
		}
		// 3) o motor e o modelo abertos de verdade, antes de mexer na instalação
		progress?.(t("Microfone: conferindo o motor neste sistema…", "Micrófono: comprobando el motor en este sistema…", "Microphone: checking the engine on this system…"));
		try {
			await probe(engine, model);
		} catch (error) {
			return fail(t(`o motor não abriu neste sistema (${mensagem(error)})`, `el motor no abrió en este sistema (${mensagem(error)})`, `the engine did not open on this system (${mensagem(error)})`));
		}
		// 4) a troca: motor, modelo e os dois package.json entram no lugar; o que estava antes vai para uma cópia, que volta se algo falhar
		const stamp = Date.now();
		const moves: [string, string][] = [
			[path.join(engine, "node_modules"), path.join(dir, "node_modules")],
			[model, modelFile(env)],
			[path.join(engine, "package.json"), path.join(dir, "package.json")],
			[path.join(engine, "package-lock.json"), path.join(dir, "package-lock.json")],
		];
		try {
			for (const [from, to] of moves) {
				// a cópia só entra na volta depois de o rename dela ter dado certo (senão a volta apagaria a versão atual)
				let kept: string | undefined;
				if (fs.existsSync(to)) {
					kept = `${to}.antigo-${stamp}`;
					fs.renameSync(to, kept);
				}
				undo.push({ live: to, kept });
				fs.mkdirSync(path.dirname(to), { recursive: true });
				fs.renameSync(from, to);
			}
			if (!installed(env)) throw new Error(t("a pasta ficou incompleta", "la carpeta quedó incompleta", "the folder is incomplete"));
		} catch (error: any) {
			// a volta tem um try por passo: um que falha não impede os outros, e o que ficou para trás vai na mensagem
			const stuck: string[] = [];
			for (const { live, kept } of undo.reverse()) {
				try {
					fs.rmSync(live, { recursive: true, force: true });
					if (kept) fs.renameSync(kept, live);
				} catch {
					stuck.push(kept ? `${live} (cópia em ${kept})` : live);
				}
			}
			if (stuck.length) return t(`Microfone: a troca falhou e a volta ficou incompleta; confira ${dir}: ${stuck.join("; ")}. Ou rode /microfone instalar de novo.`, `Micrófono: el cambio falló y la vuelta quedó incompleta; revisa ${dir}: ${stuck.join("; ")}. O ejecuta /microfone instalar de nuevo.`, `Microphone: the swap failed and the rollback is incomplete; check ${dir}: ${stuck.join("; ")}. Or run /microfone instalar again.`);
			if (["EPERM", "EBUSY", "EACCES"].includes(error?.code)) return fail(t("o motor está em uso; feche o Pink inteiro (/sair-do-pink) e rode /microfone instalar de novo", "el motor está en uso; cierra Pink entero (/sair-do-pink) y ejecuta /microfone instalar de nuevo", "the engine is in use; close all of Pink (/sair-do-pink) and run /microfone instalar again"));
			return fail(mensagem(error));
		}
		// 5) tudo conferido: as cópias antigas saem, cada uma no seu try; o que não sair fica para a próxima instalação e a mensagem diz
		const left: string[] = [];
		for (const { kept } of undo) {
			if (!kept) continue;
			try {
				fs.rmSync(kept, { recursive: true, force: true });
			} catch {
				left.push(kept);
			}
		}
		let oldLeft = false;
		if (removeOld) {
			try {
				fs.rmSync(oldModelDir(env), { recursive: true, force: true });
			} catch {
				oldLeft = true;
			}
		}
		let text = t(`Microfone instalado em ${dir}. O botão "◉ falar" aparece na caixa de digitar (tela cheia).`, `Micrófono instalado en ${dir}. El botón "◉ hablar" aparece en la caja de texto (pantalla completa).`, `Microphone installed in ${dir}. The "◉ talk" button shows in the input box (fullscreen).`);
		if (left.length) text += t(` Não consegui apagar ${left.length} cópia(s) antiga(s); a próxima instalação as varre.`, ` No pude borrar ${left.length} copia(s) antigua(s); la próxima instalación las barre.`, ` Could not delete ${left.length} old copy(ies); the next install sweeps them.`);
		if (oldLeft) text += t(` O Parakeet antigo não saiu de ${oldModelDir(env)}: apague a pasta ou rode /microfone instalar de novo.`, ` El Parakeet antiguo no salió de ${oldModelDir(env)}: bórralo o ejecuta /microfone instalar de nuevo.`, ` The old Parakeet did not leave ${oldModelDir(env)}: delete the folder or run /microfone instalar again.`);
		return text;
	} catch (error: any) {
		return fail(mensagem(error));
	} finally {
		if (work) {
			try {
				fs.rmSync(work, { recursive: true, force: true });
			} catch {}
		}
		soltar();
	}
}

// PCM Int16 little-endian (o que o decibri entrega) para Float32 entre -1 e 1 (o que o transcribe-cpp e o VAD leem)
export function toFloat(chunk: Uint8Array): Float32Array {
	const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
	const out = new Float32Array(Math.floor(chunk.byteLength / 2));
	for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
	return out;
}

export const joinText = (...parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(" ");

type Engine = { sherpa: any; decibri: any; transcribe: any };
// o motor de uma pasta: a instalada ou a de trabalho da instalação
export const loadEngineAt = async (root: string): Promise<Engine> => {
	const req = createRequire(path.join(root, "package.json"));
	// transcribe-cpp é só ESM (o exports não tem "require"): o main do package.json é o caminho
	const lib = path.join(root, "node_modules", "transcribe-cpp");
	const main = JSON.parse(fs.readFileSync(path.join(lib, "package.json"), "utf8")).main;
	return { sherpa: req("sherpa-onnx-node"), decibri: req("decibri"), transcribe: await import(pathToFileURL(path.join(lib, main)).href) };
};
export const loadEngine = (env = process.env) => loadEngineAt(micDir(env));

export type Editor = { getText(): string; setText(text: string): void; handleInput(data: string): void };
export type MicState = "off" | "loading" | "rec" | "paused" | "finishing";

export function createMicrofone({ env = process.env, load = loadEngine, now = Date.now, every = setInterval as (fn: () => void, ms: number) => any, stopEvery = clearInterval as (id: any) => void } = {}) {
	let state: MicState = "off";
	let error = "";
	let model: any; // o TranscribeModel do transcribe-cpp: carregado uma vez e liberado no shutdown
	let engine: Engine | undefined;
	let mic: any, vad: any, timer: any;
	let editor: Editor | undefined;
	let redraw = () => {};
	let base = "", committed = "", partial = "";
	let pending = new Float32Array(0);
	let speech: Float32Array[] = [];
	let queue: Promise<void> = Promise.resolve();
	let notice = ""; // aviso curto na barra (um trecho que não foi transcrito, a carga em CPU): some na próxima gravação
	// toda transcrição passa por esta fila: a prévia e o trecho final nunca rodam ao mesmo tempo no modelo
	let chain: Promise<unknown> = Promise.resolve();
	let loading: Promise<void> | undefined; // a carga em curso: quem chega antes do fim espera a mesma, sem carregar de novo
	let loadGen = 0; // o shutdown e o reset mudam a geração: uma carga que termina depois não fica guardada
	const serial = <T>(job: () => Promise<T>): Promise<T> => {
		const next = chain.then(job);
		chain = next.catch(() => {});
		return next;
	};
	let decoding = false;
	let startedAt = 0, elapsed = 0, lastPartial = 0;
	// cada gravação e cada abandono (Enter) mudam a geração: o que chega de uma geração antiga não volta para a caixa
	let gen = 0;

	const show = () => {
		editor?.setText(joinText(base, committed, partial));
		redraw();
	};
			// marcas de carga em "auto": a de um processo que morreu com ela é queda da placa; a CPU fica até a reinstalação
		const deadLoads = (): string[] => {
			const dir = micDir(env);
			let names: string[] = [];
			try {
				names = fs.readdirSync(dir);
			} catch {
				return [];
			}
			return names
				.filter((name) => /^carregando-\d+$/.test(name) && Number(name.slice(MARK.length)) !== process.pid && !alive(Number(name.slice(MARK.length))))
				.map((name) => path.join(dir, name));
		};
		const ownMark = () => path.join(micDir(env), `${MARK}${process.pid}`);
		const removeOwnMark = () => {
			try {
				fs.rmSync(ownMark(), { force: true });
			} catch {}
		};
		// o modelo carrega com a aceleração do sistema ("auto"); se falhar, vai para a CPU. Se a placa derrubou o processo, a CPU
		// fica marcada até a pessoa rodar /microfone instalar. O silêncio de 1 s aquece antes da fala
		const loadModel = async (e: Engine) => {
			const warm = async (backend: string) => {
				const m = await e.transcribe.TranscribeModel.load(modelFile(env), { backend });
				try {
					await m.transcribe(new Float32Array(SAMPLE_RATE), {});
					return m;
				} catch (error) {
					m.dispose();
					throw error;
				}
			};
			const mortos = deadLoads();
			for (const file of mortos) fs.rmSync(file, { force: true });
			if (mortos.length) fs.writeFileSync(path.join(micDir(env), PLACA_FALHOU), String(Date.now()));
			if (placaFalhou(env)) return await warm("cpu");
			fs.writeFileSync(ownMark(), String(Date.now())); process.once("exit", removeOwnMark); // fechar o Pink durante a carga não é queda da placa
			try {
				return await warm("auto");
			} catch {
				return await warm("cpu");
			} finally {
				removeOwnMark();
			}
		};

// uma carga por vez: quem chega durante a carga espera a mesma; uma carga que termina depois do shutdown é descartada
	const ensureModel = () => {
		if (model) return Promise.resolve();
		loading ??= (async () => {
			const mine = loadGen;
			engine ??= await load(env);
			const m = await loadModel(engine!);
			if (mine !== loadGen) return void m.dispose?.();
			model = m;
		})().finally(() => (loading = undefined));
		return loading;
	};
	const decode = (samples: Float32Array) => {
		const m = model;
		return serial(async () => String((await m.transcribe(samples, {})).text ?? "").trim());
	};
	// trechos fechados pelo VAD viram texto definitivo, um de cada vez e na ordem da fala
	const drain = () => {
		while (vad && !vad.isEmpty()) {
			const samples = Float32Array.from(vad.front(false).samples);
			vad.pop();
			speech = [];
			const my = gen;
			queue = queue
				.then(async () => {
					if (my !== gen) return;
					const text = await decode(samples);
					if (my !== gen) return; // o Enter abandonou no meio da transcrição: o texto não volta para a caixa
					committed = joinText(committed, text);
					partial = "";
					show();
				})
				// um trecho que falha não pode matar a fila: o aviso sai na barra e os próximos trechos seguem
				.catch(() => {
					if (my !== gen) return;
					notice = t("um trecho não foi transcrito", "un fragmento no se transcribió", "a snippet was not transcribed");
					redraw();
				});
		}
	};
	// a fala em curso, transcrita de novo a cada PARTIAL_MS: é o texto que aparece enquanto a pessoa ainda fala
	const livePreview = () => {
		if (decoding || state !== "rec" || !vad?.isDetected?.() || now() - lastPartial < PARTIAL_MS) return;
		const total = speech.reduce((sum, part) => sum + part.length, 0);
		if (total < SAMPLE_RATE / 2) return;
		lastPartial = now();
		const joined = new Float32Array(total);
		let at = 0;
		for (const part of speech) joined.set(part, (at += part.length) - part.length);
		const my = gen;
		decoding = true;
		decode(joined)
			.then((text) => {
				if (my === gen && (state === "rec" || state === "paused")) (partial = text), show();
			})
			.catch(() => {})
			.finally(() => (decoding = false));
	};
	const feed = (chunk: Uint8Array) => {
		if (state !== "rec") return;
		const samples = toFloat(chunk);
		const all = new Float32Array(pending.length + samples.length);
		all.set(pending);
		all.set(samples, pending.length);
		let at = 0;
		for (; at + WINDOW <= all.length; at += WINDOW) {
			const window = all.subarray(at, at + WINDOW);
			vad.acceptWaveform(window);
			if (vad.isDetected()) speech.push(Float32Array.from(window));
		}
		pending = all.slice(at);
		drain();
		livePreview();
	};
	const fault = (why: string) => {
		error = why;
		close();
		state = "off";
		redraw();
	};
	const openMic = () => {
		mic = new engine!.decibri.Microphone({ sampleRate: SAMPLE_RATE, channels: 1 });
		mic.on("data", feed);
		mic.on("error", (e: any) => fault(t(`o microfone falhou (${e?.message ?? e})`, `el micrófono falló (${e?.message ?? e})`, `the microphone failed (${e?.message ?? e})`)));
	};
	const close = () => {
		try {
			mic?.stop?.();
		} catch {}
		mic = undefined;
		if (timer) stopEvery(timer), (timer = undefined);
	};
	// libera o modelo quando a última transcrição terminar (liberar no meio de uma chamada nativa derruba o processo)
	const release = () => {
		loadGen++;
		const m = model;
		model = undefined;
		engine = undefined;
		chain.then(() => m?.dispose?.(), () => m?.dispose?.());
	};
	const seconds = () => Math.floor((elapsed + (state === "rec" ? now() - startedAt : 0)) / 1000);

	async function start(target: Editor, draw: () => void) {
		if (state !== "off") return;
		if (!installed(env)) return void (error = hasOldModel(env) ? t("há um modelo novo (Cohere): rode /microfone instalar; o Parakeet antigo sai só com o seu ok", "hay un modelo nuevo (Cohere): ejecuta /microfone instalar; el Parakeet antiguo sale solo con tu permiso", "there is a new model (Cohere): run /microfone instalar; the old Parakeet goes only with your ok") : t("o microfone não está instalado (/microfone instalar)", "el micrófono no está instalado (/microfone instalar)", "the microphone is not installed (/microfone instalar)"));
		editor = target;
		redraw = draw;
		error = "";
		notice = "";
		const my = gen;
		state = "loading";
		redraw();
		try {
			await ensureModel();
		} catch (e: any) {
			return fault(t(`não consegui carregar o modelo (${String(e?.message ?? e).slice(0, 160)})`, `no pude cargar el modelo (${String(e?.message ?? e).slice(0, 160)})`, `could not load the model (${String(e?.message ?? e).slice(0, 160)})`));
		}
		if (my !== gen) return; // o Enter abandonou a gravação enquanto o modelo carregava
		if (!model) return fault(t("a carga foi cancelada; tente de novo", "la carga se canceló; inténtalo de nuevo", "the load was cancelled; try again"));
		try {
			vad = new engine!.sherpa.Vad({ sileroVad: { model: vadModel(env), threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.25, windowSize: WINDOW, maxSpeechDuration: 20 }, sampleRate: SAMPLE_RATE, numThreads: 1, debug: 0 }, 60);
		} catch (e: any) {
			return fault(t(`não consegui iniciar a detecção de voz (${String(e?.message ?? e).slice(0, 160)})`, `no pude iniciar la detección de voz (${String(e?.message ?? e).slice(0, 160)})`, `could not start voice detection (${String(e?.message ?? e).slice(0, 160)})`));
		}
		base = editor.getText();
		committed = partial = "";
		pending = new Float32Array(0);
		speech = [];
		elapsed = 0;
		startedAt = now();
		state = "rec";
		try {
			openMic();
		} catch (e: any) {
			return fault(t(`não consegui abrir o microfone (${e?.message ?? e})`, `no pude abrir el micrófono (${e?.message ?? e})`, `could not open the microphone (${e?.message ?? e})`));
		}
		timer = every(() => redraw(), 1000);
		timer?.unref?.();
		redraw();
	}
	function pause() {
		if (state !== "rec") return;
		elapsed += now() - startedAt;
		state = "paused";
		close();
		redraw();
	}
	function resume() {
		if (state !== "paused" || !engine) return;
		startedAt = now();
		state = "rec";
		openMic();
		timer = every(() => redraw(), 1000);
		timer?.unref?.();
		redraw();
	}
	// para de gravar e espera o último trecho virar texto; o texto fica na caixa
	async function stop() {
		if (state !== "rec" && state !== "paused") return;
		if (state === "rec") elapsed += now() - startedAt;
		const my = gen;
		state = "finishing";
		close();
		redraw();
		if (vad) {
			if (pending.length) vad.acceptWaveform(pending), (pending = new Float32Array(0));
			vad.flush();
			drain();
		}
		await queue.catch(() => {});
		if (my !== gen) return; // abandonada pelo Enter: o texto já foi enviado, não volta para a caixa
		partial = "";
		show();
		vad = undefined;
		state = "off";
		redraw();
	}
	// o Enter enviou o que estava na caixa: para a gravação e descarta o que ainda não virou texto. Sem isso, a transcrição que
	// chegava depois punha o mesmo texto de volta na caixa, já enviado (owner 2026-12-11)
	function abandon() {
		if (state === "off") return;
		gen++;
		close();
		vad = undefined;
		pending = new Float32Array(0);
		speech = [];
		committed = partial = "";
		state = "off";
		redraw();
	}
	async function send() {
		await stop();
		if (editor && editor.getText().trim()) editor.handleInput("\r");
	}
	async function act(action: string, target: Editor, draw: () => void) {
		if (action === "start") return start(target, draw);
		if (action === "pause") return pause();
		if (action === "resume") return resume();
		if (action === "stop") return stop();
		if (action === "send") return send();
	}
	const view = () => {
		const ok = installed(env);
		// a CPU marcada (placa que caiu) fica avisada em toda abertura, não só na carga que a descobriu
		const placa = t("a aceleração da placa falhou antes; o ditado usa a CPU. Para tentar a placa de novo: /microfone instalar", "la aceleración de la tarjeta falló antes; el dictado usa la CPU. Para probar la tarjeta otra vez: /microfone instalar", "graphics acceleration failed before; dictation uses the CPU. To try the graphics card again: /microfone instalar");
		return { installed: ok, oldModel: !ok && hasOldModel(env), state, seconds: seconds(), error, notice: notice || (placaFalhou(env) ? placa : "") };
	};
	// depois de uma instalação nova: o próximo /microfone falar carrega o motor e o modelo novos
	const reset = () => {
		if (state === "off") release();
	};
	return { act, view, start, pause, resume, stop, send, abandon, reset, shutdown: () => (gen++, close(), (state = "off"), release(), removeOwnMark()) };
}

// os botões da caixa de digitar: texto já colorido e, para o clique, a coluna de cada um (de `from` até antes de `to`)
export function micBar(theme: any, view: { installed: boolean; oldModel?: boolean; state: MicState; seconds: number; notice?: string }) {
	if (!view.installed) return view.oldModel ? { text: theme.fg("muted", t("◉ modelo novo: /microfone instalar", "◉ modelo nuevo: /microfone instalar", "◉ new model: /microfone instalar")), spans: [] } : undefined;
	const clock = `${Math.floor(view.seconds / 60)}:${String(view.seconds % 60).padStart(2, "0")}`;
	const items: [string, string, string | undefined][] =
		view.state === "off"
			? [["accent", t("◉ falar", "◉ hablar", "◉ talk"), "start"]]
			: view.state === "loading"
				? [["dim", t("◌ carregando…", "◌ cargando…", "◌ loading…"), undefined]]
				: view.state === "finishing"
					? [["dim", t("◌ transcrevendo…", "◌ transcribiendo…", "◌ transcribing…"), undefined]]
					: [
							view.state === "rec" ? ["error", `● ${clock}`, undefined] : ["muted", `◌ ${clock}`, undefined],
							view.state === "rec" ? ["text", t("‖ pausar", "‖ pausar", "‖ pause"), "pause"] : ["text", t("▶ continuar", "▶ seguir", "▶ resume"), "resume"],
							["text", t("■ parar", "■ parar", "■ stop"), "stop"],
							["accent", t("➤ enviar", "➤ enviar", "➤ send"), "send"],
						];
	if (view.notice) items.push(["error", "▲ " + view.notice, undefined]);
	let text = "";
	let col = 0;
	const spans: { from: number; to: number; action: string }[] = [];
	for (const [color, label, action] of items) {
		if (text) (text += "  "), (col += 2);
		text += theme.fg(color, label);
		if (action) spans.push({ from: col, to: col + [...label].length, action });
		col += [...label].length;
	}
	return { text, spans };
}

const MIC_CHOICES = (): Choice[] => [
	{ value: "status", description: t("está instalado? onde?", "¿está instalado? ¿dónde?", "is it installed? where?") },
	{ value: "falar", description: t("começa a gravar; o texto vai para a caixa", "empieza a grabar; el texto va a la caja", "starts recording; the text goes to the box") },
	{ value: "parar", description: t("para de gravar e deixa o texto na caixa", "deja de grabar y deja el texto en la caja", "stops recording and leaves the text in the box") },
	{ value: "instalar", description: t(`baixa ~${SIZE_MB} MB, uma vez`, `descarga ~${SIZE_MB} MB, una vez`, `downloads ~${SIZE_MB} MB, once`) },
];

export default function (pink: any) {
	const microfone = createMicrofone();
	Reflect.set(globalThis, "__pinkMicrofone", microfone);
	pink.registerCommand("microfone", {
		description: t("Microfone para ditar (opcional): falar, parar, instalar ou status", "Micrófono para dictar (opcional): falar, parar, instalar o status", "Microphone for dictation (optional): falar (talk), parar (stop), instalar (install) or status"),
		getArgumentCompletions: completeFrom(MIC_CHOICES),
		handler: async (args: string, ctx: any) => {
			let verb: string | undefined = String(args ?? "").trim().split(/\s+/)[0];
			if (!verb && (verb = await choose(ctx, "/microfone", MIC_CHOICES())) === undefined) return;
			if (verb === "falar" || verb === "talk") {
				// pelo comando também (o botão "◉ falar" só aparece na tela cheia); a caixa de digitar se registra ao desenhar
				const target = (globalThis as any).__pinkMicTarget;
				if (!target?.editor) return ctx.ui.notify(t("A caixa de digitar do Pink não está aberta.", "La caja de texto de Pink no está abierta.", "Pink's input box is not open."), "warning");
				await microfone.act("start", target.editor, target.redraw);
				const why = microfone.view().error;
				return ctx.ui.notify(why ? t(`Microfone: ${why}`, `Micrófono: ${why}`, `Microphone: ${why}`) : t("Gravando: fale. /microfone parar deixa o texto na caixa.", "Grabando: habla. /microfone parar deja el texto en la caja.", "Recording: speak. /microfone parar leaves the text in the box."), why ? "error" : "info");
			}
			if (verb === "parar" || verb === "stop") {
				if (microfone.view().state === "off") return ctx.ui.notify(t("O microfone não está gravando.", "El micrófono no está grabando.", "The microphone is not recording."), "info");
				await microfone.stop();
				return ctx.ui.notify(t("Gravação parada; o texto ficou na caixa.", "Grabación detenida; el texto quedó en la caja.", "Recording stopped; the text stayed in the box."), "info");
			}
			if (verb === "instalar" || verb === "install") {
				if (microfone.view().state !== "off") return ctx.ui.notify(t("Pare a gravação antes de reinstalar.", "Detén la grabación antes de reinstalar.", "Stop recording before reinstalling."), "warning");
				// antes do "sim": se a plataforma não tem motor, recusa sem baixar nada
				const bloqueio = suporte();
				if (bloqueio) return ctx.ui.notify(`Microfone: ${bloqueio}`, "error");
				const old = hasOldModel();
				const oldLine = old
					? t(`\n• o modelo Parakeet antigo (~465 MB, na pasta ${path.join(micDir(), "model")}) sai depois que o novo estiver conferido`, `\n• el modelo Parakeet antiguo (~465 MB, en ${path.join(micDir(), "model")}) sale cuando el nuevo esté verificado`, `\n• the old Parakeet model (~465 MB, in ${path.join(micDir(), "model")}) is removed once the new one is verified`)
					: "";
				const ok = await ctx.ui.confirm(
					t("Instalar o microfone do Pink?", "¿Instalar el micrófono de Pink?", "Install Pink's microphone?"),
					t(
						`Baixa ~${SIZE_MB} MB, uma vez, para ${micDir()}:\n• motor: transcribe-cpp 0.6.0 (MIT), sherpa-onnx-node 2.0.1 (só o VAD, Apache-2.0) e decibri 5.8.0 (Apache-2.0), pelo npm, conferidos pelo sha512\n• modelo: Cohere Transcribe 2.0 Nano Q8_0 (Apache-2.0), do Hugging Face, conferido pelo SHA-256 ${MODEL.sha256.slice(0, 16)}… (se o Handy já o baixou, reaproveita o arquivo dele)\nA transcrição roda nesta máquina; o áudio não sai dela.${oldLine}`,
						`Descarga ~${SIZE_MB} MB, una vez, en ${micDir()}:\n• motor: transcribe-cpp 0.6.0 (MIT), sherpa-onnx-node 2.0.1 (solo el VAD, Apache-2.0) y decibri 5.8.0 (Apache-2.0), por npm, verificados por sha512\n• modelo: Cohere Transcribe 2.0 Nano Q8_0 (Apache-2.0), de Hugging Face, verificado por SHA-256 ${MODEL.sha256.slice(0, 16)}… (si Handy ya lo descargó, reutiliza su archivo)\nLa transcripción corre en esta máquina; el audio no sale de ella.${oldLine}`,
						`Downloads ~${SIZE_MB} MB, once, to ${micDir()}:\n• engine: transcribe-cpp 0.6.0 (MIT), sherpa-onnx-node 2.0.1 (VAD only, Apache-2.0) and decibri 5.8.0 (Apache-2.0), via npm, verified by sha512\n• model: Cohere Transcribe 2.0 Nano Q8_0 (Apache-2.0), from Hugging Face, verified by SHA-256 ${MODEL.sha256.slice(0, 16)}… (if Handy already downloaded it, its file is reused)\nTranscription runs on this machine; the audio never leaves it.${oldLine}`,
					),
				);
				if (!ok) return ctx.ui.notify(t("Instalação cancelada.", "Instalación cancelada.", "Installation cancelled."), "info");
				const done = await install({ progress: (text) => ctx.ui.notify(text, "info"), removeOld: old });
				if (installed()) microfone.reset();
				return ctx.ui.notify(done, installed() ? "info" : "error");
			}
			if (verb && !["status", "estado"].includes(verb)) return unknown(ctx, "/microfone", verb, MIC_CHOICES());
			const view = microfone.view();
			const newOne = t("Há um modelo novo (Cohere Transcribe 2.0 Nano). Rode /microfone instalar; o Parakeet antigo sai só com o seu ok.", "Hay un modelo nuevo (Cohere Transcribe 2.0 Nano). Ejecuta /microfone instalar; el Parakeet antiguo sale solo con tu permiso.", "There is a new model (Cohere Transcribe 2.0 Nano). Run /microfone instalar; the old Parakeet goes only with your ok.");
			ctx.ui.notify(
				view.installed
					? t(`Microfone instalado em ${micDir()}. Clique em "◉ falar" na caixa de digitar (tela cheia).${view.error ? ` Último erro: ${view.error}` : ""}`, `Micrófono instalado en ${micDir()}. Haz clic en "◉ hablar" en la caja de texto (pantalla completa).${view.error ? ` Último error: ${view.error}` : ""}`, `Microphone installed in ${micDir()}. Click "◉ talk" in the input box (fullscreen).${view.error ? ` Last error: ${view.error}` : ""}`)
					: view.oldModel
						? newOne
						: t(`Microfone não instalado. Rode /microfone instalar (~${SIZE_MB} MB, uma vez).`, `Micrófono no instalado. Ejecuta /microfone instalar (~${SIZE_MB} MB, una vez).`, `Microphone not installed. Run /microfone instalar (~${SIZE_MB} MB, once).`),
				"info",
			);
		},
	});
	pink.on("session_shutdown", () => microfone.shutdown());
}
