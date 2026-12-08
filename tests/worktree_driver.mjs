// /worktree (extensions/pink-worktree.ts) com git real em pastas temporárias, pink falso e ctx falso.
// Uso: node worktree_driver.mjs <pink root> <pasta base>. USERPROFILE/HOME vêm do ambiente (a pasta do agente vira <base>/home).
// Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

register(new URL("./equipe_hooks.mjs", import.meta.url));
// identidade do git para o merge do driver (o HOME de teste não tem .gitconfig)
process.env.GIT_AUTHOR_NAME ??= "tifa";
process.env.GIT_AUTHOR_EMAIL ??= "tifa@test.local";
process.env.GIT_COMMITTER_NAME ??= "tifa";
process.env.GIT_COMMITTER_EMAIL ??= "tifa@test.local";
const root = process.argv[2];
const base = process.argv[3];
const out = {};

const handlers = {};
const commands = {};
const pink = {
	on: (name, fn) => (handlers[name] ??= []).push(fn),
	registerCommand: (name, spec) => (commands[name] = spec),
};
const wt = await import(pathToFileURL(path.join(root, "extensions", "pink-worktree.ts")).href);
wt.default(pink);
const ROOT = path.join(process.env.USERPROFILE ?? base, ".pink", "worktrees");

const git = (cwd, ...args) => execFileSync("git", ["-c", "user.email=tifa@test.local", "-c", "user.name=tifa", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryGit = (cwd, ...args) => {
	try {
		return { ok: true, out: git(cwd, ...args) };
	} catch (error) {
		return { ok: false, out: String(error.stderr ?? error.message) };
	}
};
const mkRepo = (name) => {
	const dir = path.join(base, name);
	fs.mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q");
	fs.writeFileSync(path.join(dir, "a.txt"), "base\n");
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", "init");
	return dir;
};
const branchOf = (dir) => git(dir, "rev-parse", "--abbrev-ref", "HEAD");
const hasBranch = (dir, branch) => tryGit(dir, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`).ok;
const commitFile = (dir, file, text, msg) => {
	fs.writeFileSync(path.join(dir, file), text);
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", msg);
};
const exists = (p) => fs.existsSync(p);
const readText = (p) => (exists(p) ? fs.readFileSync(p, "utf8") : null);
const projectDir = (repo) => path.join(ROOT, path.basename(repo).toLowerCase());
const wtDir = (repo, name) => path.join(projectDir(repo), name);

// ctx falso: escolhas do select pelo prefixo do rótulo, confirm pela fila
function ctxFor(cwd, opts = {}) {
	const notes = [];
	const choices = [...(opts.choices ?? [])];
	const confirms = [...(opts.confirms ?? [])];
	const confirmCalls = [];
	const ctx = {
		cwd,
		hasUI: opts.hasUI ?? true,
		isProjectTrusted: () => opts.trusted ?? true,
		ui: {
			notify: (text, level) => notes.push({ text, level }),
			select: async (title, labels) => {
				const kw = choices.shift();
				return labels.find((l) => l.startsWith(kw));
			},
			confirm: async (title, msg) => {
				confirmCalls.push(title);
				return confirms.length ? confirms.shift() : false;
			},
		},
	};
	return { ctx, notes, confirmCalls };
}
const call = async (args, cwd, opts = {}) => {
	const c = ctxFor(cwd, opts);
	await commands.worktree.handler(args, c.ctx);
	return c;
};
const reset = async () => handlers.session_start[0]({}, ctxFor(base).ctx);
const last = (c) => c.notes.at(-1) ?? {};

// 1. nome inválido: nada criado, nada executado
const R1 = mkRepo("r1");
const bad = ["../x", "A_b", "a;touch pwned", "a$(touch pwned)", "`x`", "", "a".repeat(41), "Upper"];
const levels = [];
for (const n of bad) levels.push(last(await call(`novo ${n}`, R1)).level ?? null);
out.w1_levels = levels;
out.w1_pwned_created = exists(path.join(base, "pwned")) || exists(path.join(R1, "pwned"));
out.w1_root_entries = exists(ROOT) ? fs.readdirSync(ROOT) : [];
out.w1_worktree_count = git(R1, "worktree", "list").split("\n").length;
// argumento sobrando é ignorado em silêncio (observado)
const extra = await call("novo ok-extra zzz", R1);
out.w1_extra_arg_level = last(extra).level ?? null;
out.w1_extra_arg_dir = exists(wtDir(R1, "ok-extra"));
// o worktree criado ficou na sessão: a próxima sessão começa limpa
await reset();

// 2. pasta que não é git
const NG = path.join(base, "nogit");
fs.mkdirSync(NG, { recursive: true });
out.w2_text = last(await call("novo ok-2", NG)).text ?? null;
out.w2_root_created = exists(ROOT) && fs.readdirSync(ROOT).length > 0 && fs.readdirSync(ROOT).some((p) => p.startsWith("nogit"));

// 3. caminho feliz
const originalBranch = branchOf(R1);
out.w3_level = last(await call("novo ok-1", R1)).level ?? null;
out.w3_dir_exists = exists(wtDir(R1, "ok-1"));
out.w3_branch_exists = hasBranch(R1, "pink/ok-1");
const meta1 = readText(path.join(projectDir(R1), "ok-1.json"));
out.w3_meta_branch = meta1 ? JSON.parse(meta1).branch : null;
out.w3_origin_branch_unchanged = branchOf(R1) === originalBranch;

// 4. duplicados: mesma sessão, pasta existente, branch existente
out.w4_same_session_text = last(await call("novo ok-1", R1)).text ?? null;
await reset();
out.w4_dup_dir_text = last(await call("novo ok-1", R1)).text ?? null;
git(R1, "branch", "pink/ok-2");
out.w4_dup_branch_text = last(await call("novo ok-2", R1)).text ?? null;
out.w4_ok2_dir_created = exists(wtDir(R1, "ok-2"));

// 5. pasta não confiável
out.w5_text = last(await call("novo ok-5", R1, { trusted: false })).text ?? null;
out.w5_dir_created = exists(wtDir(R1, "ok-5"));

// 6. status
out.w6_worktree_text = last(await call("status", wtDir(R1, "ok-1"))).text ?? null;
const unrelated = path.join(base, "unrelated");
fs.mkdirSync(unrelated, { recursive: true });
out.w6_unrelated_text = last(await call("status", unrelated)).text ?? null;

// 7. descartar o próprio worktree com confirmação
await reset();
await call("novo ok-3", R1);
fs.writeFileSync(path.join(wtDir(R1, "ok-3"), "lixo.txt"), "descartável\n");
const d7 = await call("sair", R1, { choices: ["Descartar"], confirms: [true] });
out.w7_confirm_calls = d7.confirmCalls.length;
out.w7_dir_gone = !exists(wtDir(R1, "ok-3"));
out.w7_branch_gone = !hasBranch(R1, "pink/ok-3");
out.w7_meta_gone = !exists(path.join(projectDir(R1), "ok-3.json"));
out.w7_origin_file_intact = readText(path.join(R1, "a.txt")) === "base\n";

// 8. descartar recusado: nada apagado
await reset();
await call("novo ok-4", R1);
const d8 = await call("sair", R1, { choices: ["Descartar"], confirms: [false] });
out.w8_text = last(d8).text ?? null;
out.w8_dir_kept = exists(wtDir(R1, "ok-4"));
out.w8_branch_kept = hasBranch(R1, "pink/ok-4");

// 9. descartar sem tela: nada apagado mesmo com a escolha
await reset();
await call("novo ok-6", R1);
const d9 = await call("sair", R1, { hasUI: false, choices: ["Descartar"], confirms: [true] });
out.w9_confirm_calls = d9.confirmCalls.length;
out.w9_dir_kept = exists(wtDir(R1, "ok-6"));

// 10. integrar sem conflito
await reset();
const R3 = mkRepo("r3");
await call("novo ok-7", R3);
commitFile(wtDir(R3, "ok-7"), "b.txt", "do worktree\n", "wt commit");
const m10 = await call("sair", R3, { choices: ["Integrar"], confirms: [true] });
out.w10_level = last(m10).level ?? null;
// no Windows o core.autocrlf do Git for Windows grava CRLF no checkout do merge: compara sem o \r
out.w10_origin_has_file = readText(path.join(R3, "b.txt"))?.replace(/\r\n/g, "\n") === "do worktree\n";
out.w10_dir_gone = !exists(wtDir(R3, "ok-7"));
out.w10_branch_gone = !hasBranch(R3, "pink/ok-7");
out.w10_merge_commit = git(R3, "log", "-1", "--format=%s");

// 11. integrar com conflito: nada se perde
await reset();
const R4 = mkRepo("r4");
await call("novo ok-8", R4);
commitFile(wtDir(R4, "ok-8"), "a.txt", "mudança do worktree\n", "wt change");
commitFile(R4, "a.txt", "mudança da original\n", "origin change");
const m11 = await call("sair", R4, { choices: ["Integrar"], confirms: [true] });
out.w11_text = last(m11).text ?? null;
out.w11_dir_kept = exists(wtDir(R4, "ok-8"));
out.w11_branch_kept = hasBranch(R4, "pink/ok-8");
out.w11_wt_content = readText(path.join(wtDir(R4, "ok-8"), "a.txt"));
out.w11_branch_commit_reachable = tryGit(R4, "log", "-1", "--format=%s", "pink/ok-8").out === "wt change";
out.w11_origin_unmerged = git(R4, "status", "--porcelain").includes("a.txt");
out.w11_merge_in_progress = exists(path.join(R4, ".git", "MERGE_HEAD"));

// 12. integrar com worktree sujo: recusado antes da confirmação
await reset();
const R5 = mkRepo("r5");
await call("novo ok-9", R5);
fs.writeFileSync(path.join(wtDir(R5, "ok-9"), "sujo.txt"), "sem commit\n");
const headR5 = git(R5, "rev-parse", "HEAD");
const m12 = await call("sair", R5, { choices: ["Integrar"], confirms: [true] });
out.w12_text = last(m12).text ?? null;
out.w12_confirm_calls = m12.confirmCalls.length;
out.w12_head_same = git(R5, "rev-parse", "HEAD") === headR5;

// 13. integrar com a pasta original suja: recusado
await reset();
const R6 = mkRepo("r6");
await call("novo ok-10", R6);
commitFile(wtDir(R6, "ok-10"), "b.txt", "x\n", "wt");
fs.writeFileSync(path.join(R6, "sujo.txt"), "sem commit\n");
const headR6 = git(R6, "rev-parse", "HEAD");
const m13 = await call("sair", R6, { choices: ["Integrar"], confirms: [true] });
out.w13_text = last(m13).text ?? null;
out.w13_confirm_calls = m13.confirmCalls.length;
out.w13_head_same = git(R6, "rev-parse", "HEAD") === headR6;

// 14. pasta original em outra branch: recusado
await reset();
const R7 = mkRepo("r7");
await call("novo ok-11", R7);
commitFile(wtDir(R7, "ok-11"), "b.txt", "x\n", "wt");
git(R7, "checkout", "-q", "-b", "outra");
const m14 = await call("sair", R7, { choices: ["Integrar"], confirms: [true] });
out.w14_text = last(m14).text ?? null;
out.w14_confirm_calls = m14.confirmCalls.length;

// 15. meta adulterada com caminho que sai da pasta do Pink (..): descartar não pode tocar em worktree alheio
await reset();
const R8 = mkRepo("r8");
const outside = path.join(base, "outside-wt");
git(R8, "worktree", "add", "-q", "-b", "keepme", outside);
fs.writeFileSync(path.join(outside, "trabalho.txt"), "trabalho alheio\n");
fs.mkdirSync(path.join(ROOT, "r8proj"), { recursive: true });
// ROOT = <home>/.pink/worktrees: três ".." chegam em <home>/.. = <base>
const evil = { name: "evil", project: "r8proj", dir: `${ROOT}${path.sep}..${path.sep}..${path.sep}..${path.sep}outside-wt`, origin: R8, base: branchOf(R8), branch: "keepme" };
fs.writeFileSync(path.join(ROOT, "r8proj", "evil.json"), JSON.stringify(evil));
const m15 = await call("sair", outside, { choices: ["Descartar"], confirms: [true] });
out.w15_outside_exists = exists(outside);
out.w15_work_file_exists = exists(path.join(outside, "trabalho.txt"));
out.w15_branch_exists = hasBranch(R8, "keepme");
out.w15_confirm_calls = m15.confirmCalls.length;

// 16. metas inválidas (variadas) com worktree real e trabalho não commitado: descartar não pode apagar nenhuma
await reset();
const R9 = mkRepo("r9");
const proj9 = path.join(ROOT, "r9proj");
fs.mkdirSync(proj9, { recursive: true });
const mkWt = (dir, branch) => {
	git(R9, "worktree", "add", "-q", "-b", branch, dir);
	fs.writeFileSync(path.join(dir, "trabalho.txt"), "não commitado\n");
	return dir;
};
const writeMeta = (file, obj) => fs.writeFileSync(path.join(proj9, file), JSON.stringify({ project: "r9proj", origin: R9, base: branchOf(R9), ...obj }));
// a) dir com ".." saindo da pasta do Pink (três níveis chegam em <base>)
const dA = mkWt(path.join(base, "out-a"), "pink/evila");
writeMeta("evila.json", { name: "evila", branch: "pink/evila", dir: `${ROOT}${path.sep}..${path.sep}..${path.sep}..${path.sep}out-a` });
// b) dir absoluto fora do ROOT
const dB = mkWt(path.join(base, "out-b"), "pink/evilb");
writeMeta("evilb.json", { name: "evilb", branch: "pink/evilb", dir: dB });
// c) branch sem pink/ (pasta certa dentro do ROOT)
const dC = mkWt(path.join(proj9, "okc"), "keepc");
writeMeta("okc.json", { name: "okc", branch: "keepc", dir: dC });
// d) nome com caractere inválido
const dD = mkWt(path.join(proj9, "Evil_1"), "pink/Evil_1");
writeMeta("Evil_1.json", { name: "Evil_1", branch: "pink/Evil_1", dir: dD });
// e) origin que não existe
const dE = mkWt(path.join(proj9, "oke"), "pink/oke");
writeMeta("oke.json", { name: "oke", branch: "pink/oke", dir: dE, origin: path.join(base, "nao-existe") });
const kept = {};
let confirms16 = 0;
for (const [label, dir] of [["a", dA], ["b", dB], ["c", dC], ["d", dD], ["e", dE]]) {
	await reset();
	const c = await call("sair", dir, { choices: ["Descartar"], confirms: [true] });
	confirms16 += c.confirmCalls.length;
	kept[label] = exists(dir) && exists(path.join(dir, "trabalho.txt"));
}
out.w16_dirs_kept = kept;
out.w16_branches_kept = { a: hasBranch(R9, "pink/evila"), b: hasBranch(R9, "pink/evilb"), c: hasBranch(R9, "keepc"), d: hasBranch(R9, "pink/Evil_1"), e: hasBranch(R9, "pink/oke") };
out.w16_confirm_calls = confirms16;

console.log(JSON.stringify(out));
