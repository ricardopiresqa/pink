// Toast do Pink (card 1dfwh7kh4bu): toast(ui, texto, tom) renderiza com um tema que lança erro em cor desconhecida,
// como o tokenAnsi do Pink. Uso: node toast_driver.mjs <pink root>.
import { pathToFileURL } from "node:url";
import { register } from "node:module";
import path from "node:path";

register(new URL("./equipe_hooks.mjs", import.meta.url));
const root = process.argv[2];
const ui = await import(pathToFileURL(path.join(root, "extensions", "pink-ui.ts")).href);

// tema falso: só as cores de dark.json existem; cor desconhecida lança, como o tema real
const CORES = new Set(["accent", "border", "borderAccent", "borderMuted", "success", "error", "warning", "muted", "dim", "text"]);
const tema = {
  fg(name, value) {
    if (!CORES.has(name)) throw new Error(`Unknown theme color: ${name}`);
    return `<${name}>${value}</${name}>`;
  },
};

const out = {};
for (const tom of ["info", "inventado", "warning", "error"]) {
  let widget;
  const fake = { setWidget: (_id, factory) => (widget = factory) };
  try {
    ui.toast(fake, "Compactando o contexto", tom, 60000);
    const linhas = widget({}, tema).render(80);
    out[tom] = { ok: true, texto: linhas.join("\n").includes("Compactando o contexto") };
  } catch (e) {
    out[tom] = { ok: false, erro: String(e.message) };
  }
}
process.stdout.write(JSON.stringify(out) + "\n");
process.exit(0);
