// Troca "segmenter-safe" (rebrand.json) no chunk do pacote construído. Uso:
//   node segmenter_driver.mjs <chunks dir do pacote> <compare|throw-once|throw-always>
// "compare": o chunk patchado e uma cópia sem a troca dão os mesmos resultados.
// "throw-once"/"throw-always": Intl.Segmenter.prototype.segment lança no primeiro uso / sempre; o chunk não pode lançar.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [chunksDir, mode = "compare"] = process.argv.slice(2);
const CHUNK = "chunk-T726RZZU.js";
const rebrand = JSON.parse(fs.readFileSync(new URL("../rebrand.json", import.meta.url), "utf8").replace(/^﻿/, ""));
const findEntry = (node) => (node && typeof node === "object" ? (node.id === "segmenter-safe" ? node : Object.values(node).map(findEntry).find(Boolean)) : undefined);
const entry = findEntry(rebrand);
if (!entry) throw new Error("troca segmenter-safe não está no rebrand.json");

// cópia do chunk sem a troca: volta o texto de "replace" para o de "find"
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "segmenter-"));
const origDir = path.join(scratch, "orig");
fs.cpSync(chunksDir, origDir, { recursive: true });
const origSource = fs.readFileSync(path.join(origDir, CHUNK), "utf8");
if (origSource.split(entry.replace).length - 1 !== 1) throw new Error("replace não aparece uma vez no chunk patchado");
fs.writeFileSync(path.join(origDir, CHUNK), origSource.replace(entry.replace, entry.find), "utf8");

const samples = {
	acento: "café é naïve",
	emojiModificador: "oi 👍🏽 ok",
	ansi: "\x1b[31mvermelho\x1b[0m normal \x1b[1mnegrito\x1b[22m",
	tab: "a\tb\tc",
	cjk: "日本語のテキスト",
	familia: "pai 👨‍👩‍👧 fim",
	bandeira: "🇧🇷 Brasil",
};

const run = async (file) => {
	const m = await import(pathToFileURL(file).href);
	const out = {};
	for (const [name, text] of Object.entries(samples)) {
		out[name] = {
			width: m.visibleWidth(text),
			slice: [m.sliceByColumn(text, 0, 4), m.sliceByColumn(text, 2, 5)],
			wrap: m.wrapTextWithAnsi(text, 6),
		};
	}
	return out;
};

const origFile = path.join(origDir, CHUNK);
const patchedFile = path.join(chunksDir, CHUNK);

if (mode === "compare") {
	const a = await run(origFile); // antes da troca
	const b = await run(patchedFile); // depois
	const diff = Object.keys(samples).filter((name) => JSON.stringify(a[name]) !== JSON.stringify(b[name]));
	process.stdout.write(JSON.stringify({ mode, diff, sample: { acento: b.acento.width, familia: b.familia.width, ansi: b.ansi.width, tab: b.tab.width } }) + "\n");
} else {
	const reference = await run(origFile);
	const realSegment = Intl.Segmenter.prototype.segment;
	let calls = 0;
	Intl.Segmenter.prototype.segment = function (text) {
		calls++;
		if (mode === "throw-always" || calls === 1) throw new Error("Iterator result -117440512 is not an object");
		return realSegment.call(this, text);
	};
	const errors = [];
	let got;
	try {
		got = await run(patchedFile);
	} catch (error) {
		errors.push(String(error?.message ?? error));
	}
	Intl.Segmenter.prototype.segment = realSegment;
	const widths = got ? Object.keys(samples).map((name) => [name, got[name].width === reference[name].width]) : [];
	process.stdout.write(JSON.stringify({ mode, errors, calls, widthsEqual: widths, allWidthsEqual: widths.every(([, ok]) => ok), plainWidthOk: got ? got.acento.width === reference.acento.width && got.tab.width === reference.tab.width && got.ansi.width === reference.ansi.width : false }) + "\n");
}
