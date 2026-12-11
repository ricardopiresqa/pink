// sessões externas do /resume (card 1dfwh7kj6m5): node pink_sessoes_externas_driver.mjs <raiz do repo> <pasta temporária>
// Tudo é sintético dentro da pasta temporária. A casa do processo vira essa pasta, e os caminhos de lixeira e de banco
// são injetados, então nada do ~/.claude, ~/.codex, ~/.cline, ~/.gemini nem do banco do OpenCode real é lido ou tocado.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";

const [root, scratch] = process.argv.slice(2);
const home = path.join(scratch, "home");
process.env.USERPROFILE = home;
process.env.HOME = home;
const mod = await import(pathToFileURL(path.join(root, "extensions", "pink-sessoes-externas.ts")).href);

const DAY = 86_400_000;
const old = new Date(Date.now() - 10 * DAY);
const older = new Date(Date.now() - 10 * DAY + 3_600_000);
const now = new Date();
const proj = path.join(scratch, "proj");
const other = path.join(scratch, "outra");
const trash = path.join(scratch, "lixeira");
const write = (file, text, when = old) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
	fs.utimesSync(file, when, when);
	return file;
};
const jsonl = (...objs) => objs.map((obj) => JSON.stringify(obj)).join("\n") + "\n";
const listNames = (dir) => {
	const found = [];
	const walk = (d, prefix) => {
		for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
			found.push(prefix + entry.name);
			if (entry.isDirectory()) walk(path.join(d, entry.name), prefix + entry.name + "/");
		}
	};
	try {
		walk(dir, "");
	} catch {
		/* pasta ausente */
	}
	return found;
};

const out = {};

// ---- criterio 1 e 2: Claude (pasta com o cwd trocado) -------------------------------------------------------------
out.claudeFolder = path.basename(mod.claudeDir("C:\\Projetos\\Pink", "H"));
const cdir = mod.claudeDir(proj, home);
const user = (text, extra = {}) => ({ type: "user", cwd: proj, timestamp: "2026-11-20T10:00:00.000Z", message: { role: "user", content: text }, ...extra });
write(path.join(cdir, "a1.jsonl"), jsonl(user("crie um CSV de vendas"), { type: "ai-title", aiTitle: "Título gerado" }, { type: "assistant", cwd: proj, message: { content: "ok" } }, { type: "custom-title", customTitle: "Relatório de vendas" }));
const filler = { type: "assistant", cwd: proj, message: { content: "x".repeat(4000) } };
write(path.join(cdir, "a2.jsonl"), jsonl(user("pedido que não é o título"), ...Array.from({ length: 120 }, () => filler), { type: "ai-title", aiTitle: "Gerar planilha" }));
write(path.join(cdir, "a3.jsonl"), jsonl(user("# Pink\n\nregras do Pink\n\nPedido atual: revisar o login")));
write(path.join(cdir, "a1", "subagents", "agent-x.jsonl"), jsonl(user("SUB claude")));
write(path.join(cdir, "a6.jsonl"), jsonl(user("de outra pasta", { cwd: other })));
write(path.join(cdir, "a7.jsonl"), jsonl(user("em andamento agora")), now);
write(path.join(cdir, "misto.jsonl"), "{ruim\n" + jsonl(user("pedido misto apesar do lixo")));
write(path.join(cdir, "bad.jsonl"), "{ruim\n{tambem");
fs.mkdirSync(path.join(cdir, "pasta.jsonl"), { recursive: true });
// criterio 5 (extras): sessão que será revivida pela data, sessão com subpasta que deve voltar se o arquivo falhar,
// sessão para o EXDEV, e sessão que o teste de cache reescreve
write(path.join(cdir, "a10.jsonl"), jsonl(user("mexida depois da lista")));
write(path.join(cdir, "a8.jsonl"), jsonl(user("sidecar que volta")));
write(path.join(cdir, "a8", "subagents", "x.jsonl"), jsonl(user("SUB a8")));
write(path.join(cdir, "a11.jsonl"), jsonl(user("pedido de cache"), { type: "ai-title", aiTitle: "antes" }));

