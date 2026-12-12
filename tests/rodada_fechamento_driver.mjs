// Rodada de fechamento (1.0.99): escolha do agente no subagent (nome exato, mesmoAgente, porPersona) e réplica.
// As linhas de decisão são lidas do rebrand.json (patch subagent-roteamento-lookup) e executadas aqui, então o teste roda o
// texto que o pacote aplica (o index.ts do subagent não roda sozinho nesta harness). Sem PTY e sem Pink real.
// Uso: node rodada_fechamento_driver.mjs <raiz do Pink> <pasta temporária>. Saída: uma linha JSON.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [root, scratch] = process.argv.slice(2);
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const rot = await import(pathToFileURL(path.join(root, "extensions", "pink-roteamento.mjs")).href);
const home = path.join(scratch, "home");
const out = {};

const agentFile = (dir, file, meta, body = "Corpo do agente.") => {
	mkdirSync(dir, { recursive: true });
	writeFileSync(path.join(dir, file), ["---", ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`), "---", body].join("\n") + "\n", "utf8");
};

// o patch do rebrand.json (texto como o pacote aplica): as linhas de decisão, sem os tipos TS
function achaPatch(no, id) {
	if (no && typeof no === "object") {
		if (no.id === id) return no;
		for (const filho of Object.values(no)) { const achado = achaPatch(filho, id); if (achado) return achado; }
	}
	return undefined;
}
const patch = achaPatch(JSON.parse(readFileSync(path.join(root, "rebrand.json"), "utf8")), "subagent-roteamento-lookup");
const linhas = patch.replace.split("\n").map((l) => l.trim()).filter((l) => /^const direto |^const roteado |^const porPersona |^if \(roteado\?\.fonte === "thoth" && !porPersona\)/.test(l)).map((l) => l.replace("(nome: string)", "(nome)"));
const decide = new Function("agents", "agentName", "mesmoAgente", "resolveSubagent", "listAgents", "thothPersona", "criarReplica", `${linhas.join("\n")}\nreturn { direto, roteado, porPersona };`);

// roda a decisão do patch; devolve o nome do agente escolhido, a fonte e se a réplica foi pedida
function rodar({ pedido, snapshot, listados, thoth, replicaDir }) {
	globalThis.__pinkThothConfigured = () => thoth;
	const chamadas = [];
	const criar = (persona, agentes) => { chamadas.push(persona.slug); return rot.criarReplica(persona, agentes, replicaDir); };
	const r = decide(snapshot, pedido, rot.mesmoAgente, rot.resolveSubagent, () => listados, (nome) => rot.thothPersona(nome, home), criar);
	const escolhido = r.direto ?? r.porPersona ?? r.roteado?.agente;
	return { agente: escolhido?.name, fonte: r.roteado?.fonte ?? (r.direto ? "direto" : undefined), replicasPedidas: chamadas };
}

// 1) nome exato vence: "Outro" tem o arquivo revisor.md (casa por mesmoAgente); "revisor" é o nome exato do outro
const outro = { name: "Outro", filePath: "/projeto/agents/revisor.md" };
const exato = { name: "revisor", filePath: "/projeto/agents/revisao.md" };
out.exatoVenceAlfabetica = rodar({ pedido: "revisor", snapshot: [outro, exato], listados: [], thoth: false, replicaDir: path.join(scratch, "r1") }).agente;
out.exatoVenceInvertida = rodar({ pedido: "revisor", snapshot: [exato, outro], listados: [], thoth: false, replicaDir: path.join(scratch, "r1") }).agente;
out.mesmoAgenteSozinhoErra = [outro, exato].find((a) => rot.mesmoAgente(a, "revisor"))?.name; // o caso é real: sem a regra do nome exato, o Outro ganharia

// 2) "a b" com a persona a-b e agente de projeto a-b no snapshot: nenhuma réplica, usa o agente do projeto
const replicaDir2 = path.join(scratch, "r2");
agentFile(path.join(home, ".claude", "agents"), "thoth-a-b.md", { name: "thoth-a-b", description: "persona a-b" }, "Persona a-b.");
const projeto = { name: "a-b", filePath: "/projeto/agents/a-b.md" };
out.espacoVsHifenComAgente = { ...rodar({ pedido: "a b", snapshot: [projeto], listados: [], thoth: true, replicaDir: replicaDir2 }), arquivos: existsSync(replicaDir2) ? readdirSync(replicaDir2) : [] };
// controle: sem o agente no snapshot, a mesma chamada cria a réplica (senão o cenário não provaria nada)
out.espacoVsHifenControle = rodar({ pedido: "a b", snapshot: [], listados: [], thoth: true, replicaDir: path.join(scratch, "r3") });

console.log(JSON.stringify(out));
