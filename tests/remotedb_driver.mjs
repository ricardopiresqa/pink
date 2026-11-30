// remoteDb (Pink, card 1dfwh7kh4bu): consulta ao opencode.db num filho node persistente, fora do processo do Pink.
// Uso: node remotedb_driver.mjs <pink root>. Banco sqlite temporário; nunca o do opencode real.
// Cenários: all, get sem linha, erro de SQL, leitor morto no meio (pendentes rejeitam, a próxima reabre), timeout.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "remotedb-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const { DatabaseSync } = await import("node:sqlite");
const file = path.join(scratch, "teste.db");
const seed = new DatabaseSync(file);
seed.exec("create table t (id text, n int); insert into t values ('a', 1), ('b', 2);");
seed.close();
const { remoteDb } = await import(pathToFileURL(path.join(root, "extensions", "pink-external-agents.ts")).href);
const keep = setInterval(() => {}, 1000); // o filho é unref: sem timer ativo a consulta some (ver o teste de unref)

// filhos diretos do driver = o leitor; mata todos (simula queda)
const readerPids = () => {
  const r = spawnSync("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} and Name='node.exe'").ProcessId`], { encoding: "utf8" });
  return (r.stdout || "").split(/\s+/).filter(Boolean).map(Number);
};
const killReader = () => {
  for (const pid of readerPids()) process.kill(pid, "SIGKILL");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};
const r = remoteDb(file);

out.all = JSON.stringify(await r.prepare("select id, n from t order by n").all());
out.getSemLinha = await r.prepare("select n from t where id = ?").get("zz") === undefined;
out.getComLinha = JSON.stringify(await r.prepare("select n from t where id = ?").get("b"));
try {
  await r.prepare("select * from tabela_que_nao_existe").all();
  out.erroSql = "resolveu";
} catch (e) {
  out.erroSql = String(e.message);
}

// leitor morto no meio: a consulta pendente rejeita, a próxima abre outro leitor
const pendente = r.prepare("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 80000000) SELECT count(*) AS n FROM c").all();
await sleep(400);
const pidsAntes = readerPids();
killReader();
try {
  await pendente;
  out.morto = "resolveu";
} catch (e) {
  out.morto = String(e.message);
}
out.pidsAntes = pidsAntes.length;
out.depoisDeMorto = JSON.stringify(await r.prepare("select count(*) as n from t").get());
out.pidsDepois = readerPids().length;

// timeout: consulta que não termina; rejeita em ~8 s
const t0 = Date.now();
try {
  await r.prepare("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) AS n FROM c").all();
  out.timeout = "resolveu";
} catch (e) {
  out.timeout = String(e.message);
}
out.timeoutMs = Date.now() - t0;
// depois do timeout o leitor continua preso: a próxima consulta também estoura (ver o teste xfail)
const t1 = Date.now();
try {
  await r.prepare("select 1 as n").get();
  out.depoisTimeout = "resolveu";
} catch (e) {
  out.depoisTimeout = String(e.message);
}
out.depoisTimeoutMs = Date.now() - t1;
killReader();

clearInterval(keep);
process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