// ---- Codex ---------------------------------------------------------------------------------------------------------
const cx = path.join(home, ".codex", "sessions", "2026", "12", "01");
write(path.join(cx, "rollout-c1.jsonl"), jsonl({ type: "session_meta", timestamp: "2026-12-01T09:00:00.000Z", payload: { id: "cx-1", cwd: proj, timestamp: "2026-12-01T09:00:00.000Z" } }, { type: "event_msg", payload: { type: "user_message", message: "ajustar o build" } }));
write(path.join(cx, "rollout-c2.jsonl"), jsonl({ type: "session_meta", payload: { id: "cx-2", cwd: proj, thread_source: "subagent" } }, { type: "event_msg", payload: { type: "user_message", message: "SUB codex" } }));
write(path.join(cx, "rollout-c3.jsonl"), jsonl({ type: "session_meta", payload: { id: "cx-3", cwd: other } }, { type: "event_msg", payload: { type: "user_message", message: "codex de outra pasta" } }));
write(path.join(cx, "rollout-c4.jsonl"), jsonl({ type: "session_meta", payload: { id: "cx-4", cwd: proj.toUpperCase() } }, { type: "event_msg", payload: { type: "user_message", message: "codex maiusculo" } }));
write(path.join(cx, "rollout-bad.jsonl"), "{ruim\n{tambem");

// ---- Cline ---------------------------------------------------------------------------------------------------------
const cl = path.join(home, ".cline", "data", "sessions");
write(path.join(cl, "cl-1", "cl-1.json"), JSON.stringify({ session_id: "cl-1", cwd: proj, prompt: "<user_input>listar tarefas</user_input>", started_at: "2026-11-30T08:00:00.000Z" }));
write(path.join(cl, "cl-2", "cl-2.json"), JSON.stringify({ session_id: "cl-2", cwd: other, prompt: "cline de outra pasta" }));
write(path.join(cl, "cl-3", "cl-3.json"), "{ruim");

// ---- Gemini --------------------------------------------------------------------------------------------------------
const gm = path.join(home, ".gemini", "tmp");
write(path.join(gm, "proj-1", ".project_root"), proj);
write(path.join(gm, "proj-1", "chats", "session-g1.jsonl"), jsonl({ sessionId: "gm-1", startTime: "2026-11-29T12:00:00.000Z", kind: "main" }, { type: "user", content: "explicar o módulo" }));
write(path.join(gm, "proj-1", "chats", "session-g2.jsonl"), jsonl({ sessionId: "gm-2", startTime: "2026-11-29T12:05:00.000Z", kind: "subagent" }, { type: "user", content: "SUB gemini" }));
write(path.join(gm, "proj-1", "chats", "session-gbad.jsonl"), "{ruim");
write(path.join(gm, "outro-1", ".project_root"), other);
write(path.join(gm, "outro-1", "chats", "session-g3.jsonl"), jsonl({ sessionId: "gm-3", kind: "main" }, { type: "user", content: "gemini de outra pasta" }));

// ---- OpenCode: banco falso injetado; a consulta devolve linhas só para a pasta pedida ------------------------------
const dbFile = path.join(scratch, "opencode.db");
fs.writeFileSync(dbFile, "");
const sqls = [];
const rows = [{ id: "oc-1", title: "Refatorar rotas", created: Date.parse("2026-11-25T10:00:00Z"), updated: Date.parse("2026-11-25T11:00:00Z") }];
const fakeDb = (version) => () => ({
	prepare: (sql) => ({
		all: async (dir) => {
			const table = sql.includes("session_v2") ? "session_v2" : "session";
			if (table !== version) throw new Error(`no such table: ${table}`);
			sqls.push(`${table} ${sql.includes("parent_id IS NULL") && sql.includes("time_archived IS NULL") ? "filtrado" : "sem filtro"}`);
			return dir === path.resolve(proj).replace(/\\/g, "/").toLowerCase() ? rows : [];
		},
	}),
});
// as duas tabelas existem (2.x): oc-1 aparece nas duas e deve sair uma vez só
const bothDb = () => ({
	prepare: (sql) => ({
		all: async () => {
			const table = sql.includes("session_v2") ? "session_v2" : "session";
			const t = Date.parse("2026-11-25T10:00:00Z");
			return table === "session_v2" ? [{ id: "oc-1", title: "v2 um", created: t, updated: t }, { id: "oc-2", title: "v2 dois", created: t, updated: t }] : [{ id: "oc-1", title: "legado um", created: t, updated: t }, { id: "oc-3", title: "legado tres", created: t, updated: t }];
		},
	}),
});
const brokenDb = () => ({ prepare: () => ({ all: async () => { throw new Error("database is locked"); } }) });
const throwingDb = () => { throw new Error("arquivo corrompido"); };

