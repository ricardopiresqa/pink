// Idioma da interface do Pink (owner 2026-11-20, card 1dfwh7kg5cg): segue o idioma do Windows. Português → pt,
// espanhol → es, qualquer outro → en. PINK_LANG força (testes, ou quem preferir). Cada texto da interface vem como
// t("português", "español", "english") no próprio lugar onde é usado: sem arquivo de chaves para manter em sincronia.
// A detecção, a escolha gravada (/idioma) e o t() moram em pink-i18n-core.mjs (JS puro, carregado antes da tela de
// confiar na pasta; card 1dfwh7kj793). Aqui só os tipos e os helpers das extensões.
import { detect, lang, pick, savedLang, saveLang, setLang as setCore, t } from "./pink-i18n-core.mjs";

export type Lang = "pt" | "es" | "en";
export { detect, lang, pick, savedLang, saveLang, t };
export const setLang = (value: Lang | undefined) => setCore(value);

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

// os patches do motor (rebrand.json) usam globalThis.__pinkT/__pinkTr, postos por pink-i18n-core.mjs
