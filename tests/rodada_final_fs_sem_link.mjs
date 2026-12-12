// node:fs igual ao original, exceto o que o teste precisa forçar em pink-roteamento.mjs. Usado só pelo hook de rodada_final_hooks.mjs.
// RODADA_MARCA: anota quando o linkSync é chamado. RODADA_MODO escolhe a falha da cópia (plano B):
//   (vazio)     sem hard link (EPERM) e a cópia real
//   linkeexist  o linkSync encontra o arquivo de outro processo (EEXIST)
//   erro        a cópia escreve um destino parcial e falha com EIO
//   tamanho     a cópia sai com menos bytes e não avisa
//   eexist      a cópia encontra o arquivo de outro processo (EEXIST)
import { appendFileSync, copyFileSync as copiaReal, readFileSync, writeFileSync } from "node:fs";

export * from "node:fs";
const modo = () => process.env.RODADA_MODO ?? "";
const comCodigo = (codigo, texto) => Object.assign(new Error(texto), { code: codigo });

export function linkSync(origem, destino) {
	if (process.env.RODADA_MARCA) appendFileSync(process.env.RODADA_MARCA, "linkSync\n");
	if (modo() === "linkeexist") {
		writeFileSync(destino, "de outro processo");
		throw comCodigo("EEXIST", "EEXIST (teste)");
	}
	throw comCodigo("EPERM", "operação sem hard link nesta pasta (teste)");
}

export function copyFileSync(origem, destino, flags) {
	switch (modo()) {
		case "erro":
			writeFileSync(destino, "parcial");
			throw comCodigo("EIO", "falha de disco (teste)");
		case "tamanho": {
			const bytes = readFileSync(origem);
			writeFileSync(destino, bytes.subarray(0, bytes.length - 5), { flag: "wx" });
			return undefined;
		}
		case "eexist":
			writeFileSync(destino, "de outro processo");
			throw comCodigo("EEXIST", "EEXIST (teste)");
		default:
			return copiaReal(origem, destino, flags);
	}
}
