# ruff: noqa: E501
"""Faixa de abas (mux/pink.mjs, tabBand): cores de espera, terminado e × no tema claro e no escuro, largura de emoji e CJK,
clique depois de nome largo, e contadores ‹N e N› com a cor de espera só do lado onde há aba esperando.

Cores: o fundo do terminal no tema claro é assumido branco (#FFFFFF) e o texto padrão de uma aba terminada é preto; o
contraste é WCAG (relativa), com 4,5:1 no claro (espera, terminado e ×) e 3:1 no × do escuro.
"""

from __future__ import annotations

import json
import re
import subprocess
import unicodedata
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"

DRIVER = r"""
const m = await import(process.argv[1]);
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
const sess = (extra) => ({ title: "", cwd: "", working: false, attention: false, exited: false, ...extra });
const light = m.sidebarPalette({ bg: "ffffff", accent: "b0006a" });
const two = [sess({ attention: true }), sess({})];
const out = {};
out.waitLight = m.tabBand({ sessions: two, active: 1, width: 80, rows: 2, light: true, palette: light }).lines[0];
out.waitDark = m.tabBand({ sessions: two, active: 1, width: 80, rows: 2 }).lines[0];
out.doneLight = m.tabBand({ sessions: two, active: 1, width: 80, rows: 2, light: true, palette: light, blink: true }).lines[0];
out.doneDark = m.tabBand({ sessions: two, active: 1, width: 80, rows: 2, blink: true }).lines[0];
out.closeLight = m.tabBand({ sessions: [sess({}), sess({})], active: 0, width: 80, rows: 2, light: true, palette: light }).lines[0];
out.closeDark = m.tabBand({ sessions: [sess({}), sess({})], active: 0, width: 80, rows: 2 }).lines[0];
const nomes = ["✅ alfa", "⚡ beta", "⭐ gama", "❤️ delta", "𠀀 épsilon"];
out.nomes = nomes.map((t) => {
  const r = m.tabBand({ sessions: [sess({ title: `pink - ${t}`, cwd: "C:/x/y" }), sess({})], active: 0, width: 60, rows: 2 });
  const novo = r.hits.find((h) => h.action === "new");
  return { raw: r.lines[0], novoFrom: novo ? novo.from : null, clicaNoMais: novo ? m.hitAt(r.hits, novo.from, 0) : null, antesDoMais: novo ? m.hitAt(r.hits, novo.from - 1, 0) : null };
});
const oito = (i) => sess({ attention: i === 0 });
const direita = (i) => sess({ attention: i === 7 });
const cinco = Array.from({ length: 8 }, (_, i) => sess({}));
out.contEsq = m.tabBand({ sessions: Array.from({ length: 8 }, (_, i) => oito(i)), active: 5, width: 40, rows: 2 }).lines[0];
out.contDir = m.tabBand({ sessions: Array.from({ length: 8 }, (_, i) => direita(i)), active: 2, width: 40, rows: 2 }).lines[0];
out.contNenhuma = m.tabBand({ sessions: cinco, active: 5, width: 40, rows: 2 }).lines[0];
console.log(JSON.stringify(out));
"""

CSI = re.compile(r"\x1b\[([0-9;?]*)m")


def sgr_antes(raw: str, marca: str) -> str:
    """O último SGR aplicado antes da primeira ocorrência de `marca` (a cor do texto que vem a seguir)."""
    i = raw.index(marca)
    ultimos = CSI.findall(raw[:i])
    return ultimos[-1] if ultimos else ""


def cor(sgr: str, camada: str) -> tuple[int, int, int] | None:
    m = re.search(rf"{camada};2;(\d+);(\d+);(\d+)", sgr)
    return tuple(int(v) for v in m.groups()) if m else None