// ---- listagem completa ---------------------------------------------------------------------------------------------
const agents = ["claude", "codex", "cline", "gemini", "opencode"];
const items = await mod.listExternal(proj, { agents, home, db: fakeDb("session_v2"), opencodeFile: dbFile });
out.items = items.map((item) => ({ agent: item.agent, id: item.id, title: item.title }));
out.titles = items.map((item) => item.title);
out.sqls = sqls;
out.infos = Object.fromEntries(items.map((item) => [`${item.agent}:${item.id}`, (({ path: p, name, created, messageCount }) => ({ path: p, name, created: created.toISOString(), messageCount }))(mod.sessionInfo(item, proj))]));
out.inUse = { a7: mod.inUse({ modified: mod.freshModified(items.find((item) => item.id === "a7")) }), a1: mod.inUse({ modified: mod.freshModified(items.find((item) => item.id === "a1")) }) };
out.asked = [
	mod.asked("# Pink\n\nregras\n\nPedido atual: fazer X"),
	mod.asked("# Pink\nsó regras"),
	mod.asked("<system-reminder>x</system-reminder>"),
	mod.asked("  texto   com\n espaços "),
	mod.asked([{ type: "text", text: "de lista" }]),
	mod.asked("y".repeat(300)).length,
];
out.external = [mod.parseExternal("pink-externa:claude:a1"), mod.parseExternal("pink-externa:nada:x"), mod.parseExternal("/caminho/sessao.jsonl")];

// ---- cache: a mesma varredura de novo, e depois com o arquivo reescrito (data nova) -------------------------------------
const firstTitle = (await mod.listExternal(proj, { agents: ["claude"], home })).find((item) => item.id === "a11")?.title;
fs.writeFileSync(path.join(cdir, "a11.jsonl"), jsonl(user("pedido de cache"), { type: "ai-title", aiTitle: "depois" }));
fs.utimesSync(path.join(cdir, "a11.jsonl"), older, older);
const secondTitle = (await mod.listExternal(proj, { agents: ["claude"], home })).find((item) => item.id === "a11")?.title;
out.cache = { firstTitle, secondTitle };

// ---- criterio 6: quebrados não derrubam nada -----------------------------------------------------------------------
out.legacyDb = (await mod.listExternal(proj, { agents: ["opencode"], db: fakeDb("session"), opencodeFile: dbFile })).length;
out.bothDb = (await mod.listExternal(proj, { agents: ["opencode"], db: bothDb, opencodeFile: dbFile })).map((item) => item.id).sort();
out.brokenDb = (await mod.listExternal(proj, { agents: ["opencode"], db: brokenDb, opencodeFile: dbFile })).length;
out.throwingDb = (await mod.listExternal(proj, { agents: ["opencode"], db: throwingDb, opencodeFile: dbFile })).length;
out.missingDb = (await mod.listExternal(proj, { agents: ["opencode"], db: fakeDb("session_v2"), opencodeFile: path.join(scratch, "nao-existe.db") })).length;
out.onlyBrokenAgents = (await mod.listExternal(proj, { agents: ["claude", "codex", "cline", "gemini"], home: path.join(scratch, "casa-vazia") })).length;

// ---- criterio 5: excluir ------------------------------------------------------------------------------------------
// em uso: a data do arquivo é relida na hora de excluir (a lista tinha ficado velha)
fs.utimesSync(path.join(cdir, "a10.jsonl"), now, now);
const stale = await mod.deleteExternal("pink-externa:claude:a10", items, { trash });
out.staleList = { ok: stale.ok, error: stale.error ?? null, stillThere: fs.existsSync(path.join(cdir, "a10.jsonl")) };
const busy = await mod.deleteExternal("pink-externa:claude:a7", items, { trash, now: Date.now() });
out.busy = { ok: busy.ok, error: busy.error ?? null, stillThere: fs.existsSync(path.join(cdir, "a7.jsonl")) };

