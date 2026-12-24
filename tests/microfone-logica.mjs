// Autoteste da lógica do microfone (plataforma, causa do erro, marca da placa, trava, recuperação e a troca com o motor aberto).
// Sem motor real, sem rede e sem ~/.pink: tudo em pasta temporária. Rodar: node tests/microfone-logica.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = await import(pathToFileURL(path.join(here, "..", "extensions", "pink-microfone.ts")).href);

// modelo falso com SHA-256 próprio (o modelo real não é preciso para esta lógica)
const FAKE = Buffer.alloc(1000, 7);
mod.MODEL.sha256 = crypto.createHash("sha256").update(FAKE).digest("hex");
mod.MODEL.bytes = FAKE.length;

const base = fs.mkdtempSync(path.join(os.tmpdir(), "microfone-logica-"));
let n = 0;
const agente = () => {
	const dir = path.join(base, `a${++n}`);
	fs.mkdirSync(dir, { recursive: true });
	const env = { PINK_CODING_AGENT_DIR: dir, HF_HOME: path.join(dir, "hf") };
	const cacheDir = path.join(env.HF_HOME, "hub", `models--${mod.MODEL.repo.replace("/", "--")}`, "snapshots", mod.MODEL.rev);
	fs.mkdirSync(cacheDir, { recursive: true });
	fs.writeFileSync(path.join(cacheDir, mod.MODEL.file), FAKE); // o "arquivo do Handy" de mentira
	return env;
};
const micro = (env) => path.join(mod.micDir(env));
const modelo = (env) => path.join(micro(env), "cohere", mod.MODEL.file);

// npm de mentira: cria os pacotes do motor na pasta de trabalho
const npmFalso = async (cmd, args, opts) => {
	for (const name of mod.ENGINE) {
		fs.mkdirSync(path.join(opts.cwd, "node_modules", name), { recursive: true });
		fs.writeFileSync(path.join(opts.cwd, "node_modules", name, "package.json"), `{"name":"${name}"}`);
	}
	fs.mkdirSync(path.join(opts.cwd, "node_modules", "decibri", "models"), { recursive: true });
	fs.writeFileSync(path.join(opts.cwd, "node_modules", "decibri", "models", "silero_vad.onnx"), "x");
	return { status: 0, stderr: "" };
};
// instalação anterior completa, com conteúdo marcado para ver se foi trocada
const instalacaoAnterior = (env) => {
	for (const name of mod.ENGINE) {
		const d = path.join(micro(env), "node_modules", name);
		fs.mkdirSync(d, { recursive: true });
		fs.writeFileSync(path.join(d, "package.json"), `{"name":"${name}"}`);
	}
	fs.mkdirSync(path.join(micro(env), "node_modules", "decibri", "models"), { recursive: true });
	fs.writeFileSync(path.join(micro(env), "node_modules", "decibri", "models", "silero_vad.onnx"), "x");
	fs.mkdirSync(path.join(micro(env), "cohere"), { recursive: true });
	fs.writeFileSync(modelo(env), "antiga");
};
// motor de mentira para o microfone: registra a aceleração pedida em cada carga
const motorFalso = (cargas) => ({
	sherpa: { Vad: class {} },
	decibri: { Microphone: class { on() {} stop() {} } },
	transcribe: { TranscribeModel: { load: async (_f, opts) => { cargas.push(opts.backend); return { transcribe: async () => ({ text: "" }), dispose() {} }; } } },
});
const editor = () => ({ getText: () => "", setText() {}, handleInput() {} });

// 1) plataforma: o que tem motor passa, o resto é recusado com o motivo
assert.equal(mod.suporte({ platform: "linux", arch: "x64", glibcOk: true, node: "22.1.0" }), undefined);
assert.equal(mod.suporte({ platform: "darwin", arch: "arm64", node: "22.1.0" }), undefined);
assert.equal(mod.suporte({ platform: "win32", arch: "x64", node: "24.0.0" }), undefined);
assert.match(mod.suporte({ platform: "linux", arch: "x64", glibcOk: false, node: "22.1.0" }), /musl/);
assert.ok(mod.suporte({ platform: "darwin", arch: "x64", node: "22.1.0" }), "Mac Intel recusado");
assert.ok(mod.suporte({ platform: "win32", arch: "arm64", node: "22.1.0" }), "Windows ARM recusado");
assert.match(mod.suporte({ platform: "win32", arch: "x64", node: "20.11.0" }), /22/);