def luminancia(rgb: tuple[int, int, int]) -> float:
    def canal(c: int) -> float:
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (canal(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contraste(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    la, lb = sorted((luminancia(a), luminancia(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def visivel(raw: str) -> str:
    return CSI.sub("", raw)


def largura(texto: str) -> int:
    """Colunas de terminal pela East Asian Width, com ❤️ (VS16) contando como emoji de 2 colunas."""
    total = 0
    chars = list(texto)
    for i, ch in enumerate(chars):
        if ch == "\uFE0F":
            continue
        eaw = unicodedata.east_asian_width(ch)
        largo = eaw in ("W", "F") or (i + 1 < len(chars) and chars[i + 1] == "\uFE0F")
        total += 2 if largo else 1
    return total


@pytest.fixture(scope="module")
def faixa() -> dict:
    node = subprocess.run(["node", "--input-type=module", "-e", DRIVER, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert node.returncode == 0, node.stderr[-600:]
    return json.loads(node.stdout.strip().splitlines()[-1])


def test_espera_no_claro_tem_contraste_de_4_5_no_branco(faixa: dict) -> None:
    fg = cor(sgr_antes(faixa["waitLight"], "Sessão 1"), "38")
    assert fg is not None, faixa["waitLight"]
    assert contraste(fg, (255, 255, 255)) >= 4.5, (fg, contraste(fg, (255, 255, 255)))


def test_terminado_no_claro_tem_contraste_de_4_5_com_texto_preto(faixa: dict) -> None:
    bg = cor(sgr_antes(faixa["doneLight"], "Sessão 1"), "48")
    assert bg == (255, 236, 190), faixa["doneLight"]
    assert contraste((0, 0, 0), bg) >= 4.5, contraste((0, 0, 0), bg)


def test_x_no_claro_tem_contraste_de_4_5(faixa: dict) -> None:
    sgr = sgr_antes(faixa["closeLight"], "×")
    fg, bg = cor(sgr, "38"), cor(sgr, "48")
    assert fg == (24, 16, 20) and bg is not None, sgr
    assert contraste(fg, bg) >= 4.5, (fg, bg, contraste(fg, bg))


def test_x_no_escuro_tem_contraste_de_3(faixa: dict) -> None:
    sgr = sgr_antes(faixa["closeDark"], "×")
    fg, bg = cor(sgr, "38"), cor(sgr, "48")
    assert fg is not None and bg is not None, sgr
    assert contraste(fg, bg) >= 3, (fg, bg, contraste(fg, bg))


def test_escuro_mantem_as_cores_de_antes(faixa: dict) -> None:
    assert sgr_antes(faixa["waitDark"], "Sessão 1") == "1;38;2;240;196;135"
    assert sgr_antes(faixa["doneDark"], "Sessão 1") == "48;2;92;66;24;1"


@pytest.mark.parametrize("indice", range(5), ids=["check", "bolt", "star", "heart", "cjk-b"])
def test_largura_de_emoji_e_cjk_bate_com_o_terminal(faixa: dict, indice: int) -> None:
    caso = faixa["nomes"][indice]
    texto = visivel(caso["raw"])
    assert largura(texto) == 60, (largura(texto), texto)
    assert caso["novoFrom"] is not None, caso


@pytest.mark.parametrize("indice", range(5), ids=["check", "bolt", "star", "heart", "cjk-b"])
def test_clique_depois_do_nome_largo_abre_nova_sessao(faixa: dict, indice: int) -> None:
    caso = faixa["nomes"][indice]
    texto = visivel(caso["raw"])
    coluna_do_mais = largura(texto[: texto.index("+")])  # 0-based, pela mesma regra de largura do terminal
    assert caso["novoFrom"] == coluna_do_mais, (caso["novoFrom"], coluna_do_mais, texto)
    assert caso["clicaNoMais"] == "new", caso
    assert caso.get("antesDoMais") != "new", caso  # sem ação antes do + (a chave some no JSON quando não há ação)


def test_contador_esquerdo_pinta_so_com_aba_esperando_a_esquerda(faixa: dict) -> None:
    raw = faixa["contEsq"]
    assert "‹" in raw and "›" in raw, raw
    assert cor(sgr_antes(raw, "‹"), "38") == (240, 196, 135)  # espera escondida à esquerda: âmbar
    assert sgr_antes(raw, "›") == "2"  # nada esperando à direita


def test_contador_direito_pinta_so_com_aba_esperando_a_direita(faixa: dict) -> None:
    raw = faixa["contDir"]
    assert "‹" in raw and "›" in raw, raw
    assert sgr_antes(raw, "‹") == "2"  # nada esperando à esquerda
    assert cor(sgr_antes(raw, "›"), "38") == (240, 196, 135)


def test_sem_espera_escondida_os_contadores_ficam_cinza(faixa: dict) -> None:
    raw = faixa["contNenhuma"]
    assert "‹" in raw and "›" in raw, raw
    assert sgr_antes(raw, "‹") == "2" and sgr_antes(raw, "›") == "2"
