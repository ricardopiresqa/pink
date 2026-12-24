// driver de teste (Tifa, 1.0.86/1.0.87): sidebar() de mux/pink.mjs em varias alturas. Imprime JSON com as linhas
// (crua e sem cor) e os hits de cada caso; quem confere e test_tifa_1083_1088.py. Uso: node tifa_sidebar_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import path from "node:path";

const [root] = process.argv.slice(2);
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const sess = (i, extra = {}) => ({ title: `pink - sessao${i} - pasta${i}`, started: Date.parse("2026-12-11T10:0" + i + ":00"), cwd: `C:\\proj\\pasta${i}`, ...extra });
const caso = (nome, sessions, active, rows, width = 30, extra = {}) => {
	const r = mux.tabBand({ sessions, active, width, rows, ...extra });
	return { nome, rows, width, lines: r.lines.map((l) => ({ raw: l, text: strip(l) })), hits: r.hits };
};
const out = {};
const dois = [sess(1), sess(2)];
out.roomy = caso("roomy", dois, 0, 30);               // 2 cards, altura de sobra
out.roomyAtivoSegundo = caso("roomy-ativo-2", dois, 1, 30);
out.tall = caso("tall", dois, 0, 12);                 // so cabe 2 linhas + espaco
out.um = caso("um", dois, 0, 8);                       // so 1 linha por card
const muitos = Array.from({ length: 20 }, (_, i) => sess(i + 1));
out.muitos = caso("muitos", muitos, 0, 10);            // mais sessoes que linhas
out.muitosRoomy = caso("muitos-roomy", muitos, 0, 60);
out.comAgente = caso("com-agente", [sess(1), sess(2, { agent: "claude", owner: null })], 0, 30);
out.altoFundo = caso("confirma", dois, 0, 30, 30, { confirm: "Permitir o comando?" });
console.log(JSON.stringify(out));
