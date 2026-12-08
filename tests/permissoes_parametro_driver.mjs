// Permissões do Pink (extensions/pink-permissions.ts) com regex, regra por parâmetro e modo "all".
// Regras em <pasta>/agent/permissions.json (reescritas em cada cenário); pink falso e ctx falso com select/confirm.
// Uso: node permissoes_parametro_driver.mjs <pink root> <pasta base>. Saída: uma linha JSON com o observado.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const base = process.argv[3];
const agent = path.join(base, "agent");
fs.mkdirSync(agent, { recursive: true });
process.env.PINK_CODING_AGENT_DIR = agent;
const perm = await import(pathToFileURL(path.join(root, "extensions", "pink-permissions.ts")).href);
const out = {};
// o modo vem do getter que o pink-ui instala (configurável); aqui o driver troca só o valor lido
let mode;
Object.defineProperty(globalThis, "__pinkPermissionMode", { get: () => mode, configurable: true });
const setMode = (value) => { mode = value; };

const handlers = {};
const pink = { on: (name, fn) => (handlers[name] ??= []).push(fn), registerCommand: () => {}, getAllTools: () => [] };
perm.default(pink);
const toolCall = handlers.tool_call[0];

const setRules = (rules) => fs.writeFileSync(path.join(agent, "permissions.json"), JSON.stringify(rules));
// ctx falso: com tela, a escolha é o índice pedido (0 permitir uma vez, 1 nesta sessão, 2 negar)
const ctxFor = ({ ui = false, idx = 0 } = {}) => {
	const asked = [];
	return {
		asked,
		ctx: {
			cwd: base,
			hasUI: ui,
			mode: "tui",
			isProjectTrusted: () => false,
			ui: {
				notify: () => {},
				select: async (title, options) => {
					asked.push(title);
					return options[idx];
				},
			},
		},
	};
};
const run = async (toolName, input, opts) => {
	const { ctx, asked } = ctxFor(opts);
	const res = (await toolCall({ toolName, input }, ctx)) ?? null;
	return { res, asked: asked.length };
};
const blockReason = (r) => r?.res?.block === true ? r.res.reason : null;

// 1. deny por regex em bash: git push e git reset, inclusive num trecho de encadeamento
setRules({ deny: ["bash(/^git (push|reset)/)"] });
out.p1_push = blockReason(await run("bash", { command: "git push origin main" }));
out.p1_status = blockReason(await run("bash", { command: "git status" }));
out.p1_chained = blockReason(await run("bash", { command: "npm test && git reset --hard" }));

// 2. ask por regex: sem tela recusa; com tela, a escolha vale
setRules({ ask: ["bash(/^curl /)"] });
out.p2_no_ui = blockReason(await run("bash", { command: "curl http://x.test" }));
out.p2_ui_once = (await run("bash", { command: "curl http://x.test" }, { ui: true, idx: 0 })).res;
out.p2_ui_deny = blockReason(await run("bash", { command: "curl http://x.test" }, { ui: true, idx: 2 }));
out.p2_asked = (await run("bash", { command: "curl http://x.test" }, { ui: true, idx: 0 })).asked;

// 3. allow por regex com vários trechos: só libera se TODOS os trechos casarem e não houver $( ) nem crase
setRules({ allow: ["bash(/^git (status|log|diff)/)"] });
out.p3_all_segments_ok = (await run("bash", { command: "git status && git log --oneline" })).res;
out.p3_one_segment_outside = blockReason(await run("bash", { command: "git status && git push --force" }));
out.p3_subst = blockReason(await run("bash", { command: "git status $(rm -rf x)" }));
out.p3_default_still_asks_when_no_allow = blockReason(await run("bash", { command: "git push --force" }));
// allow largo (/^git/) libera também o padrão, como documentado: confirma o comportamento
setRules({ allow: ["bash(/^git/)"] });
out.p3_broad_allow_releases_default = (await run("bash", { command: "git push --force" })).res;

// 4. regra por parâmetro em ferramenta que não é shell: glob sobre o campo
setRules({ deny: ["mcp__thoth__board_move(status=concluido*)"] });
out.p4_match = blockReason(await run("mcp__thoth__board_move", { id: "1", status: "concluido-ok" }));
out.p4_other_value = (await run("mcp__thoth__board_move", { id: "1", status: "em andamento" })).res;
out.p4_field_absent = (await run("mcp__thoth__board_move", { id: "1" })).res;
out.p4_exact = blockReason(await run("mcp__thoth__board_move", { status: "concluido" }));

// 5. ask por parâmetro com regex (web_fetch) e campo ausente
setRules({ ask: ["web_fetch(url=/evil\\.com/)"] });
out.p5_no_ui_evil = blockReason(await run("web_fetch", { url: "https://evil.com/x" }));
out.p5_ok = (await run("web_fetch", { url: "https://ok.example/" })).res;
out.p5_no_field = (await run("web_fetch", { prompt: "https://evil.com/" })).res;

