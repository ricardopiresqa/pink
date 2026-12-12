// Cenário 9 da rodada final: réplica numa pasta sem hard link. O hook troca o linkSync de pink-roteamento.mjs por um que
// falha (EPERM); a réplica tem de sair pela cópia COPYFILE_EXCL, e a segunda chamada tem de recusar sem sobrescrever.
// Uso: node rodada_final_sem_link.mjs <raiz do Pink> <pasta da réplica>. Saída: uma linha JSON.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { register } from "node:module";

const [root, dir] = process.argv.slice(2);
const marca = path.join(path.dirname(dir), "marca-linksync.txt"); // fora da pasta da réplica
process.env.RODADA_MARCA = marca;
register("./rodada_final_hooks.mjs", import.meta.url);
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const agentes = [{ model: "anthropic/x", fallback: [] }];
const persona = { slug: "sem-link", description: "d", body: "corpo da persona" };
const primeira = rot.criarReplica(persona, agentes, dir);
const segunda = rot.criarReplica({ ...persona, body: "trocado" }, agentes, dir);
const texto = readFileSync(path.join(dir, "sem-link.md"), "utf8");
console.log(JSON.stringify({
	linkSyncChamado: existsSync(marca),
	primeiraCriada: primeira.criada === true,
	segundaMotivo: segunda.motivo,
	arquivos: readdirSync(dir).sort(),
	conteudoPreservado: texto.includes("corpo da persona") && !texto.includes("trocado"),
}));