// 2) causa do erro: a linha de erro do npm, sem caminho enorme; e a causa encadeada
assert.equal(mod.resumo("npm WARN x\nnpm ERR! code E404\nnpm ERR! 404 Not Found - C:\\Users\\x\\y"), "npm ERR! code E404 · npm ERR! 404 Not Found - …");
assert.ok(mod.resumo("a".repeat(900)).length <= 240);
assert.equal(mod.mensagem(new Error("spawn falhou", { cause: new Error("ENOENT npm") })), "spawn falhou (ENOENT npm)");

// 3) marca da placa: um processo que morreu com a carga deixa a CPU marcada; a marca persiste e a reinstalação a limpa
{
	const env = agente();
	instalacaoAnterior(env);
	fs.writeFileSync(path.join(micro(env), "carregando-999999"), "x"); // processo morto no meio do "auto"
	const cargas = [];
	const m1 = mod.createMicrofone({ env, load: async () => motorFalso(cargas), every: () => ({}), stopEvery() {} });
	await m1.start(editor(), () => {});
	assert.deepEqual(cargas, ["cpu"]);
	assert.equal(mod.placaFalhou(env), true);
	assert.match(m1.view().notice, /\/microfone instalar/);
	m1.shutdown();
	const m2 = mod.createMicrofone({ env, load: async () => motorFalso(cargas), every: () => ({}), stopEvery() {} });
	await m2.start(editor(), () => {});
	assert.deepEqual(cargas, ["cpu", "cpu"], "na abertura seguinte continua na CPU");
	m2.shutdown();
	const msg = await mod.install({ env, fetcher: async () => { throw new Error("não devia baixar"); }, sync: npmFalso, probe: async () => {} });
	assert.match(msg, /instalado/);
	assert.equal(mod.placaFalhou(env), false, "reinstalar limpa a marca");
}

// 4) marca de um processo vivo (outra janela carregando) não é queda: usa o "auto"
{
	const env = agente();
	instalacaoAnterior(env);
	fs.writeFileSync(path.join(micro(env), `carregando-${process.ppid}`), "x");
	const cargas = [];
	const m = mod.createMicrofone({ env, load: async () => motorFalso(cargas), every: () => ({}), stopEvery() {} });
	await m.start(editor(), () => {});
	assert.deepEqual(cargas, ["auto"]);
	assert.equal(mod.placaFalhou(env), false);
	m.shutdown();
}

// 5) trava: outra janela viva bloqueia; pid morto deixa a trava para trás e é pego
{
	const env = agente();
	fs.mkdirSync(micro(env), { recursive: true });
	const trava = path.join(micro(env), "instalando.lock");
	fs.writeFileSync(trava, String(process.ppid));
	assert.equal(mod.travar(env), undefined, "outra janela viva");
	fs.writeFileSync(trava, "999999");
	const soltar = mod.travar(env);
	assert.equal(typeof soltar, "function", "pid morto é pego");
	soltar();
	assert.equal(fs.existsSync(trava), false, "soltar apaga a trava");
	const msg = await mod.install({ env, fetcher: async () => { throw new Error("x"); }, sync: npmFalso, probe: async () => {} });
	fs.writeFileSync(trava, String(process.ppid));
	const bloqueada = await mod.install({ env, fetcher: async () => { throw new Error("x"); }, sync: npmFalso, probe: async () => {} });
	assert.match(bloqueada, /outra janela/);
	assert.match(msg, /instalado/);
}

// 6) recuperação: a troca morreu no meio e o item sumiu; a cópia mais nova volta ao lugar (não é apagada)
{
	const env = agente();
	const dir = micro(env);
	for (const [stamp, conteudo] of [["100", "velha"], ["200", "nova"]]) {
		fs.mkdirSync(path.join(dir, `node_modules.antigo-${stamp}`), { recursive: true });
		fs.writeFileSync(path.join(dir, `node_modules.antigo-${stamp}`, "marca.txt"), conteudo);
	}
	mod.recuperar(env);
	assert.equal(fs.readFileSync(path.join(dir, "node_modules", "marca.txt"), "utf8"), "nova");
	assert.equal(fs.existsSync(path.join(dir, "node_modules.antigo-100")), true, "a cópia mais velha fica para a varredura");
}

