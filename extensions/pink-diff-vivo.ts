// owner 2026-12-08: /diff abre um painel com o diff git dos arquivos que o agente alterou nesta sessão. O painel se recarrega
// sozinho a cada segundo e no edit/write que chega. Reusa a lista ALTERAÇÕES (changesFromBranch) e o repositório (undoStore,
// runGit) de pink-ui.ts; não guarda nada novo.
import { t } from "./pink-i18n.ts";
import { changesFromBranch, runGit, undoStore } from "./pink-ui.ts";

const REFRESH_MS = 1000;
const MAX_DIFF_LINES = 3000; // shortcut: corta o diff nesse número de linhas com aviso, subir se o corte atrapalhar
const MAX_FILE_BYTES = 2_000_000; // shortcut: arquivo maior que isso não entra no diff, o git relê tudo a cada segundo

const node = (name: string) => (process as any).getBuiltinModule?.(name);
const STALE_MS = 4000; // sem render por este tempo = o host descartou o painel
let open: { refresh: () => void; stale: () => boolean; drop: () => void } | undefined; // o painel aberto: o tool_result de edit/write chama refresh sem esperar o tique

type Row = { kind: "hunk" | "add" | "del" | "ctx"; text: string };
const COLOR = { hunk: "muted", add: "success", del: "error", ctx: "dim" } as const;

