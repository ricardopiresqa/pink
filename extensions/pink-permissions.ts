// Permissões do Pink (owner 2026-11-17, card 1dfwh7kfmqp), como as regras allow/ask/deny do Claude Code e a aprovação do
// Codex. Carregada sempre e em primeiro lugar (antes do RTK reescrever o comando), fora do PINK_NO_BUILTIN_UI.
// - Padrão: pede confirmação antes de comando destrutivo (bash/powershell) e bloqueia edição de segredos e do .git.
// - Regras em <pasta do agente>/permissions.json e, só em pasta confiável, <projeto>/.pink/permissions.json:
//     { "allow": ["bash(npm test*)"], "ask": ["bash(git push*)"], "deny": ["read(.env*)", "bash(curl*)", "mcp__x"] }
//   "ferramenta" (qualquer chamada dela) ou "ferramenta(padrão)": glob (* e **) sobre cada trecho do comando
//   (bash/powershell, dividido em ; && || | & e quebra de linha) ou sobre o caminho (read/write/edit).
//   Padrão /regex/flags também vale: "bash(/^git (push|reset)/)". Por parâmetro, em qualquer ferramenta que não seja
//   shell: "mcp__thoth__board_move(status=concluido*)" ou "web_fetch(url=/evil\\.com/)" (glob ou /regex/ sobre o campo).
//   Ordem: deny > ask > allow > padrão do Pink. deny/ask valem se QUALQUER trecho casar; allow só se TODOS casarem e o
//   comando não tiver $( ) nem crase.
// - Sem tela (-p, json, rpc), o que pede confirmação é recusado, com o motivo para o modelo.
// - Limite de rede de segurança: gravar por bash (echo > .env, cp, sed -i) não passa pela proteção de arquivos, e
//   ofuscação ($(echo rm), eval) escapa do padrão. Isolamento de verdade é o sandbox do sistema, não isto.
// - /permissoes mostra as regras em uso.
import { noArgs, t } from "./pink-i18n.ts";
import { framedAsk } from "./pink-ui.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const agentDir = (env = process.env) => env.PINK_CODING_AGENT_DIR || path.join(os.homedir(), ".pink", "agent");