const claudeGone = await mod.deleteExternal("pink-externa:claude:a1", items, { trash });
out.claude = { ok: claudeGone.ok, method: claudeGone.method, fileGone: !fs.existsSync(path.join(cdir, "a1.jsonl")), folderGone: !fs.existsSync(path.join(cdir, "a1")), trashed: listNames(path.join(trash, "claude")) };

// sidecar: o arquivo principal falha (EPERM) e a pasta volta para o lugar
const realRename = fs.renameSync;
fs.renameSync = (src, dst) => {
	if (String(src).endsWith("a8.jsonl")) throw Object.assign(new Error("EPERM: bloqueado"), { code: "EPERM" });
	return realRename(src, dst);
};
const rolled = await mod.deleteExternal("pink-externa:claude:a8", items, { trash });
fs.renameSync = realRename;
out.sidecarRollback = { ok: rolled.ok, error: rolled.error ?? null, folderBack: fs.existsSync(path.join(cdir, "a8", "subagents", "x.jsonl")), fileBack: fs.existsSync(path.join(cdir, "a8.jsonl")), trashHasA8: listNames(path.join(trash, "claude")).some((name) => name.includes("a8")) };

// outro disco (EXDEV): copia e só então tira o original
fs.renameSync = (src, dst) => {
	if (String(src).endsWith("a2.jsonl")) throw Object.assign(new Error("EXDEV: outro disco"), { code: "EXDEV" });
	return realRename(src, dst);
};
const xdev = await mod.deleteExternal("pink-externa:claude:a2", items, { trash });
fs.renameSync = realRename;
out.exdev = { ok: xdev.ok, error: xdev.error ?? null, originalGone: !fs.existsSync(path.join(cdir, "a2.jsonl")), copied: listNames(path.join(trash, "claude")).some((name) => name.endsWith("-a2.jsonl")) };

const codexGone = await mod.deleteExternal("pink-externa:codex:cx-1", items, { trash });
out.codex = { ok: codexGone.ok, method: codexGone.method, fileGone: !fs.existsSync(path.join(cx, "rollout-c1.jsonl")), trashed: listNames(path.join(trash, "codex")) };
const clineGone = await mod.deleteExternal("pink-externa:cline:cl-1", items, { trash });
out.cline = { ok: clineGone.ok, error: clineGone.error ?? null, folderGone: !fs.existsSync(path.join(cl, "cl-1")), trashed: listNames(path.join(trash, "cline")) };

const calls = [];
const runOpencode = (fail) => (cmd, args) => {
	calls.push([cmd, ...args].join(" "));
	if (args[1] === "export") return fail === "export" ? { status: 1, stdout: "", stderr: "falhou" } : { status: 0, stdout: JSON.stringify({ id: "oc-1", title: "Refatorar rotas" }), stderr: "" };
	return fail === "delete" ? { status: 1, stdout: "", stderr: "database locked" } : { status: 0, stdout: "", stderr: "" };
};
const ocOk = await mod.deleteExternal("pink-externa:opencode:oc-1", items, { trash, run: runOpencode(null) });
out.opencodeOk = { ok: ocOk.ok, method: ocOk.method, calls: [...calls], exported: fs.existsSync(path.join(trash, "opencode", "oc-1.json")) ? fs.readFileSync(path.join(trash, "opencode", "oc-1.json"), "utf8") : null };
calls.length = 0;
const ocNoExport = await mod.deleteExternal("pink-externa:opencode:oc-1", items, { trash, run: runOpencode("export") });
out.opencodeNoExport = { ok: ocNoExport.ok, error: ocNoExport.error ?? null, calls: [...calls] };
calls.length = 0;
const ocNoDelete = await mod.deleteExternal("pink-externa:opencode:oc-1", items, { trash: path.join(scratch, "lixeira2"), run: runOpencode("delete") });
out.opencodeNoDelete = { ok: ocNoDelete.ok, error: ocNoDelete.error ?? null, calls: [...calls], exportKept: fs.existsSync(path.join(scratch, "lixeira2", "opencode", "oc-1.json")) };
const unknown = await mod.deleteExternal("pink-externa:claude:nao-existe", items, { trash });
out.unknown = { ok: unknown.ok, error: unknown.error ?? null };
const notExternal = await mod.deleteExternal(path.join(cdir, "a3.jsonl"), items, { trash });
out.notExternal = { ok: notExternal.ok, untouched: fs.existsSync(path.join(cdir, "a3.jsonl")) };