// só as linhas a partir do primeiro @@ (o cabeçalho do git some); controles viram "·" para não quebrar a tela
function diffRows(output: string): { rows: Row[]; cut: boolean } {
	const lines = output.replace(/\r/g, "").split("\n");
	if (lines.at(-1) === "") lines.pop();
	const start = lines.findIndex((line) => line.startsWith("@@"));
	const body = start < 0 ? [] : lines.slice(start);
	const clean = (line: string) => line.replace(/\t/g, "   ").replace(/[\u0000-\u001f\u007f]/g, "·");
	const kind = (line: string): Row["kind"] => (line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx");
	return { rows: body.slice(0, MAX_DIFF_LINES).map((line) => ({ kind: kind(line), text: clean(line) })), cut: body.length > MAX_DIFF_LINES };
}

// diff de um arquivo contra o Git (índice/HEAD); arquivo fora do Git entra como tudo novo
async function diffOf(top: string, rel: string, abs: string, fs: any): Promise<{ raw: string; note: string }> {
	const failed = (code: unknown) => ({ raw: "", note: t(`Git falhou (código ${code}): sem diff para este arquivo.`, `Git falló (código ${code}): sin diff para este archivo.`, `Git failed (code ${code}): no diff for this file.`) });
	const ls = await runGit(["ls-files", "--error-unmatch", "--", rel], { cwd: top });
	// ls-files --error-unmatch sai com 1 quando o arquivo não está no índice; outro código é falha, não "não rastreado"
	if (ls.code !== 0 && ls.code !== 1) return failed(ls.code);
	const tracked = ls.code === 0;
	if (!fs.existsSync(abs) && !tracked) return { raw: "", note: t("Arquivo não existe mais e não está no Git.", "El archivo ya no existe y no está en Git.", "File no longer exists and is not in Git.") };
	if (fs.existsSync(abs) && fs.statSync(abs).size > MAX_FILE_BYTES) return { raw: "", note: t("Arquivo grande demais para o diff (mais de 2 MB).", "Archivo demasiado grande para el diff (más de 2 MB).", "File too large for the diff (over 2 MB).") };
	// --no-index sai com 1 quando há diferença: o stdout vale do mesmo jeito
	const out = tracked ? await runGit(["diff", "--no-color", "--", rel], { cwd: top }) : await runGit(["diff", "--no-index", "--no-color", "--", "/dev/null", abs], { cwd: top });
	if (tracked ? out.code !== 0 : out.code !== 0 && out.code !== 1) return failed(out.code);
	if (!out.stdout.trim()) return { raw: "", note: t("Sem diferença em relação ao Git: o arquivo está igual ao repositório.", "Sin diferencia con Git: el archivo es igual al repositorio.", "No difference from Git: the file matches the repository.") };
	return { raw: out.stdout, note: "" };
}

async function openPanel(ctx: any) {
	const where = await undoStore(ctx.cwd).catch(() => undefined);
	if (!where) return ctx.ui.notify?.(t("Sem repositório Git nesta pasta: o /diff compara com o Git (e o /undo também precisa dele).", "Sin repositorio Git en esta carpeta: /diff compara con Git (y /undo también lo necesita).", "No Git repository in this folder: /diff compares with Git (and /undo needs it too)."), "warning");
	const top: string = where.top;
	const path = node("node:path");
	const fs = node("node:fs");
	const state = { files: [] as { path: string; status: string }[], index: 0, picked: undefined as string | undefined, follow: true, offset: 0, shown: "", raw: "", note: "", cacheRaw: "\u0000", cache: diffRows("") };
	let screen: any;
	let busy = false;
	let again = false; // owner 2026-12-08: refresh pedido durante um load em curso roda de novo no finally, não se perde
	let timer: any;
	const viewHeight = () => Math.max(3, Math.floor((process.stdout.rows || 30) * 0.6) - 4);

	const load = async () => {
		if (busy) {
			again = true;
			return;
		}
		busy = true;
		try {
			const entries = ctx.sessionManager?.getBranch?.() ?? ctx.sessionManager?.getEntries?.() ?? [];
			state.files = changesFromBranch([...entries].reverse()); // o mais recente primeiro
			const found = state.follow || !state.picked ? -1 : state.files.findIndex((file) => file.path === state.picked);
			state.index = found >= 0 ? found : 0;
			const file = state.files[state.index];
			state.picked = file?.path;
			state.raw = "";
			state.note = "";
			if (!file) state.note = t("Nenhum arquivo alterado pelo agente nesta sessão ainda.", "Ningún archivo cambiado por el agente en esta sesión todavía.", "No file changed by the agent in this session yet.");
			else {
				const rel = path.relative(top, path.resolve(ctx.cwd, file.path)).replace(/\\/g, "/");
				if (rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) state.note = t("Arquivo fora do repositório Git: sem diff.", "Archivo fuera del repositorio Git: sin diff.", "File outside the Git repository: no diff.");
				else {
					const got = await diffOf(top, rel, path.join(top, rel), fs);
					// owner 2026-12-08: a aba trocou o arquivo durante a leitura: descarta (o refazer pendente lê o novo)
					if (state.picked !== file.path) return;
					Object.assign(state, got);
				}
			}
			if (state.shown !== (state.picked ?? "")) {
				state.offset = 0;
				state.shown = state.picked ?? "";
			}
		} catch (error) {
			state.raw = "";
			state.note = t(`Não deu para montar o diff: ${String((error as any)?.message ?? error)}`, `No se pudo armar el diff: ${String((error as any)?.message ?? error)}`, `Could not build the diff: ${String((error as any)?.message ?? error)}`);
		} finally {
			busy = false;
			screen?.requestRender?.();
			if (again) {
				again = false;
				void load();
			}
		}
	};

	// o host pode tirar o overlay sem chamar done (hideOverlay não avisa o componente): sem render por STALE_MS o painel é dado como
	// descartado, o tique para e o /diff volta a abrir (owner 2026-12-08, achado da Tifa)
	let lastRender = Date.now();
	const drop = () => {
		clearInterval(timer);
		open = undefined;
	};
	open = { refresh: () => void load(), stale: () => Date.now() - lastRender > STALE_MS, drop };
	void ctx.ui.custom((screenRef: any, theme: any, _keys: any, done: (value: any) => void) => {
		screen = screenRef;
		const close = (value: any) => {
			clearInterval(timer);
			open = undefined;
			done(value);
		};
		return {
			render(width: number) {
				lastRender = Date.now();
				const inner = Math.max(20, width - 4);
				const fit = (text: string) => (text.length > inner ? `${text.slice(0, inner - 1)}…` : text);
				const height = viewHeight();
				if (state.cacheRaw !== state.raw) {
					state.cache = diffRows(state.raw);
					state.cacheRaw = state.raw;
				}
				const { rows, cut } = state.cache;
				state.offset = Math.max(0, Math.min(state.offset, rows.length - height));
				const file = state.files[state.index];
				const info = file ? `${file.path} (${state.index + 1}/${state.files.length}) · ${file.status}${state.follow ? ` · ${t("segue o mais recente", "sigue el más reciente", "follows the latest")}` : ""}` : "";
				const lines = [theme.fg("accent", fit(t("Diff ao vivo · esc fecha", "Diff en vivo · esc cierra", "Live diff · esc closes"))), theme.fg("muted", fit(info)), theme.fg("borderMuted", "─".repeat(inner))];
				if (state.note) lines.push(theme.fg("warning", fit(state.note)));
				else lines.push(...rows.slice(state.offset, state.offset + height).map((row) => theme.fg(COLOR[row.kind], fit(row.text))));
				if (cut) lines.push(theme.fg("warning", fit(t(`Diff cortado em ${MAX_DIFF_LINES} linhas.`, `Diff cortado en ${MAX_DIFF_LINES} líneas.`, `Diff cut at ${MAX_DIFF_LINES} lines.`))));
				lines.push(theme.fg("dim", fit(t("↑↓ PgUp PgDn rolam · tab troca de arquivo · esc fecha", "↑↓ RePág AvPág desplazan · tab cambia de archivo · esc cierra", "↑↓ PgUp PgDn scroll · tab switches file · esc closes"))));
				return lines;
			},
			invalidate() {},
			handleInput(data: string) {
				const page = viewHeight() - 1;
				if (data === "\x1b") return close(undefined);
				if (data === "\x1b[A") state.offset = Math.max(0, state.offset - 1);
				else if (data === "\x1b[B") state.offset += 1;
				else if (data === "\x1b[5~") state.offset = Math.max(0, state.offset - page);
				else if (data === "\x1b[6~") state.offset += page;
				else if (data === "\t" && state.files.length) {
					state.follow = false;
					state.index = (state.index + 1) % state.files.length;
					state.picked = state.files[state.index].path;
					void load();
					return;
				} else return;
				screen?.requestRender?.();
			},
		};
	}, { overlay: true, overlayOptions: { anchor: "center", width: "90%", maxHeight: "90%" } });
	timer = setInterval(() => (open?.stale() ? drop() : void load()), REFRESH_MS);
	timer.unref?.();
	void load();
}

export default function (pink: any) {
	const description = t("Diff ao vivo dos arquivos que o agente alterou nesta sessão (esc fecha)", "Diff en vivo de los archivos que el agente cambió en esta sesión (esc cierra)", "Live diff of the files the agent changed in this session (esc closes)");
	pink.registerCommand("diff", {
		description,
		handler: async (_args: string, ctx: any) => {
			if (typeof ctx.ui?.custom !== "function" || (ctx.mode && ctx.mode !== "tui")) return ctx.ui.notify(t("O /diff abre na tela do Pink (modo TUI).", "/diff se abre en la pantalla de Pink (modo TUI).", "/diff opens in the Pink screen (TUI mode)."), "info");
			if (open?.stale()) open.drop();
			if (open) return;
			try {
				await openPanel(ctx);
			} catch (error) {
				ctx.ui.notify?.(t(`Não deu para abrir o diff: ${String((error as any)?.message ?? error)}`, `No se pudo abrir el diff: ${String((error as any)?.message ?? error)}`, `Could not open the diff: ${String((error as any)?.message ?? error)}`), "error");
			}
		},
	});
	pink.on("tool_result", (event: any) => {
		if (event?.toolName === "edit" || event?.toolName === "write") open?.refresh();
	});
}
