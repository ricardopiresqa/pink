// Worktree opcional (owner 2026-12-08, card 1dfwh7kjrmn): desligado por padrão. /worktree novo <nome> cria uma cópia de
// trabalho em ~/.pink/worktrees/<projeto>/<nome> numa branch pink/<nome>; /worktree sair mostra o que mudou e pergunta
// (manter, integrar ou descartar). Nunca apaga trabalho sem confirmação; o git roda por execFile, com cwd fixo.
import { choose, completeFrom, t } from "./pink-i18n.ts";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NAME = /^[a-z0-9-]{1,40}$/;
const ROOT = path.join(os.homedir(), ".pink", "worktrees");
// configuração do repositório que roda programa fica desligada (igual ao /review, owner 2026-11-19)
const SAFE_CONFIG = ["-c", "core.fsmonitor=", "-c", "core.pager=cat", "-c", "core.quotePath=false"];

type Result = { ok: boolean; out: string; err: string; missing: boolean };
type Meta = { name: string; project: string; dir: string; origin: string; base: string; branch: string };

// owner 2026-12-08: execFile com array de argumentos, sem shell; quem chama passa o cwd
export const git = (args: string[], cwd: string) =>
	new Promise<Result>((resolve) => {
		execFile("git", [...SAFE_CONFIG, ...args], { cwd, encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } }, (error: any, stdout: any, stderr: any) => {
			resolve({ ok: !error, out: String(stdout ?? ""), err: String(stderr || error?.message || "").trim(), missing: error?.code === "ENOENT" });
		});
	});

// pasta do projeto: só letras minúsculas, números e hífen (o nome da pasta vem do usuário)
const slug = (root: string) => path.basename(root).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "projeto";
const metaFile = (project: string, name: string) => path.join(ROOT, project, `${name}.json`);
const same = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const list = (dir: string) => {
	try {
		return fs.readdirSync(dir);
	} catch {
		return [];
	}
};

// owner 2026-12-08: a meta vem de arquivo editável; só vale se bater com o que o Pink criaria (pasta, branch, origem).
// Qualquer diferença = meta inválida e ignorada: nada é apagado a partir dela. A pasta usada é a recalculada, nunca a do arquivo.
const valid = (raw: any, project: string): Meta | undefined => {
	const { name, origin, base, branch } = raw ?? {};
	if (typeof name !== "string" || !NAME.test(name) || !NAME.test(project)) return undefined;
	if (branch !== `pink/${name}` || typeof origin !== "string" || typeof base !== "string" || typeof raw.dir !== "string") return undefined;
	const dir = path.join(ROOT, project, name);
	const rel = path.relative(ROOT, path.resolve(raw.dir));
	if (!same(path.resolve(raw.dir), dir) || path.isAbsolute(rel) || rel.split(path.sep).includes("..")) return undefined;
	const repo = path.resolve(origin);
	if (!fs.existsSync(repo) || !fs.existsSync(path.join(repo, ".git"))) return undefined;
	return { name, project, dir, origin: repo, base, branch };
};

// worktrees que o Pink criou: lidos da pasta de controle, para achar o worktree mesmo depois de reabrir o Pink
const metas = (): Meta[] => {
	const out: Meta[] = [];
	for (const project of list(ROOT)) {
		for (const file of list(path.join(ROOT, project))) {
			if (!file.endsWith(".json")) continue;
			try {
				const meta = valid(JSON.parse(fs.readFileSync(path.join(ROOT, project, file), "utf8")), project);
				if (meta && same(path.basename(file, ".json"), meta.name)) out.push(meta);
			} catch {}
		}
	}
	return out;
};

const summary = async (meta: Meta) => {
	const status = (await git(["status", "--short"], meta.dir)).out.trim();
	const stat = (await git(["diff", "--stat", "HEAD"], meta.dir)).out.trim();
	const files = status ? status.split(/\r?\n/).length : 0;
	return { status, text: t(`${files} arquivo(s) mudado(s) no worktree${stat ? `\n${stat}` : ""}`, `${files} archivo(s) cambiado(s) en el worktree${stat ? `\n${stat}` : ""}`, `${files} file(s) changed in the worktree${stat ? `\n${stat}` : ""}`) };
};

