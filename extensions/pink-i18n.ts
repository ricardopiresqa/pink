// Idioma da interface do Pink (owner 2026-11-20, card 1dfwh7kg5cg): segue o idioma do Windows. Português → pt,
// espanhol → es, qualquer outro → en. PINK_LANG força (testes, ou quem preferir). Cada texto da interface vem como
// t("português", "español", "english") no próprio lugar onde é usado: sem arquivo de chaves para manter em sincronia.
import { spawnSync } from "node:child_process";

export type Lang = "pt" | "es" | "en";

export function pick(tag: string | undefined): Lang {
	const base = String(tag ?? "").trim().toLowerCase().split(/[-_.]/)[0];
	return base === "pt" ? "pt" : base === "es" ? "es" : "en";
}

// Windows: o idioma de exibição preferido do usuário fica em HKCU\Control Panel\International\User Profile (Languages,
// o primeiro da lista). Sem ele (ou fora do Windows), LANG/LC_ALL e por fim o locale do processo.
export function detect(env = process.env, platform = process.platform, sync = spawnSync, intl = () => Intl.DateTimeFormat().resolvedOptions().locale): Lang {
	if (env.PINK_LANG) return pick(env.PINK_LANG);
	if (platform === "win32") {
		try {
			const exe = `${env.SystemRoot || "C:\\Windows"}\\System32\\reg.exe`;
			const out = String(sync(exe, ["query", "HKCU\\Control Panel\\International\\User Profile", "/v", "Languages"], { windowsHide: true, timeout: 3000, encoding: "utf8" }).stdout ?? "");
			const first = out.match(/REG_MULTI_SZ\s+([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)/)?.[1];
			if (first) return pick(first);
		} catch {
			/* sem registro: segue */
		}
	}
	const posix = env.LC_ALL || env.LC_MESSAGES || env.LANG;
	if (posix && !/^(C|POSIX)(\.|$)/.test(posix)) return pick(posix);
	try {
		return pick(intl());
	} catch {
		return "en";
	}
}

// uma vez por processo (sem troca ao vivo: constantes de módulo já usaram o idioma); o build e os testes trocam com setLang.
// O detectado vai para PINK_LANG: subagentes e o mux herdam o mesmo idioma sem consultar o registro de novo.
// O registro guarda a lista de idiomas preferidos (o primeiro quase sempre é o de exibição do Windows).
let current: Lang | undefined;
export const lang = (): Lang => {
	if (!current) {
		current = detect();
		process.env.PINK_LANG ||= current;
	}
	return current;
};
export const setLang = (value: Lang | undefined) => {
	current = value;
};

export function t(pt: string, es: string, en: string): string {
	const which = lang();
	return which === "pt" ? pt : which === "es" ? es : en;
}

// Opções de um comando (owner 2026-11-25): as mesmas no autocomplete (/cmd + Tab ou espaço) e no menu do Enter sem nada.
// Aqui porque toda extensão já importa este módulo; a primeira opção é o padrão quando não há tela (rpc, print).
export type Choice = { value: string; label?: string; description?: string };
export const completeFrom = (choices: () => Choice[]) => (prefix: string) => {
	const typed = String(prefix ?? "").trimStart().toLowerCase();
	const hits = choices().filter((choice) => choice.value.toLowerCase().startsWith(typed));
	// palavra já completa (só ela casa): sem lista aberta, o Enter roda o comando em vez de só aceitar a sugestão (Tifa, 2026-11-27)
	if (hits.length === 1 && hits[0].value.toLowerCase() === typed) return null;
	return hits.length ? hits.map((choice) => ({ label: choice.value, ...choice })) : null;
};
export async function choose(ctx: any, title: string, choices: Choice[]): Promise<string | undefined> {
	if (!choices.length) return undefined;
	if (!ctx?.hasUI || typeof ctx.ui?.select !== "function") return choices[0].value;
	const labels = choices.map((choice) => (choice.description ? `${choice.label ?? choice.value} · ${choice.description}` : (choice.label ?? choice.value)));
	const picked = await ctx.ui.select(title, labels);
	const at = picked === undefined ? -1 : labels.indexOf(picked);
	return at < 0 ? undefined : choices[at].value;
}

// argumento que o comando não conhece: dizer o que vale, nunca fazer outra coisa calado (owner 2026-11-27)
export function unknown(ctx: any, command: string, typed: string, choices: Choice[]) {
	const list = choices.map((choice) => (choice.description ? `${choice.value} (${choice.description})` : choice.value)).join(", ");
	ctx?.ui?.notify?.(t(`${command}: "${typed}" não é uma opção. Opções: ${list}.`, `${command}: "${typed}" no es una opción. Opciones: ${list}.`, `${command}: "${typed}" is not an option. Options: ${list}.`), "warning");
}
export const noArgs = (command: string, handler: (args: any, ctx: any) => any) => async (args: any, ctx: any) => {
	const typed = String(args ?? "").trim();
	if (typed) return void ctx?.ui?.notify?.(t(`${command} não tem opções ("${typed}" não vale). Use só ${command}.`, `${command} no tiene opciones ("${typed}" no vale). Usa solo ${command}.`, `${command} takes no options ("${typed}" is not valid). Use just ${command}.`), "warning");
	return handler(args, ctx);
};

// comandos do motor que não aceitam argumento: com um texto depois, o motor manda a linha ao modelo como mensagem
// shortcut: lista fixa; um comando novo do motor sem argumento entra aqui
const BARE_BUILTINS = /^\/(resume|settings|logout|tree|fork|session|scoped-models|trust)[ \t]+\S[^\n]*$/;
export function builtinWithArgs(event: any, ctx: any) {
	const name = event?.source === "extension" ? undefined : BARE_BUILTINS.exec(String(event?.text ?? "").trim())?.[1];
	if (!name) return { action: "continue" };
	ctx?.ui?.notify?.(t(`/${name} não tem opções: nada foi enviado ao modelo. Use só /${name}.`, `/${name} no tiene opciones: no se envió nada al modelo. Usa solo /${name}.`, `/${name} takes no options: nothing was sent to the model. Use just /${name}.`), "warning");
	return { action: "handled" };
}

// para os patches do motor (rebrand.json), que não importam módulos: globalThis.__pinkT(pt, es, en)
(globalThis as any).__pinkT = t;
(globalThis as any).__pinkLang = lang;
