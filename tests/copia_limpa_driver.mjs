// driver do test_pink_copia_limpa.py: chama cleanCopy de extensions/pink-ui.ts direto (sem o runtime do Pi)
// argv[2]: caminho do pink-ui.ts. Imprime um JSON com a saída de cada caso.
import { pathToFileURL } from "node:url";

const ui = await import(pathToFileURL(process.argv[2]).href);
const clean = ui.cleanCopy;

// na tela do Pink, toda linha da resposta tem 1 coluna de recuo antes do conteúdo; a 1ª linha tem a marca "●" ou "▌"
const casos = {
  usuario: "▌ primeira linha\n▌ segunda\n▌ terceira",
  bullet: "● resposta\n continua\n mais",
  meio: "no meio da frase\n▌ linha dois\n▌ linha tres",
  lateralConversa: "texto a    │ Sessão 1\ntexto b    │ Sessão 2\ntexto c    │ Sessão 3",
  tabelaUmaLinha: "│ a │ b │",
  comum: "texto comum\nsegunda linha\nterceira",
  codigoComRecuoDoPink: "   codigo\n   mais",
  codigoSintetico: "  codigo\n  mais",
  tabelaVarias: "│ a │ b │\n│ c │ d │\n│ e │ f │",
  arvore: "│ src/\n│ lib/",
  bulletMeio: "fim da frase\n ● item de lista\n ● outro item",
  linhasVazias: "▌ a\n▌ b\n\n\n",
};

const out = {};
for (const [nome, texto] of Object.entries(casos)) out[nome] = clean(texto);
out.idempotenteComum = clean(out.comum) === out.comum;
out.registrado = globalThis.__pinkCopyText === clean;
console.log(JSON.stringify(out));