// 7) motor que não abre no sistema: a instalação anterior segue como estava, e o lock é solto
{
	const env = agente();
	instalacaoAnterior(env);
	const msg = await mod.install({ env, fetcher: async () => { throw new Error("x"); }, sync: npmFalso, probe: async () => { throw new Error("libvulkan ausente"); } });
	assert.match(msg, /não abriu neste sistema \(libvulkan ausente\)/);
	assert.match(msg, /anterior segue/);
	assert.equal(fs.readFileSync(modelo(env), "utf8"), "antiga", "o modelo anterior não foi trocado");
	assert.equal(fs.existsSync(path.join(micro(env), "instalando.lock")), false, "o lock foi solto");
	assert.equal(fs.readdirSync(micro(env)).some((x) => x.startsWith("baixando-")), false, "nada sobrou");
}

// 8) download que falha no meio: a mensagem diz a causa e a pasta de trabalho não fica para trás
{
	const env = agente();
	fs.rmSync(path.join(env.HF_HOME), { recursive: true, force: true }); // sem o arquivo do Handy: vai baixar
	const quebrado = async () => ({
		ok: true,
		body: Readable.toWeb(new Readable({ read() { this.push(Buffer.alloc(10)); this.destroy(new Error("disco cheio simulado")); } })),
	});
	const msg = await mod.install({ env, fetcher: quebrado, sync: npmFalso, probe: async () => {} });
	assert.match(msg, /disco cheio simulado/);
	assert.equal(fs.readdirSync(micro(env)).some((x) => x.startsWith("baixando-")), false);
}

// 9) cópia do Handy: escrever na instalação não altera o arquivo do Handy (sem hard link)
{
	const env = agente();
	const origem = path.join(env.HF_HOME, "hub", `models--${mod.MODEL.repo.replace("/", "--")}`, "snapshots", mod.MODEL.rev, mod.MODEL.file);
	const msg = await mod.install({ env, fetcher: async () => { throw new Error("nao deveria baixar"); }, sync: npmFalso, probe: async () => {} });
	assert.match(msg, /instalado/);
	fs.writeFileSync(modelo(env), "estragado");
	assert.equal(fs.readFileSync(origem).equals(FAKE), true, "o arquivo do Handy segue intacto");
}

// 10) trava da instalação (travar): vazia, com texto, pid 0, 1, -1 ou decimal é tomada; vivo com menos de 2 h segura (inclusive este
// processo); vivo com mais de 2 h é tomada; soltar apaga o arquivo
{
	const trava = (env) => path.join(micro(env), "instalando.lock");
	for (const conteudo of ["", "texto", "0", "1", "-1", "1.5"]) {
		const env = agente();
		fs.mkdirSync(micro(env), { recursive: true });
		fs.writeFileSync(trava(env), conteudo);
		const soltar = mod.travar(env);
		assert.equal(typeof soltar, "function", `trava "${conteudo}" deve ser tomada`);
		soltar();
		assert.equal(fs.existsSync(trava(env)), false, `soltar apaga a trava "${conteudo}"`);
	}
	for (const pid of [process.pid, process.ppid]) {
		const env = agente();
		fs.mkdirSync(micro(env), { recursive: true });
		fs.writeFileSync(trava(env), String(pid));
		assert.equal(mod.travar(env), undefined, `pid vivo ${pid} com menos de 2 h segura`);
	}
	{
		const env = agente();
		fs.mkdirSync(micro(env), { recursive: true });
		fs.writeFileSync(trava(env), String(process.ppid));
		const antigo = new Date(Date.now() - 3 * 60 * 60_000);
		fs.utimesSync(trava(env), antigo, antigo);
		assert.equal(typeof mod.travar(env), "function", "pid vivo com mais de 2 h é tomado");
	}
}

// 11) install com duas chamadas simultâneas no mesmo processo: a primeira conclui, a segunda avisa a outra janela; a trava sai no fim
{
	const env = agente();
	const lenta = async (cmd, args, opts) => { await new Promise((ok) => setTimeout(ok, 300)); return npmFalso(cmd, args, opts); };
	const args = { env, fetcher: async () => { throw new Error("nao devia baixar"); }, sync: lenta, probe: async () => {} };
	const [primeira, segunda] = await Promise.all([mod.install(args), mod.install(args)]);
	assert.match(primeira, /instalado/, "a primeira conclui");
	assert.match(segunda, /outra janela/, "a segunda avisa a outra janela");
	assert.equal(fs.existsSync(path.join(micro(env), "instalando.lock")), false, "a trava sai no fim");
}

