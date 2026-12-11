// driver de teste (Tifa, 1.0.84-1.0.88): Editor do chunk compilado (dist/bundle/chunks/chunk-T726RZZU.js) com handlePaste de caminho de imagem.
// Uso: node tifa_paste_editor_driver.mjs <pasta do pacote (out/work/package)> <arquivo png de teste>
// Saida: uma linha JSON com o texto que o editor inseriu.
import { pathToFileURL } from "node:url";
import path from "node:path";

const [pkg, png] = process.argv.slice(2);
const chunk = await import(pathToFileURL(path.join(pkg, "dist", "bundle", "chunks", "chunk-T726RZZU.js")).href);
const Editor = chunk.Editor;
const out = {};

function novoEditor() {
	const ed = Object.create(Editor.prototype);
	ed.state = { lines: [""], cursorLine: 0, cursorCol: 0 };
	ed.pastes = new Map();
	ed.pasteCounter = 0;
	ed.cancelAutocomplete = () => {};
	ed.exitHistoryBrowsing = () => {};
	ed.pushUndoSnapshot = () => {};
	ed.inseridos = [];
	ed.insertTextAtCursorInternal = (text) => ed.inseridos.push(text);
	return ed;
}

// 1) gancho sem agente externo: caminho de imagem vira [Image #1]
globalThis.__pinkPasteImage = (text) => (text === png ? "[Image #1]" : undefined);
let ed = novoEditor();
ed.handlePaste(png);
out.gancho = ed.inseridos;

// 2) gancho devolve undefined (texto normal): entra como esta
ed = novoEditor();
ed.handlePaste("oi mundo");
out.textoComum = ed.inseridos;

// 3) sem o gancho definido (versao anterior): caminho segue como texto
delete globalThis.__pinkPasteImage;
ed = novoEditor();
ed.handlePaste(png);
out.semGancho = ed.inseridos;

console.log(JSON.stringify(out));