// ---- histórico para a tela (1.0.52): últimas conversas da sessão escolhida, só texto --------------------------------
const hist = path.join(scratch, "hist");
const hitem = (agent, file, id = "h") => ({ agent, id, title: "t", created: 0, modified: 0, file, messages: 1 });
const text = (t) => ({ type: "text", text: t });
const claudeTurns = write(path.join(hist, "claude-turnos.jsonl"), jsonl(
	{ type: "user", message: { role: "user", content: "pedido 1" } },
	{ type: "assistant", message: { role: "assistant", content: [text("resposta 1a"), { type: "tool_use", id: "t1", name: "Read", input: {} }] } },
	{ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "SAIDA-LONGA" }] } },
	{ type: "assistant", message: { role: "assistant", content: [text("resposta 1b")] } },
	{ type: "assistant", isSidechain: true, message: { role: "assistant", content: [text("SIDE")] } },
	{ type: "user", isMeta: true, message: { role: "user", content: "META" } },
	{ type: "user", message: { role: "user", content: "<command-name>/clear</command-name>" } },
	{ type: "user", message: { role: "user", content: "# Pink\n\nregras do Pink\n\nPedido atual: pedido 2" } },
	{ type: "assistant", message: { role: "assistant", content: [text("resposta 2")] } },
));
out.hClaude = mod.historyOf(hitem("claude", claudeTurns));

// arquivo maior que a janela (32 MB): só o fim é lido; a 1ª linha (que começa antes da janela) fica de fora
const big = write(path.join(hist, "claude-grande.jsonl"), "");
const enchimento = jsonl({ type: "assistant", message: { role: "assistant", content: [text("x".repeat(60_000))] } });
const turnsEnd = Array.from({ length: 20 }, (_, i) => jsonl({ type: "user", message: { role: "user", content: `fim ${i + 1}` } }, { type: "assistant", message: { role: "assistant", content: [text(`resposta ${i + 1}`)] } })).join("");
fs.writeFileSync(big, jsonl({ type: "user", message: { role: "user", content: "PRIMEIRA-CORTADA" } }) + enchimento.repeat(Math.ceil((33 * 1024 * 1024) / enchimento.length)) + turnsEnd);
out.hBig = mod.historyOf(hitem("claude", big));

// resposta longa: o texto guardado é o FIM (até 4000 caracteres), o pedido é o começo
const long = write(path.join(hist, "claude-longa.jsonl"), jsonl({ type: "user", message: { role: "user", content: "P".repeat(5000) } }, { type: "assistant", message: { role: "assistant", content: [text("A".repeat(5000) + "FIM")] } }));
out.hLong = mod.historyOf(hitem("claude", long));

write(path.join(hist, "codex.jsonl"), jsonl(
	{ type: "session_meta", payload: { id: "x", cwd: proj } },
	{ type: "response_item", payload: { type: "reasoning", summary: [] } },
	{ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "ajuste o build" }] } },
	{ type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "feito" }] } },
));
out.hCodex = mod.historyOf(hitem("codex", path.join(hist, "codex.jsonl")));

write(path.join(hist, "gemini.jsonl"), jsonl(
	{ sessionId: "g", kind: "main" },
	{ type: "user", content: "explica" },
	{ type: "gemini", content: "explicação" },
	{ type: "user", content: "segunda" },
	{ type: "model", content: "resposta modelo" },
));
out.hGemini = mod.historyOf(hitem("gemini", path.join(hist, "gemini.jsonl")));

const clDir = path.join(hist, "cl-1");
write(path.join(clDir, "cl-1.messages.json"), JSON.stringify({ messages: [{ role: "user", content: "<user_input>listar tarefas</user_input>" }, { role: "assistant", content: [text("ok")] }] }));
out.hCline = mod.historyOf(hitem("cline", clDir, "cl-1"));

