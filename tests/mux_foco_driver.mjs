// Foco da janela no mux (mux/pink.mjs) e o leitor de foco da sessão (extensions/pink-notify.ts readFocus).
// O mux trata CSI I/O no handle() antes do parseKeys: aqui mostramos o que o parseKeys faz com a sequência crua
// (ela vira texto encaminhado) e que o leitor de foco reconhece cada sequência. Uso: node mux_foco_driver.mjs <pink root>.
import { pathToFileURL } from "node:url";
import path from "node:path";

const root = process.argv[2];
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const notify = await import(pathToFileURL(path.join(root, "extensions", "pink-notify.ts")).href);
const out = {};

// sem o filtro, a sequência de foco viraria texto para a caixa
out.parseIn = mux.parseKeys("\x1b[I");
out.parseOut = mux.parseKeys("\x1b[O");
out.parseMid = mux.parseKeys("a\x1b[Ob");

// o leitor da sessão reconhece cada uma e devolve o resto sem a sequência
const read = (data) => { const r = notify.readFocus(data); return { focus: r.focus ?? null, rest: r.rest }; };
out.readIn = read("\x1b[I");
out.readOut = read("\x1b[O");
out.readLast = read("\x1b[I\x1b[O");
out.readPlain = read("abc");
out.readMixed = read("x\x1b[Iy");

process.stdout.write(JSON.stringify(out) + "\n");