// 6. allow por parâmetro (direto em matches): casa só com o campo e o valor
const allowRule = "mcp__thoth__board_move(status=concluido*)";
out.p6_allow_match = perm.matches(allowRule, "mcp__thoth__board_move", undefined, "allow", { status: "concluido-1" });
out.p6_allow_other = perm.matches(allowRule, "mcp__thoth__board_move", undefined, "allow", { status: "aberto" });
out.p6_allow_absent = perm.matches(allowRule, "mcp__thoth__board_move", undefined, "allow", { id: "1" });

// 7. objeto vira JSON na comparação
setRules({ deny: ["mcp__x(opts=/foo/)"] });
out.p7_object_match = blockReason(await run("mcp__x", { opts: { a: "foo" } }));
out.p7_object_other = (await run("mcp__x", { opts: { a: "bar" } })).res;

// 8. modo "all": só as regras deny escritas pela pessoa bloqueiam (inclusive por parâmetro e regex)
setRules({ deny: ["mcp__thoth__board_move(status=concluido*)", "bash(/^git push/)"] });
setMode("all");
out.p8_param_deny = blockReason(await run("mcp__thoth__board_move", { status: "concluido" }));
out.p8_param_other = (await run("mcp__thoth__board_move", { status: "em andamento" })).res;
out.p8_regex_deny = blockReason(await run("bash", { command: "git push origin" }));
out.p8_default_ask_off = (await run("bash", { command: "rm -rf pasta" })).res;
setMode(undefined);

// 9. regressão: glob antigo continua valendo (deny, ask, allow e leitura de arquivo)
setRules({ deny: ["bash(curl*)", "read(.env*)"], ask: ["bash(git push*)"], allow: ["bash(npm test*)"] });
out.p9_deny_glob = blockReason(await run("bash", { command: "curl http://x.test" }));
out.p9_deny_read = blockReason(await run("read", { path: ".env.local" }));
out.p9_read_ok = (await run("read", { path: "src/a.ts" })).res;
out.p9_ask_glob_no_ui = blockReason(await run("bash", { command: "git push origin" }));
out.p9_allow_glob = (await run("bash", { command: "npm test" })).res;
out.p9_allow_with_destructive = blockReason(await run("bash", { command: "npm test && rm -rf x" }));

// 10. flags da regex: i
setRules({ deny: ["bash(/^GIT PUSH/i)"] });
out.p10_flag_i = blockReason(await run("bash", { command: "git push" }));

// 11. regex inválida: a regra é inválida; sem tela tudo recusa com o motivo; com tela avisa e segue
setRules({ deny: ["bash(/[/)", "bash(curl*)"] });
const loaded = perm.loadRules([path.join(agent, "permissions.json")]);
out.p11_errors = loaded.errors.length;
out.p11_no_ui_blocks_all = blockReason(await run("bash", { command: "ls" }));
out.p11_with_ui_ls = (await run("bash", { command: "ls" }, { ui: true })).res;
out.p11_with_ui_curl_still_denied = blockReason(await run("bash", { command: "curl x" }, { ui: true }));
setRules({ deny: ["mcp__x(status=/[/)"] });
out.p11_param_invalid_errors = perm.loadRules([path.join(agent, "permissions.json")]).errors.length;

// 12. regra por parâmetro em shell: "command=" não é campo de shell; a regra não pode ficar inerte em silêncio
setRules({ deny: ["bash(command=/^rm/)"] });
const inert = perm.loadRules([path.join(agent, "permissions.json")]);
out.p12_load_errors = inert.errors.length;
out.p12_blocked_rm = blockReason(await run("bash", { command: "rm arquivo.txt" }));

// 13. risco: prefixo com opção do git (git -C dir push) passa pela regra de push
setRules({ deny: ["bash(/^git push/)"] });
out.p13_git_c_push = blockReason(await run("bash", { command: "git -C dir push origin" }));

// 14. correção: segments() normaliza "git -C dir push" para "git push"; o padrão de push forçado segue igual
setRules({ deny: ["bash(git push*)"] });
out.p14_glob_deny_git_c_push = blockReason(await run("bash", { command: "git -C d push" }));
out.p14_glob_deny_plain_push = blockReason(await run("bash", { command: "git push origin" }));
out.p14_glob_deny_status = (await run("bash", { command: "git -C d status" })).res;
setRules({});
out.p14_default_force_c = blockReason(await run("bash", { command: "git -C d push --force" }));
out.p14_default_force = blockReason(await run("bash", { command: "git push --force" }));
out.p14_default_plain_push = (await run("bash", { command: "git push origin" })).res;

console.log(JSON.stringify(out));