out.hOpencode = mod.historyOf(hitem("opencode", undefined, "oc-1"));
out.hMissing = { claude: mod.historyOf(hitem("claude", path.join(hist, "nao-existe.jsonl"))), cline: mod.historyOf(hitem("cline", path.join(hist, "cl-nao"), "cl-nao")) };
write(path.join(hist, "ruim.jsonl"), "{ruim\n{tambem");
out.hBroken = mod.historyOf(hitem("claude", path.join(hist, "ruim.jsonl")));
// OpenCode: histórico do banco (2.x session_message e 1.x message+part), com um banco falso
{
	const rowsV2 = [
		{ type: "assistant", data: JSON.stringify({ content: [{ type: "reasoning", text: "x" }, { type: "text", text: "resposta B" }] }) },
		{ type: "user", data: JSON.stringify({ text: "pergunta B", files: [] }) },
		{ type: "assistant", data: JSON.stringify({ content: [{ type: "tool", name: "bash" }, { type: "text", text: "resposta A" }] }) },
		{ type: "user", data: JSON.stringify({ text: "pergunta A" }) },
	];
	const fake = (handlers) => () => ({ prepare: (sql) => ({ all: async (...params) => handlers(sql, params) }), close() {} });
	const file = path.join(hist, "oc.db");
	write(file, "x");
	out.ocV2 = await mod.opencodeHistory(file, "oc-1", 15, fake((sql) => (/sqlite_master/.test(sql) ? [{ ok: 1 }] : rowsV2)));
	out.ocV1 = await mod.opencodeHistory(file, "oc-1", 15, fake((sql, params) => {
		if (/sqlite_master/.test(sql)) return params[0] === "message" ? [{ ok: 1 }] : [];
		if (/LEFT JOIN part/.test(sql)) return [{ id: "m1", mdata: JSON.stringify({ role: "user" }), pdata: JSON.stringify({ type: "text", text: "pergunta L" }) }, { id: "m1", mdata: JSON.stringify({ role: "user" }), pdata: JSON.stringify({ type: "text", text: "ruido", synthetic: true }) }, { id: "m2", mdata: JSON.stringify({ role: "assistant" }), pdata: JSON.stringify({ type: "text", text: "resposta L" }) }];
	}));
	out.ocBroken = await mod.opencodeHistory(file, "oc-1", 15, () => { throw new Error("trancado"); });
	out.ocSemArquivo = await mod.opencodeHistory(path.join(hist, "nao.db"), "oc-1", 15, fake(() => []));
		// content como texto puro e uma linha quebrada (o que sobra de uma linha gigante) não derrubam o histórico
		const seen = [];
		const rowsC = [
			{ type: "assistant", data: JSON.stringify({ content: "resposta C" }) },
			{ type: "user", data: "{truncado" },
			{ type: "user", data: JSON.stringify({ text: "pergunta C" }) },
		];
		out.ocC = await mod.opencodeHistory(file, "oc-1", 15, fake((sql) => { seen.push(sql); return /sqlite_master/.test(sql) ? [{ ok: 1 }] : rowsC; }));
		out.ocLimite = seen.some((sql) => /length\(data\) <= 200000/.test(sql));  // o corte por tamanho saiu da consulta (T3)
}// sincronizar ao reabrir: só o que veio depois do último pedido que o Pink gravou
{
	const tu = (n) => ({ ask: `pergunta ${n}`, answer: `resposta ${n}` });
	out.syncNovos = mod.missingTurns([tu(1), tu(2), tu(3), tu(4)], ["pergunta 1", "pergunta   2"]).map((x) => x.ask);
	out.syncNada = mod.missingTurns([tu(1), tu(2)], ["pergunta 1", "pergunta 2"]);
	out.syncSemReferencia = mod.missingTurns([tu(1), tu(2)], ["outra coisa"]);
	out.syncSemGravado = mod.missingTurns([tu(1)], []);
		// pedidos repetidos ("continue" duas vezes): o alinhamento vai pela sequência gravada, não por um pedido solto
		const c = (n, a) => ({ ask: "continue", answer: a ?? `r${n}` });
		out.syncRepetidos = mod.missingTurns([c(1), c(2), { ask: "pergunta X", answer: "rX" }], ["continue", "continue"]).map((x) => x.ask);
		out.syncRepetidosUmGravado = mod.missingTurns([{ ask: "continue", answer: "a1" }, { ask: "pergunta Y", answer: "a2" }, { ask: "continue", answer: "a3" }], ["continue"]).map((x) => x.ask);
		out.syncIgualAoUltimo = mod.missingTurns([tu(1), tu(2)], ["pergunta 2"]);
}

console.log(JSON.stringify(out));
process.exit(0);
