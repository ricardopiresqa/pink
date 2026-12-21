// /diff ao vivo (extensions/pink-diff-vivo.ts) com host falso e repositórios Git reais numa pasta temporária.
// Uso: node diff_vivo_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado em cada cenário.
// Os setInterval são contados para provar que o timer do painel é limpo ao fechar.
import { pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const root = process.argv[2];
const base = process.argv[3];
const agentDir = path.join(base, "agent");
fs.mkdirSync(agentDir, { recursive: true });
fs.writeFileSync(path.join(agentDir, "idioma"), "pt");
process.env.PINK_CODING_AGENT_DIR = agentDir;

// conta os intervalos vivos (o painel usa setInterval de 1 s)
const liveIntervals = new Set();
const rawSetInterval = globalThis.setInterval;
const rawClearInterval = globalThis.clearInterval;
globalThis.setInterval = (fn, ms, ...rest) => { const id = rawSetInterval(fn, ms, ...rest); liveIntervals.add(id); return id; };
globalThis.clearInterval = (id) => { liveIntervals.delete(id); return rawClearInterval(id); };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(check, timeout = 6000) {
	const start = Date.now();
	while (Date.now() - start < timeout) {
		if (check()) return true;
		await sleep(40);
	}
	return check();
}
const git = (cwd, args) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString();
function repo(name, lines = 40) {
	const dir = path.join(base, name);
	fs.mkdirSync(dir, { recursive: true });
	git(dir, ["init", "-q"]);
	git(dir, ["config", "user.email", "t@t.t"]);
	git(dir, ["config", "user.name", "t"]);
	fs.writeFileSync(path.join(dir, "a.txt"), Array.from({ length: lines }, (_, i) => `linha ${i + 1}`).join("\n") + "\n");
	git(dir, ["add", "."]);
	git(dir, ["commit", "-q", "-m", "base"]);
	return dir;
}
const modifyA = (dir) => {
	const text = fs.readFileSync(path.join(dir, "a.txt"), "utf8").split("\n");
	text[4] = "linha 5 mudou"; text[19] = "linha 20 mudou"; text[34] = "linha 35 mudou";
	fs.writeFileSync(path.join(dir, "a.txt"), text.join("\n"));
};
const edit = (file) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "edit", arguments: { path: file } }] } });
const write = (file) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "write", arguments: { path: file } }] } });

let seq = 0;
const load = () => import(pathToFileURL(path.join(root, "extensions", "pink-diff-vivo.ts")).href + `?v=${++seq}`);

async function rig(cwd, entries, mode = "tui") {
	const mod = await load(); // módulo novo: o `open` de cada cenário começa limpo
	const handlers = {}, commands = {}, notes = [], customs = [];
	mod.default({ on: (event, fn) => ((handlers[event] ??= []).push(fn)), registerCommand: (name, def) => (commands[name] = def) });
	const ctx = {
		mode, cwd,
		sessionManager: { getBranch: () => entries, getEntries: () => entries },
		ui: {
			notify: (text, level) => notes.push({ text, level }),
			custom: (factory, options) => {
				const screen = { requestRender() {} };
				const comp = factory(screen, { fg: (_name, text) => text }, {}, () => (comp.closedCalls = (comp.closedCalls ?? 0) + 1));
				customs.push({ comp, options });
				return Promise.resolve();
			},
		},
	};
	const text = () => (customs.at(-1) ? customs.at(-1).comp.render(120).join("\n") : "");
	return {
		notes, customs, text,
		open: () => commands.diff.handler("", ctx),
		press: (key) => customs.at(-1).comp.handleInput(key),
		emitResult: (toolName, file) => (handlers.tool_result ?? []).forEach((fn) => fn({ toolName, input: { path: file }, isError: false }, ctx)),
	};
}

const out = {};

