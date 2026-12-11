// Tifa (1.0.84-1.0.88): os drivers que gravam um stub de examples/extensions/subagent/external.ts nao exportavam setKeptModel,
// que extensions/pink-agente.ts importa desde 1.0.74 (SyntaxError ao carregar). Acrescenta setKeptModel ao stub de cada um.
// Uso: node tifa_fix_stub.mjs <pasta tests>. Imprime quantos arquivos mudaram.
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const alvo = ["ajustes_driver.mjs", "fundo_driver.mjs", "owner_driver.mjs", "queda_driver.mjs", "retomada_driver.mjs", "saida_driver.mjs"];
const antes = "warmKept = () => {}, remoteDb";
const depois = "warmKept = () => {}, setKeptModel = () => false, remoteDb";
let mudou = 0;
for (const nome of alvo) {
	const file = path.join(dir, nome);
	const texto = fs.readFileSync(file, "utf8");
	if (texto.includes("setKeptModel")) continue;
	if (!texto.includes(antes)) {
		console.log(`sem o trecho: ${nome}`);
		continue;
	}
	fs.writeFileSync(file, texto.replace(antes, depois));
	mudou++;
}
console.log(`arquivos alterados: ${mudou}`);