export default function (pink: any) {
	if (process.env.PINK_SUBAGENT) return; // subagente não cria worktree
	let last: Meta | undefined; // worktree criado nesta sessão (a sessão continua na pasta original)

	pink.on("session_start", async () => {
		last = undefined;
	});

	// o worktree desta pasta: o criado nesta sessão, ou o que tem esta pasta como própria
	const current = (cwd: string) => (last && (same(last.dir, cwd) || same(last.origin, cwd)) ? last : metas().find((meta) => same(meta.dir, cwd)));

	const novo = async (ctx: any, name: string) => {
		if (!NAME.test(name)) return ctx.ui.notify(t("Nome inválido: use só letras minúsculas, números e hífen (até 40).", "Nombre no válido: usa solo letras minúsculas, números y guion (hasta 40).", "Invalid name: use only lowercase letters, numbers and hyphens (up to 40)."), "error");
		if (last) return ctx.ui.notify(t(`Já há um worktree desta sessão (${last.dir}): rode /worktree sair antes.`, `Ya hay un worktree de esta sesión (${last.dir}): ejecuta /worktree sair antes.`, `This session already has a worktree (${last.dir}): run /worktree sair first.`), "error");
		const cwd = ctx?.cwd ?? process.cwd();
		const top = await git(["rev-parse", "--show-toplevel"], cwd);
		if (top.missing) return ctx.ui.notify(t("O git não foi encontrado no PATH: instale o git para usar o worktree.", "No se encontró git en el PATH: instala git para usar el worktree.", "git was not found in PATH: install git to use worktrees."), "error");
		if (!top.ok) return ctx.ui.notify(t("Esta pasta não é um repositório git. Abra o Pink numa pasta com git.", "Esta carpeta no es un repositorio git. Abre Pink en una carpeta con git.", "This folder is not a git repository. Open Pink in a git folder."), "error");
		const origin = path.resolve(top.out.trim());
		const project = slug(origin);
		const dir = path.join(ROOT, project, name);
		const branch = `pink/${name}`;
		if (!dir.startsWith(ROOT + path.sep) || dir.includes("..")) return ctx.ui.notify(t("Caminho recusado.", "Ruta rechazada.", "Path refused."), "error");
		if (fs.existsSync(dir) || fs.existsSync(metaFile(project, name))) return ctx.ui.notify(t(`A pasta ${dir} já existe: escolha outro nome.`, `La carpeta ${dir} ya existe: elige otro nombre.`, `The folder ${dir} already exists: pick another name.`), "error");
		if ((await git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], origin)).ok) return ctx.ui.notify(t(`A branch ${branch} já existe: escolha outro nome.`, `La rama ${branch} ya existe: elige otro nombre.`, `The branch ${branch} already exists: pick another name.`), "error");
		const head = (await git(["rev-parse", "--abbrev-ref", "HEAD"], origin)).out.trim();
		const base = head === "HEAD" ? "" : head; // sem branch (HEAD solto), a integração não tem para onde ir
		fs.mkdirSync(path.dirname(dir), { recursive: true });
		const add = await git(["worktree", "add", "-b", branch, dir], origin);
		if (!add.ok) return ctx.ui.notify(t(`Não criei o worktree: ${add.err}`, `No creé el worktree: ${add.err}`, `Could not create the worktree: ${add.err}`), "error");
		const meta: Meta = { name, project, dir, origin, base, branch };
		fs.writeFileSync(metaFile(project, name), JSON.stringify(meta, null, 2), { flag: "wx" });
		last = meta;
		ctx.ui.notify(t(`Worktree criado em ${dir} (branch ${branch}). Esta sessão continua na pasta original: abra uma sessão nova nessa pasta para trabalhar nele.`, `Worktree creado en ${dir} (rama ${branch}). Esta sesión sigue en la carpeta original: abre una sesión nueva en esa carpeta para trabajar en él.`, `Worktree created at ${dir} (branch ${branch}). This session stays in the original folder: open a new session in that folder to work in it.`), "info");
	};

	const status = async (ctx: any) => {
		const meta = current(ctx?.cwd ?? process.cwd());
		if (!meta) return ctx.ui.notify(t("Nenhum worktree do Pink nesta pasta.", "Ningún worktree de Pink en esta carpeta.", "No Pink worktree in this folder."), "info");
		ctx.ui.notify(`${meta.dir} (${meta.branch})\n${(await summary(meta)).text}`, "info");
	};

	const sair = async (ctx: any) => {
		const meta = current(ctx?.cwd ?? process.cwd());
		if (!meta) return ctx.ui.notify(t("Nenhum worktree do Pink nesta pasta.", "Ningún worktree de Pink en esta carpeta.", "No Pink worktree in this folder."), "info");
		const { status: dirty, text } = await summary(meta);
		ctx.ui.notify(`${meta.dir} (${meta.branch})\n${text}`, "info");
		const pick = await choose(ctx, t("O que fazer com o worktree?", "¿Qué hacer con el worktree?", "What to do with the worktree?"), [
			{ value: "keep", label: t("Manter", "Mantener", "Keep"), description: t("fica como está", "queda como está", "stays as it is") },
			{ value: "merge", label: t(`Integrar em ${meta.base || "(sem branch)"}`, `Integrar en ${meta.base || "(sin rama)"}`, `Merge into ${meta.base || "(no branch)"}`), description: t("merge da pink/ na branch original", "merge de pink/ en la rama original", "merge pink/ into the original branch") },
			{ value: "discard", label: t("Descartar", "Descartar", "Discard"), description: t("apaga a pasta e a branch", "borra la carpeta y la rama", "deletes the folder and the branch") },
		]);
		if (pick === "merge") {
			if (!meta.base) return ctx.ui.notify(t("A pasta original está sem branch (HEAD solto): não há onde integrar.", "La carpeta original está sin rama (HEAD suelto): no hay dónde integrar.", "The original folder has no branch (detached HEAD): nowhere to merge."), "error");
			if (dirty) return ctx.ui.notify(t("Há mudanças não commitadas no worktree: commite ou descarte antes de integrar.", "Hay cambios sin confirmar en el worktree: confirma o descarta antes de integrar.", "There are uncommitted changes in the worktree: commit or discard them before merging."), "error");
			const at = (await git(["rev-parse", "--abbrev-ref", "HEAD"], meta.origin)).out.trim();
			if (at !== meta.base) return ctx.ui.notify(t(`A pasta original está em ${at}, não em ${meta.base}: troque de branch e tente de novo.`, `La carpeta original está en ${at}, no en ${meta.base}: cambia de rama e inténtalo de nuevo.`, `The original folder is on ${at}, not ${meta.base}: switch branch and try again.`), "error");
			if ((await git(["status", "--porcelain"], meta.origin)).out.trim()) return ctx.ui.notify(t("A pasta original tem mudanças não commitadas: commite ou guarde antes de integrar.", "La carpeta original tiene cambios sin confirmar: confírmalos o guárdalos antes de integrar.", "The original folder has uncommitted changes: commit or stash them before merging."), "error");
			const ok = await ctx.ui.confirm(t("Integrar o worktree?", "¿Integrar el worktree?", "Merge the worktree?"), t(`Faz merge de ${meta.branch} em ${meta.base} na pasta original, depois apaga o worktree e a branch.`, `Hace merge de ${meta.branch} en ${meta.base} en la carpeta original, luego borra el worktree y la rama.`, `Merges ${meta.branch} into ${meta.base} in the original folder, then deletes the worktree and the branch.`));
			if (!ok) return;
			const merge = await git(["merge", "--no-ff", "-m", `Integra ${meta.branch} (worktree Pink)`, meta.branch], meta.origin);
			if (!merge.ok) {
				// deixa a pasta original sem merge em andamento; worktree e branch continuam intactos (owner 2026-12-08)
				await git(["merge", "--abort"], meta.origin);
				return ctx.ui.notify(t("Conflito ao integrar: nada foi perdido e nada foi apagado. Resolva o conflito e tente de novo.", "Conflicto al integrar: no se perdió nada y no se borró nada. Resuelve el conflicto e inténtalo de nuevo.", "Conflict while merging: nothing was lost and nothing was deleted. Resolve the conflict and try again."), "error");
			}
			await git(["worktree", "remove", meta.dir], meta.origin);
			await git(["branch", "-d", meta.branch], meta.origin);
			fs.rmSync(metaFile(meta.project, meta.name), { force: true });
			if (last && same(last.dir, meta.dir)) last = undefined;
			return ctx.ui.notify(t(`Integrado em ${meta.base}; worktree e branch apagados.`, `Integrado en ${meta.base}; worktree y rama borrados.`, `Merged into ${meta.base}; worktree and branch deleted.`), "info");
		}
		if (pick === "discard") {
			// descarte só com confirmação explícita e com a interface aberta (sem tela, não apaga nada)
			if (!ctx?.hasUI) return ctx.ui.notify(t("Sem tela não descarto: rode /worktree sair com a sessão aberta.", "Sin pantalla no descarto: ejecuta /worktree sair con la sesión abierta.", "Without a screen I will not discard: run /worktree sair with the session open."), "warning");
			const ok = await ctx.ui.confirm(t("Descartar o worktree?", "¿Descartar el worktree?", "Discard the worktree?"), t(`Apaga ${meta.dir} e a branch ${meta.branch} com tudo que não foi integrado. Não dá para desfazer.`, `Borra ${meta.dir} y la rama ${meta.branch} con todo lo no integrado. No se puede deshacer.`, `Deletes ${meta.dir} and the branch ${meta.branch} with everything not merged. This cannot be undone.`));
			if (!ok) return ctx.ui.notify(t("Descarte cancelado: nada foi apagado.", "Descarte cancelado: no se borró nada.", "Discard cancelled: nothing was deleted."), "info");
			const rm = await git(["worktree", "remove", "--force", meta.dir], meta.origin);
			if (!rm.ok) return ctx.ui.notify(t(`Não consegui remover a pasta: ${rm.err}`, `No pude quitar la carpeta: ${rm.err}`, `Could not remove the folder: ${rm.err}`), "error");
			await git(["branch", "-D", meta.branch], meta.origin);
			fs.rmSync(metaFile(meta.project, meta.name), { force: true });
			if (last && same(last.dir, meta.dir)) last = undefined;
			return ctx.ui.notify(t("Worktree e branch descartados.", "Worktree y rama descartados.", "Worktree and branch discarded."), "info");
		}
		if (pick === "keep" || pick === undefined) ctx.ui.notify(t(`Mantido em ${meta.dir} (branch ${meta.branch}).`, `Mantenido en ${meta.dir} (rama ${meta.branch}).`, `Kept at ${meta.dir} (branch ${meta.branch}).`), "info");
	};

	pink.registerCommand("worktree", {
		getArgumentCompletions: completeFrom(() => [
			{ value: "novo", description: t("cria um worktree com a branch pink/<nome>", "crea un worktree con la rama pink/<nombre>", "creates a worktree on branch pink/<name>") },
			{ value: "status", description: t("mostra o worktree desta pasta", "muestra el worktree de esta carpeta", "shows this folder's worktree") },
			{ value: "sair", description: t("mantém, integra ou descarta", "mantiene, integra o descarta", "keep, merge or discard") },
		]),
		description: t("Worktree opcional do Pink: /worktree novo <nome> | status | sair", "Worktree opcional de Pink: /worktree novo <nombre> | status | sair", "Optional Pink worktree: /worktree novo <name> | status | sair"),
		handler: async (args: string, ctx: any) => {
			if (ctx?.isProjectTrusted?.() !== true) return ctx.ui.notify(t("Pasta não confiável: o /worktree fica desligado (o git do projeto poderia rodar programas dele).", "Carpeta no confiable: /worktree está desactivado (el git del proyecto podría ejecutar programas suyos).", "Untrusted folder: /worktree is disabled (the project's git could run its programs)."), "error");
			const [sub, name = "", ...extra] = String(args ?? "").trim().split(/\s+/).filter(Boolean);
			const usage = t("Uso: /worktree novo <nome> | status | sair", "Uso: /worktree novo <nombre> | status | sair", "Usage: /worktree novo <name> | status | sair");
			// owner 2026-12-08: argumento sobrando não é ignorado em silêncio
			if (sub === "novo") return extra.length ? ctx.ui.notify(usage, "warning") : novo(ctx, name);
			if (sub === "sair") return sair(ctx);
			if (!sub || sub === "status") return status(ctx);
			ctx.ui.notify(usage, "warning");
		},
	});
}