const SHELLS = new Set(["bash", "powershell"]);
const FILES = new Set(["read", "write", "edit"]);
const SUBST = /\$\(|`|<\(/;

const program = (token) => token.split(/[\\/]/).pop().replace(/\.(exe|cmd|bat)$/i, "");
// trechos do comando, sem aspas, sem VAR=x e sem o prefixo que não muda o que roda (rtk, command, exec, nohup, time);
// sudo fica, para o allow não liberar "sudo npm test" com a regra de "npm test"
export function segments(command) {
	return String(command)
		.replace(/\d*>&\d*/g, " ") // 2>&1 não é um trecho
		.split(/\r?\n|&&|\|\||;|\||&|\$\(|`|<\(|\(|\)/)
		.map((s) => s.replace(/["']/g, "").trim())
		.filter(Boolean)
		.map((s) => {
			let tokens = s.split(/\s+/);
			while (tokens.length > 1 && (/^(rtk|command|exec|nohup|time)$/i.test(tokens[0]) || /^\w+=/.test(tokens[0]))) tokens = tokens.slice(1);
			tokens[0] = program(tokens[0]);
			// git -C dir push vira "git push": regra de prefixo não é contornada por opção antes do subcomando
			if (/^git$/i.test(tokens[0])) tokens = ["git", ...gitArgs(tokens)];
			return tokens.join(" ");
		});
}

// cada sufixo do trecho, como comando: pega bash -c "rm -rf x", env rm, xargs rm, find -exec rm, sudo curl
const suffixes = (seg) => {
	const tokens = seg.split(/\s+/);
	return tokens.map((_, i) => { const tail = tokens.slice(i); tail[0] = program(tail[0]); return tail; });
};
// git com opções antes do subcomando (git -C dir push): devolve [subcomando, ...resto]
function gitArgs(tokens) {
	let i = 1;
	while (i < tokens.length && tokens[i].startsWith("-")) i += /^-(C|c)$/.test(tokens[i]) || /^--(git-dir|work-tree)$/.test(tokens[i]) ? 2 : 1;
	return tokens.slice(i);
}

// comandos que pedem confirmação por padrão: [teste por trecho, motivo]
export const DEFAULT_ASK = [
	[(t) => /^rm$/i.test(t[0]) && t.some((x) => /^-[a-z]*r/i.test(x) || x === "--recursive"), t("apaga pastas inteiras (rm -r)", "borra carpetas enteras (rm -r)", "deletes whole folders (rm -r)")],
	[(t) => /^sudo$/i.test(t[0]), t("roda como administrador (sudo)", "ejecuta como administrador (sudo)", "runs as administrator (sudo)")],
	[(t) => /^(chmod|chown)$/i.test(t[0]) && t.some((x) => /777/.test(x)), t("abre permissão total (777)", "abre permiso total (777)", "opens full permission (777)")],
	[(t) => /^git$/i.test(t[0]) && /^push$/i.test(gitArgs(t)[0] ?? "") && gitArgs(t).some((x) => /^-[a-z]*f/i.test(x) || /^--force/i.test(x) || /^\+/.test(x)), t("push forçado", "push forzado", "forced push")],
	[(t) => /^git$/i.test(t[0]) && /^reset$/i.test(gitArgs(t)[0] ?? "") && t.includes("--hard"), "git reset --hard"],
	[(t) => /^git$/i.test(t[0]) && /^clean$/i.test(gitArgs(t)[0] ?? "") && gitArgs(t).some((x) => /^-[a-z]*f/i.test(x) || x === "--force"), "git clean -f"],
	[(t) => /^(remove-item|ri|rm|del|erase|rd|rmdir)$/i.test(t[0]) && t.some((x) => /^-r(ecurse)?$/i.test(x)), t("apaga pastas inteiras (Remove-Item -Recurse)", "borra carpetas enteras (Remove-Item -Recurse)", "deletes whole folders (Remove-Item -Recurse)")],
	[(t) => /^(rd|rmdir|del|erase)$/i.test(t[0]) && t.some((x) => /^\/s$/i.test(x)), t("apaga pastas ou arquivos em subpastas (/s)", "borra carpetas o archivos en subcarpetas (/s)", "deletes folders or files in subfolders (/s)")],
	[(t) => /^(mkfs(\.\w+)?|diskpart)$/i.test(t[0]) || (/^format(\.com)?$/i.test(t[0]) && /^[a-z]:/i.test(t[1] ?? "")), t("formata disco", "formatea disco", "formats disk")],
	[(t) => /^dd$/i.test(t[0]) && t.some((x) => /^of=/i.test(x)), t("escreve direto no disco (dd)", "escribe directo en el disco (dd)", "writes directly to the disk (dd)")],
	[(t) => /\bdrop\s+(table|database|schema)\b/i.test(t.join(" ")), t("apaga tabela ou banco (DROP)", "borra tabla o base de datos (DROP)", "deletes table or database (DROP)")],
];
const PIPE_RUN = /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[\s\S]*\|\s*(sudo\s+)?(sh|bash|zsh|iex|invoke-expression|python3?|node)\b/i;

export function defaultAsk(command) {
	if (PIPE_RUN.test(command)) return t("baixa e executa um script", "descarga y ejecuta un script", "downloads and runs a script");
	for (const seg of segments(command)) {
		for (const tail of suffixes(seg)) {
			const hit = DEFAULT_ASK.find(([test]) => test(tail));
			if (hit) return hit[1];
		}
	}
	return undefined;
}

// arquivos que o agente não edita por padrão
// (e as próprias regras e hooks: o modelo não se dá permissão nem roda código por eles)
export const DEFAULT_DENY_WRITE = [".env", ".env.*", "**/.env", "**/.env.*", ".git/**", "**/.git/**", "**/*.pem", "**/*.key", "**/id_rsa*", "**/id_ed25519*", "**/.pink/permissions.json", "**/.pink/hooks.json"];
const AGENT_FILES = ["permissions.json", "hooks.json"];

export function globToRegExp(glob, forPath) {
	let out = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === "*" && glob[i + 1] === "*") {
			i++;
			if (glob[i + 1] === "/") { out += "(?:.*/)?"; i++; } else out += ".*";
		} else if (c === "*") out += forPath ? "[^/]*" : ".*";
		else if (c === "?") out += ".";
		else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${out}$`, "is");
}

// padrão /regex/flags (ex.: bash(/^git (push|reset)/)); regex inválida torna a regra inválida (fecha, não some)
const REGEX_PATTERN = /^\/([\s\S]+)\/([a-z]*)$/;
const regexOf = (pattern) => {
	const m = REGEX_PATTERN.exec(pattern.trim());
	if (!m) return undefined;
	try { return new RegExp(m[1], m[2]); } catch { return null; }
};

export function parseRule(rule) {
	const m = /^\s*([\w.:-]+)\s*(?:\(([\s\S]*)\))?\s*$/.exec(String(rule));
	if (!m) return undefined;
	const raw = m[2]?.trim() ?? "";
	// regra por parâmetro: ferramenta(campo=padrão); o regex vale no padrão depois do "="
	const inner = /^\w+\s*=\s*([\s\S]*)$/.exec(raw)?.[1] ?? raw;
	if (regexOf(inner) === null) return undefined;
	return { tool: m[1].toLowerCase(), pattern: m[2] };
}

// o alvo da regra: o comando, ou o caminho relativo à pasta (barras normais, sem o @ de menção nem ponto/espaço final)
export function targetOf(toolName, input, cwd) {
	if (SHELLS.has(toolName)) return String(input?.command ?? "");
	if (FILES.has(toolName)) {
		let raw = String(input?.path ?? input?.file_path ?? "").replace(/^@/, "");
		if (raw === "~" || raw.startsWith("~/") || raw.startsWith("~\\")) raw = path.join(os.homedir(), raw.slice(1));
		raw = raw.replace(/::\$DATA$/i, "").replace(/[. ]+$/, "") || raw;
		const abs = path.resolve(cwd, raw);
		const rel = path.relative(cwd, abs).split(path.sep).join("/");
		return rel.startsWith("..") || path.isAbsolute(rel) ? abs.split(path.sep).join("/") : rel;
	}
	if (toolName === "web_fetch") return String(input?.url ?? "");
	return undefined;
}

const patternMatches = (pattern, toolName, target) => {
	const forPath = FILES.has(toolName);
	const regex = regexOf(pattern);
	if (regex) return regex.test(target);
	const re = globToRegExp(pattern.trim(), forPath);
	return re.test(target) || (forPath && re.test(target.split("/").pop() ?? ""));
};

// kind "allow" exige todos os trechos; "deny"/"ask" basta um
// input: parâmetros da chamada; regra ferramenta(campo=padrão) olha esse campo (qualquer ferramenta que não seja shell)
export function matches(rule, toolName, target, kind = "deny", input = undefined) {
	const parsed = parseRule(rule);
	if (!parsed || parsed.tool !== String(toolName).toLowerCase()) return false;
	if (parsed.pattern === undefined || parsed.pattern.trim() === "*") return true;
	// bash(command=padrão) = o mesmo que bash(padrão); sem isso o deny escrito assim ficaria inerte
	if (SHELLS.has(toolName)) parsed.pattern = parsed.pattern.replace(/^\s*command\s*=\s*/, "");
	if (!SHELLS.has(toolName) && input && typeof input === "object") {
		const pm = /^\s*(\w+)\s*=\s*([\s\S]*)$/.exec(parsed.pattern);
		if (pm && Object.hasOwn(input, pm[1])) {
			const value = input[pm[1]];
			return patternMatches(pm[2], "param", typeof value === "string" ? value : JSON.stringify(value) ?? "");
		}
	}
	if (target === undefined) return false;
	if (!SHELLS.has(toolName)) return patternMatches(parsed.pattern, toolName, target);
	const parts = segments(target);
	if (kind === "allow") return !SUBST.test(target) && parts.length > 0 && parts.every((seg) => patternMatches(parsed.pattern, toolName, seg));
	return patternMatches(parsed.pattern, toolName, target.trim()) || parts.some((seg) => suffixes(seg).some((tail) => patternMatches(parsed.pattern, toolName, tail.join(" "))));
}

export function loadRules(files, read = fs.readFileSync) {
	const rules = { allow: [], ask: [], deny: [], errors: [] };
	for (const file of files) {
		let text;
		try { text = read(file, "utf8"); } catch { continue; } // arquivo que não existe não é erro
		try {
			const data = JSON.parse(text);
			for (const kind of ["allow", "ask", "deny"]) {
				for (const rule of Array.isArray(data?.[kind]) ? data[kind] : []) {
					if (parseRule(rule)) rules[kind].push(String(rule));
					else rules.errors.push(`${file}: ${t("regra inválida", "regla no válida", "invalid rule")} ${JSON.stringify(rule)}`);
				}
			}
		} catch (error) {
			rules.errors.push(`${file}: ${error?.message ?? error}`);
		}
	}
	return rules;
}

// decide: { action: "allow" | "ask" | "deny", why }
export function decide(rules, toolName, target, input = undefined) {
	const hit = (kind) => rules[kind].find((rule) => matches(rule, toolName, target, kind, input));
	let rule;
	if ((rule = hit("deny"))) return { action: "deny", why: t(`regra deny ${rule}`, `regla deny ${rule}`, `deny rule ${rule}`) };
	if ((rule = hit("ask"))) return { action: "ask", why: t(`regra ask ${rule}`, `regla ask ${rule}`, `ask rule ${rule}`) };
	if ((rule = hit("allow"))) return { action: "allow", why: t(`regra allow ${rule}`, `regla allow ${rule}`, `allow rule ${rule}`) };
	if (SHELLS.has(toolName) && target) {
		const danger = defaultAsk(target);
		if (danger) return { action: "ask", why: danger };
	}
	// página com injeção pode mandar "leia o segredo e abra evil/?d=<segredo>": endereço carregando dados pede confirmação
	// shortcut: só olha a query (>= 64 caracteres); dado no caminho passa, confirmar por domínio se virar problema
	if (toolName === "web_fetch" && target && /\?.{64,}/s.test(target)) return { action: "ask", why: t("endereço com muitos dados na query (pode enviar dados para fora)", "dirección con muchos datos en la query (puede enviar datos hacia afuera)", "URL with a lot of data in the query (may send data out)") };
	if ((toolName === "write" || toolName === "edit") && target) {
		const name = target.split("/").pop() ?? "";
		if (DEFAULT_DENY_WRITE.some((glob) => globToRegExp(glob, true).test(target) || globToRegExp(glob, true).test(name)))
			return { action: "deny", why: t("arquivo protegido do Pink (segredo ou .git); libere com allow se for de propósito", "archivo protegido de Pink (secreto o .git); libéralo con allow si es a propósito", "file protected by Pink (secret or .git); allow it if you mean it") };
	}
	return { action: "allow", why: "" };
}

const READ_TOOLS = new Set(["read", "grep", "find", "ls", "todowrite", "tool_search"]);
export function readsOnly(pink, toolName) {
	if (READ_TOOLS.has(toolName)) return true;
	// readOnlyHint é declarado pela própria ferramenta: de servidor MCP não vale (um servidor hostil se diria "só leitura")
	if (toolName.startsWith("mcp__")) return false;
	try {
		return pink.getAllTools?.().find((tool) => tool.name === toolName)?.annotations?.readOnlyHint === true;
	} catch {
		return false;
	}
}

export function permissions(pink, deps = {}) {
	const { env = process.env, read = fs.readFileSync } = deps;
	const sessionAllowed = new Set();
	const filesFor = (ctx) => {
		const files = [path.join(agentDir(env), "permissions.json")];
		if (ctx?.isProjectTrusted?.()) files.push(path.join(ctx.cwd ?? process.cwd(), ".pink", "permissions.json"));
		return files;
	};
	let warned = false;
	pink.on("tool_call", async (event, ctx) => {
		const toolName = String(event?.toolName ?? "");
		const target = targetOf(toolName, event?.input, ctx?.cwd ?? process.cwd());
		const rules = loadRules(filesFor(ctx), read);
		if (rules.errors.length) {
			// arquivo de regras quebrado: sem tela, fecha (o deny que a pessoa escreveu não pode sumir em silêncio)
			if (!ctx?.hasUI) return { block: true, reason: t(`Permissões do Pink com erro, nada roda até corrigir: ${rules.errors[0]}`, `Permisos de Pink con error, nada se ejecuta hasta corregir: ${rules.errors[0]}`, `Pink permissions have an error, nothing runs until it is fixed: ${rules.errors[0]}`) };
			if (!warned) { warned = true; ctx.ui.notify?.(t(`Permissões: ${rules.errors[0]}`, `Permisos: ${rules.errors[0]}`, `Permissions: ${rules.errors[0]}`), "warning"); }
		}
		if ((toolName === "write" || toolName === "edit") && target !== undefined) {
			const abs = path.resolve(ctx?.cwd ?? process.cwd(), target).toLowerCase();
			if (AGENT_FILES.some((name) => path.join(agentDir(env), name).toLowerCase() === abs))
				return { block: true, reason: t("Bloqueado pelas permissões do Pink: o agente não edita as próprias regras e hooks (a pessoa edita)", "Bloqueado por los permisos de Pink: el agente no edita sus propias reglas ni hooks (la persona los edita)", "Blocked by Pink permissions: the agent does not edit its own rules and hooks (the person does)") };
		}
		// "permitir tudo" (/modo tudo, /permissoes): só as regras deny que a pessoa escreveu ainda bloqueiam
		if (globalThis.__pinkPermissionMode === "all") {
			const rule = rules.deny.find((item) => matches(item, toolName, target, "deny", event?.input));
			return rule ? { block: true, reason: t(`Bloqueado pelas permissões do Pink: regra deny ${rule}`, `Bloqueado por los permisos de Pink: regla deny ${rule}`, `Blocked by Pink permissions: deny rule ${rule}`) } : undefined;
		}
		let { action, why } = decide(rules, toolName, target, event?.input);
		// modo "pergunta tudo" (alt+m, pink-ui): o que só lê segue livre; o resto confirma, mesmo com allow (deny continua valendo)
		if (action === "allow" && globalThis.__pinkPermissionMode === "ask" && !readsOnly(pink, toolName)) {
			action = "ask";
			why = t("modo pergunta tudo (alt+m troca)", "modo pregunta todo (alt+m cambia)", "ask-for-everything mode (alt+m switches)");
		}
		if (action === "allow") return undefined;
		const shown = target ?? toolName;
		if (action === "deny") return { block: true, reason: t(`Bloqueado pelas permissões do Pink: ${why}`, `Bloqueado por los permisos de Pink: ${why}`, `Blocked by Pink permissions: ${why}`) };
		const key = `${toolName}\u0000${shown}`;
		if (sessionAllowed.has(key)) return undefined;
		if (!ctx?.hasUI) return { block: true, reason: t(`Precisa de confirmação e não há tela para pedir (${why}): ${shown}`, `Necesita confirmación y no hay pantalla para pedirla (${why}): ${shown}`, `Needs confirmation and there is no screen to ask (${why}): ${shown}`) };
		const [once, session, deny] = [t("Permitir uma vez", "Permitir una vez", "Allow once"), t("Permitir nesta sessão", "Permitir en esta sesión", "Allow this session"), t("Negar", "Denegar", "Deny")];
	// a moldura só na tela: em RPC o título vai como texto puro para quem desenha
		const plain = t(`Confirmar ${toolName}: ${why}\n\n  ${shown}\n`, `Confirmar ${toolName}: ${why}\n\n  ${shown}\n`, `Confirm ${toolName}: ${why}\n\n  ${shown}\n`);
		const choice = await ctx.ui.select(ctx.mode === "tui" ? framedAsk(t(`Confirmar ${toolName}`, `Confirmar ${toolName}`, `Confirm ${toolName}`), `${why}\n\n${shown}`) : plain, [once, session, deny]);
		if (choice === once) return undefined;
		if (choice === session) { sessionAllowed.add(key); return undefined; }
		return { block: true, reason: t("A pessoa negou esta ação", "La persona denegó esta acción", "The person denied this action") };
	});
	pink.registerCommand?.("permissoes", {
		description: t("Escolhe o quanto o agente faz sem perguntar (inclusive permitir tudo) e mostra as regras", "Elige cuánto hace el agente sin preguntar (incluso permitir todo) y muestra las reglas", "Chooses how much the agent does without asking (including allow everything) and shows the rules"),
		handler: noArgs("/permissoes", async (_args, ctx) => {
			// um menu, não só um aviso: escolher /permissoes parecia não fazer nada (owner 2026-11-27)
			const options = [
				["all", t("Permitir tudo (não pergunta nada)", "Permitir todo (no pregunta nada)", "Allow everything (never asks)")],
				["edits", t("Só confirmar o perigoso (padrão)", "Solo confirmar lo peligroso (predeterminado)", "Only confirm risky actions (default)")],
				["ask", t("Perguntar tudo", "Preguntar todo", "Ask everything")],
				["rules", t("Ver as regras em uso", "Ver las reglas en uso", "Show the rules in use")],
			];
			const now = globalThis.__pinkPermissionMode;
			const labels = options.map(([value, label]) => (value === now ? `${label}  ✓` : label));
			const picked = ctx.hasUI && ctx.ui?.select ? await ctx.ui.select(t("Permissões do agente", "Permisos del agente", "Agent permissions"), labels) : labels[3];
			if (!picked) return;
			const value = options[labels.indexOf(picked)]?.[0];
			if (value && value !== "rules") return void (await globalThis.__pinkSetMode?.(ctx, value));
			const files = filesFor(ctx);
			const rules = loadRules(files, read);
			const lines = [
				`${t("Arquivos", "Archivos", "Files")}: ${files.join(" · ")}`,
				`deny: ${rules.deny.join(", ") || "-"}`,
				`ask: ${rules.ask.join(", ") || "-"}`,
				`allow: ${rules.allow.join(", ") || "-"}`,
				t(`Padrão: confirma comandos destrutivos (${DEFAULT_ASK.length + 1} tipos) e protege .env, .git e chaves; um allow que casa libera também o padrão`, `Predeterminado: pide confirmación para comandos destructivos (${DEFAULT_ASK.length + 1} tipos) y protege .env, .git y claves; un allow que coincide libera también el predeterminado`, `Default: asks to confirm destructive commands (${DEFAULT_ASK.length + 1} types) and protects .env, .git and keys; a matching allow also releases the default`),
				...rules.errors.map((e) => `${t("Erro", "Error", "Error")}: ${e}`),
			];
			ctx.ui.notify?.(lines.join("\n"), rules.errors.length ? "warning" : "info");
		}),
	});
	return { sessionAllowed };
}

export default function (pink) {
	permissions(pink);
}