// 12) resumo: stderr real do npm devolve a linha do código, sem ajuda nem caminho do log; sem linha de código, devolve os erros
{
	const real = [
		"npm error code E404",
		"npm error 404 Not Found - GET https://registry.npmjs.org/x - Not found",
		"npm error A complete log of this run can be found in: C:\\Users\\pessoa\\AppData\\Local\\npm-cache\\_logs\\2026-12-24.log",
		"npm error Help: https://docs.npmjs.com/cli/v10/commands/npm-install",
	].join("\n");
	const r = mod.resumo(real);
	assert.equal(r, "npm error code E404", "só a linha do código, sem ajuda nem caminho do log");
	const sem = mod.resumo("npm error network timeout\nnpm error other");
	assert.match(sem, /network timeout/, "sem linha de código, devolve os erros");
}

// 13) carga do modelo em processo filho: saída normal durante a carga tira a marca (próxima abertura usa "auto");
// encerramento à força deixa a marca (próxima abertura usa a CPU: limite conhecido)
{
	const env = agente();
	instalacaoAnterior(env);
	const sinal = path.join(base, "carga-iniciou");
	const filho = path.join(base, "filho-carga.mjs");
	fs.writeFileSync(filho, `
import fs from "node:fs";
const mod = await import(${JSON.stringify(pathToFileURL(path.join(here, "..", "extensions", "pink-microfone.ts")).href)});
const motor = { sherpa: { Vad: class {} }, decibri: { Microphone: class { on() {} stop() {} } }, transcribe: { TranscribeModel: { load: async (_f, opts) => { fs.writeFileSync(process.env.SINAL_CARGA, opts.backend); return new Promise(() => {}); } } } };
const m = mod.createMicrofone({ env: { ...process.env }, load: async () => motor, every: () => ({}), stopEvery() {} });
setInterval(() => {}, 1000);
if (process.env.MODO === "normal") setTimeout(() => process.exit(0), 400); // saída normal: o 'exit' do filho tira a marca
await m.start({ getText: () => "", setText() {}, handleInput() {} }, () => {});
`);
	const sair = (modo) => new Promise((ok) => {
		const proc = spawn(process.execPath, [filho], { env: { ...process.env, PINK_CODING_AGENT_DIR: env.PINK_CODING_AGENT_DIR, HF_HOME: env.HF_HOME, SINAL_CARGA: sinal, MODO: modo }, stdio: "ignore" });
		const t0 = Date.now();
		proc.once("exit", () => ok(proc.pid));
		const espera = setInterval(() => {
			if (fs.existsSync(sinal)) { clearInterval(espera); if (modo === "forca") proc.kill("SIGKILL"); }
			else if (Date.now() - t0 > 20000) { clearInterval(espera); proc.kill("SIGKILL"); }
		}, 100);
	});
	// normal: o filho termina durante a carga e a marca dele some
	fs.rmSync(sinal, { force: true });
	const pidNormal = await sair("normal");
	assert.equal(fs.existsSync(path.join(micro(env), `carregando-${pidNormal}`)), false, "saída normal tira a marca");
	const cargas = [];
	const m1 = mod.createMicrofone({ env, load: async () => motorFalso(cargas), every: () => ({}), stopEvery() {} });
	await m1.start(editor(), () => {});
	assert.deepEqual(cargas, ["auto"], "a próxima abertura usa o auto");
	m1.shutdown();
	// à força: a marca fica; a próxima abertura vê o pid morto e usa a CPU
	fs.rmSync(sinal, { force: true });
	const pidForca = await sair("forca");
	assert.equal(fs.existsSync(path.join(micro(env), `carregando-${pidForca}`)), true, "encerrar à força deixa a marca");
	const cargas2 = [];
	const m2 = mod.createMicrofone({ env, load: async () => motorFalso(cargas2), every: () => ({}), stopEvery() {} });
	await m2.start(editor(), () => {});
	assert.deepEqual(cargas2, ["cpu"], "a próxima abertura usa a CPU (limite conhecido)");
	m2.shutdown();
}

console.log("microfone logica ok");
