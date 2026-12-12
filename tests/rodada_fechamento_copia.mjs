// Plano B da réplica (rodada de fechamento): uma chamada de criarReplica numa pasta, com a falha de cópia escolhida em argv.
// Uso: node rodada_fechamento_copia.mjs <raiz do Pink> <pasta da réplica> <modo>. Saída: uma linha JSON.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "node:module";

const [root, dir, modo] = process.argv.slice(2);
process.env.RODADA_MODO = modo === "normal" ? "" : modo;
process.env.RODADA_MARCA = path.join(path.dirname(dir), "marca-linksync.txt"); // fora da pasta da réplica
register("./rodada_final_hooks.mjs", import.meta.url);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const r = rot.criarReplica({ slug: "copia", description: "d", body: "corpo da persona" }, [{ model: "anthropic/x", fallback: [] }], dir);
const alvo = path.join(dir, "copia.md");
console.log(JSON.stringify({
	criada: r.criada === true,
	motivo: r.motivo ?? null,
	linkSyncChamado: existsSync(process.env.RODADA_MARCA),
	existe: existsSync(alvo),
	conteudo: existsSync(alvo) ? readFileSync(alvo, "utf8") : null,
	arquivos: readdirSync(dir).sort(),
}));
