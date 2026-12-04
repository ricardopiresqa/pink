// Núcleo do idioma do Pink em JS puro (owner 2026-12-04, card 1dfwh7kj793). O motor desenha a tela de confiar na pasta
// ANTES de carregar as extensões: este arquivo é o 1º import do cli-runtime.js do pacote, então __pinkT e __pinkTr já
// existem quando ela aparece. pink-i18n.ts reexporta daqui. O estado fica no globalThis: há cópias deste arquivo em
// pastas diferentes do pacote (dist/ e extensions/), e todas precisam ver o mesmo idioma.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const state = (globalThis.__pinkI18nState ??= { dict: undefined });

export function pick(tag) {
	const base = String(tag ?? "").trim().toLowerCase().split(/[-_.]/)[0];
	return base === "pt" ? "pt" : base === "es" ? "es" : "en";
}

// Windows: o idioma de exibição preferido do usuário fica em HKCU\Control Panel\International\User Profile (Languages,
// o primeiro da lista). Sem ele (ou fora do Windows), LANG/LC_ALL e por fim o locale do processo.
export function detect(env = process.env, platform = process.platform, sync = spawnSync, intl = () => Intl.DateTimeFormat().resolvedOptions().locale) {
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

// a escolha da pessoa (/idioma ou PT · ES · EN): um arquivo com pt, es ou en na pasta do Pink
export const savedFile = (env = process.env) => path.join(env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent"), "idioma");
export function savedLang(env = process.env) {
	try {
		const value = fs.readFileSync(savedFile(env), "utf8").trim().toLowerCase();
		return value === "pt" || value === "es" || value === "en" ? value : undefined;
	} catch {
		return undefined;
	}
}
export function saveLang(value, env = process.env) {
	const file = savedFile(env);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(`${file}.${process.pid}.tmp`, value);
	fs.renameSync(`${file}.${process.pid}.tmp`, file); // quem relê nunca vê o arquivo vazio
	state.saved = value;
	state.checked = Date.now();
	if (state.forced === undefined) {
		env.PINK_LANG = value; // filhos (subagentes) já nascem no novo
		env.PINK_LANG_AUTO = value;
	}
}

// Ordem: PINK_LANG posto à mão (testes, quem preferir) > escolha gravada > o herdado do processo pai > idioma do Windows.
// A escolha gravada é relida a cada meio segundo: um clique em PT · ES · EN na lateral (ou /idioma em outra sessão) troca
// esta sessão também, sem reabrir. O detectado vai para PINK_LANG marcado como automático: os filhos não consultam o
// registro de novo, e a escolha gravada ainda vence o valor herdado.
const RECHECK_MS = 500;
export function lang() {
	if (state.override) return state.override;
	const env = process.env;
	if (!state.started) {
		state.started = true;
		// automático só se PINK_LANG_AUTO repete o valor: um PINK_LANG=en posto à mão num shell aberto dentro do Pink
		// (que herdou o AUTO) continua forçado (Argus 2026-12-04)
		state.forced = env.PINK_LANG && env.PINK_LANG_AUTO !== env.PINK_LANG ? pick(env.PINK_LANG) : undefined;
		state.base = state.forced ?? (env.PINK_LANG ? pick(env.PINK_LANG) : undefined);
	}
	if (state.forced) return state.forced;
	const now = Date.now();
	if (!state.checked || now - state.checked > RECHECK_MS) {
		state.checked = now;
		state.saved = savedLang(env);
	}
	if (!state.saved && !state.base) state.base = detect({ ...env, PINK_LANG: "" });
	const current = state.saved ?? state.base;
	if (env.PINK_LANG !== current) {
		env.PINK_LANG = current;
		env.PINK_LANG_AUTO = current;
	}
	return current;
}
// para testes e para quem precisa fixar o idioma no processo (undefined volta à ordem normal)
export const setLang = (value) => {
	state.override = value;
	if (value === undefined) Object.assign(state, { started: false, forced: undefined, base: undefined, saved: undefined, checked: 0 });
};

export function t(pt, es, en) {
	const which = lang();
	return which === "pt" ? pt : which === "es" ? es : en;
}

// textos do motor (dicionário aplicado pelo build: build_pink.py troca "X" por (globalThis.__pinkTr?.("X")??"X")).
// Lido a cada chamada: o que é montado na hora já sai no idioma novo depois de uma troca.
function dict() {
	if (state.dict === undefined) {
		try {
			state.dict = JSON.parse(fs.readFileSync(new URL("./pink-i18n-motor.json", import.meta.url), "utf8")).strings ?? {};
		} catch {
			state.dict = null; // esta cópia não tem o dicionário ao lado: a do dist/ tem
		}
	}
	return state.dict;
}
export function tr(en) {
	const which = lang();
	if (which === "en") return en;
	const entry = dict()?.[en];
	return (entry && entry[which]) || en;
}

// texto com valores: a chave tem {0}, {1}... no lugar de cada ${...} do original; values vêm na mesma ordem
export function tt(key, values = []) {
	const which = lang();
	const text = (which !== "en" && dict()?.[key]?.[which]) || key;
	// plural do inglês ("message{1}" com "s"): em português a palavra terminada em m vira ns (mensagem -> mensagens)
	return text.replace(/(m?)\{(\d+)\}/g, (hole, m, n) => {
		if (Number(n) >= values.length) return hole;
		const value = String(values[Number(n)]);
		return m && value === "s" && which === "pt" ? "ns" : m + value;
	});
}

globalThis.__pinkT = t;
globalThis.__pinkLang = lang;
if (dict()) {
	globalThis.__pinkTr = tr;
	globalThis.__pinkTt = tt;
}