// D1: sem Git: avisa e não abre
{
	const dir = path.join(base, "sem-git");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "x.txt"), "x\n");
	const r = await rig(dir, [write("x.txt")]);
	await r.open();
	const last = r.notes.at(-1);
	out.d1_semGit = { panels: r.customs.length, level: last?.level ?? null, mentionsGit: /Git/.test(last?.text ?? "") };
}
// D2: arquivo rastreado editado: +, -, @@
{
	const dir = repo("trk");
	modifyA(dir);
	const r = await rig(dir, [edit("a.txt")]);
	await r.open();
	await waitFor(() => /@@/.test(r.text()));
	const t = r.text();
	out.d2_rastreado = { panels: r.customs.length, hunk: /@@/.test(t), minus: /^-linha 5 mudou$/m.test(t) || /^-linha 5$/m.test(t), plus: /^\+linha 5 mudou$/m.test(t), infoHasFile: /a\.txt/.test(t) };
}
// D3: arquivo novo não rastreado entra via --no-index
{
	const dir = repo("novo");
	fs.writeFileSync(path.join(dir, "novo.txt"), "alfa\nbeta\n");
	const r = await rig(dir, [write("novo.txt")]);
	await r.open();
	await waitFor(() => /\+alfa/.test(r.text()));
	const t = r.text();
	out.d3_naoRastreado = { plusAlfa: /^\+alfa$/m.test(t), plusBeta: /^\+beta$/m.test(t), hunk: /@@/.test(t), info: /novo\.txt \(1\/1\)/.test(t), semDiferenca: /Sem diferença/.test(t), statusLabel: (t.match(/novo\.txt \(1\/1\) · (\S+)/) ?? [])[1] ?? null };
}
// D4: tool_result de write dispara refresh e o painel passa a seguir o arquivo novo
{
	const dir = repo("refresh");
	modifyA(dir);
	const entries = [edit("a.txt")];
	const r = await rig(dir, entries);
	await r.open();
	await waitFor(() => /a\.txt \(1\/1\)/.test(r.text()));
	fs.writeFileSync(path.join(dir, "novo.txt"), "um\n");
	entries.push(write("novo.txt"));
	const t0 = Date.now();
	r.emitResult("write", "novo.txt");
	const showed = await waitFor(() => /novo\.txt \(1\/2\)/.test(r.text()), 2500);
	const elapsed = Date.now() - t0;
	const bodyShown = await waitFor(() => /^\+um$/m.test(r.text()), 1500);
	out.d4_refreshEhSegue = { showed, elapsedMs: elapsed, under300ms: elapsed < 300, within1100ms: elapsed <= 1100, bodyShown };
	// D5 (mesmo painel): tab para de seguir; uma nova escrita não muda o arquivo mostrado
	r.press("\t");
	await waitFor(() => /a\.txt \(2\/2\)/.test(r.text()));
	const afterTab = r.text();
	fs.writeFileSync(path.join(dir, "c.txt"), "c\n");
	entries.push(write("c.txt"));
	r.emitResult("write", "c.txt");
	await sleep(300);
	const afterNew = r.text();
	out.d5_tabParaDeSeguir = { afterTabShowsA: /a\.txt \(2\/2\)/.test(afterTab), followLabelGone: !/segue o mais recente/.test(afterTab), stillA: /a\.txt \(\d+\/\d+\)/.test(afterNew) && !/c\.txt \(\d+\/\d+\)/.test(afterNew), cNotShown: !/c\.txt \(/.test(afterNew) };
}
// D6: diff acima de 3000 linhas corta com aviso
{
	const dir = repo("grande");
	fs.writeFileSync(path.join(dir, "big.txt"), Array.from({ length: 3500 }, (_, i) => `l${i}`).join("\n") + "\n");
	const r = await rig(dir, [write("big.txt")]);
	await r.open();
	const shown = await waitFor(() => /Diff cortado em 3000 linhas/.test(r.text()));
	out.d6_corta = { warning: shown };
}
// D7: esc fecha, limpa o timer e a próxima abertura funciona
{
	const dir = repo("esc");
	modifyA(dir);
	const r = await rig(dir, [edit("a.txt")]);
	// conta só os timers criados nesta abertura: painéis de cenários anteriores (não fechados) podem ser descartados por STALE_MS no meio
	const antes = new Set(liveIntervals);
	const novos = () => [...liveIntervals].filter((id) => !antes.has(id)).length;
	await r.open();
	await waitFor(() => /@@/.test(r.text()));
	const opened = novos();
	r.press("\x1b");
	const afterEsc = novos();
	const closed = r.customs[0].comp.closedCalls ?? 0;
	await r.open();
	out.d7_esc = { timerOpened: opened, timerAfterEsc: afterEsc, closed, reopened: r.customs.length };
}
// D8: erro do git no meio do painel vira aviso na tela, sem lançar
{
	const dir = repo("erro");
	modifyA(dir);
	const r = await rig(dir, [edit("a.txt")]);
	await r.open();
	await waitFor(() => /@@/.test(r.text()));
	fs.writeFileSync(path.join(dir, ".git", "index"), "lixo que nao e um indice git");
	let threw = false;
	try { await sleep(1400); } catch { threw = true; }
	const t = r.text();
	out.d8_erroGit = { threw, saysNoDiff: /Sem diferença/.test(t), warns: /Git falhou|Não deu|No se pudo|Git falló|Could not/.test(t), hunkShown: /@@/.test(t), minusShown: /^-linha 5$/m.test(t), plusWholeFile: /^\+linha 1$/m.test(t), sample: t.split("\n").slice(0, 6).join(" | ") };
}
// D9: setas e PgUp/PgDn não passam dos limites
{
	const dir = repo("setas");
	modifyA(dir);
	const r = await rig(dir, [edit("a.txt")]);
	await r.open();
	await waitFor(() => /@@/.test(r.text()));
	for (let i = 0; i < 60; i++) r.press("\x1b[B");
	const bottom = r.text();
	r.press("\x1b[A");
	const upOne = r.text();
	for (let i = 0; i < 80; i++) r.press("\x1b[A");
	const top = r.text();
	for (let i = 0; i < 5; i++) r.press("\x1b[6~");
	const pgBeyond = r.text();
	out.d9_limites = {
		bottomShowsLast: /linha 38/.test(bottom),
		upMovesOne: upOne !== bottom,
		topShowsHunk: /@@/.test(top),
		pgBeyondStillRows: pgBeyond.split("\n").length > 5 && /linha 38|@@|\+linha/.test(pgBeyond),
	};
}
// D12: o host some com o painel sem chamar done (hideOverlay/splice não avisa o componente): /diff precisa abrir de novo
{
	const dir = repo("descartado");
	modifyA(dir);
	const r = await rig(dir, [edit("a.txt")]);
	const before = liveIntervals.size;
	await r.open();
	await waitFor(() => /@@/.test(r.text()));
	// simula a remoção do host: o componente some, done nunca é chamado
	r.customs.length = 0;
	// sem render por 4 s o painel é dado como descartado (STALE_MS em pink-diff-vivo.ts); o render real para junto com o componente
	await new Promise((resolve) => setTimeout(resolve, 4600));
	await r.open();
	const reopened = r.customs.length === 1;
	out.d12_descartado = { reopenedAfterHostDrop: reopened, intervalsLeft: liveIntervals.size - before };
}
// D10: fora do modo TUI avisa e não abre
{
	const dir = repo("print");
	const r = await rig(dir, [edit("a.txt")], "print");
	await r.open();
	out.d10_semTui = { panels: r.customs.length, level: r.notes.at(-1)?.level ?? null, mentionsTui: /TUI/.test(r.notes.at(-1)?.text ?? "") };
}
// D11: arquivo acima de 2 MB fica fora do diff
{
	const dir = repo("pesado");
	fs.writeFileSync(path.join(dir, "grande.bin"), Buffer.alloc(2_100_000, 97));
	const r = await rig(dir, [write("grande.bin")]);
	await r.open();
	const shown = await waitFor(() => /2 MB/.test(r.text()));
	out.d11_maiorQue2MB = { note: shown, panels: r.customs.length };
}

// limpeza: nenhum intervalo do painel pode sobrar depois de todos os cenários fechados
out.liveIntervalsAtEnd = liveIntervals.size;
process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
