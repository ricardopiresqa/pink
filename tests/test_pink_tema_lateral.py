"""Tema da lateral do mux (1.0.98): a sessão ativa manda as cores (OSC 9;pink-theme=...); sem tema ou com lixo, valem as constantes.

Sem PTY: tests/tema_lateral_driver.mjs usa um stdout falso com isTTY só para capturar o que pink-ui.ts emite.
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "tema_lateral_driver.mjs"


@pytest.fixture(scope="module")
def obs() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD")}
    run = subprocess.run(["node", str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads([item for item in run.stdout.splitlines() if item.startswith("{")][-1])


def test_tema_valido_vira_as_seis_cores_e_o_aparencia(obs: dict) -> None:
    assert obs["valido"] == {"accent": "ff6eb4", "muted": "a8a8b8", "border": "4a4a5c", "bg": "201e26", "error": "ff7878", "appearance": "dark"}


def test_lixo_hex_curto_cor_com_3_digitos_e_prefixo_errado_sao_ignorados(obs: dict) -> None:
    assert all(obs["lixo"])  # vazio, texto solto, faltando campo, 3 e 5 dígitos, '#', aparência ruim, campo a mais, 'g' fora do hex
    assert obs["indefinido"] is True


def test_sem_tema_valem_as_constantes(obs: dict) -> None:
    assert obs["paletaSemTema"] == {"pink": "38;2;255;110;180", "activeBg": "48;2;73;36;61", "cardBg": "48;2;32;30;38", "askBg": "48;2;104;30;76"}


def test_com_tema_as_cores_saem_do_tema_com_as_misturas_esperadas(obs: dict) -> None:
    assert obs["paletaTema"] == {"pink": "38;2;34;170;68", "activeBg": "48;2;21;68;43", "cardBg": "48;2;33;40;48", "askBg": "48;2;24;90;48"}


def test_sidebar_sem_palette_e_igual_a_com_a_palette_padrao(obs: dict) -> None:
    assert obs["padraoIgual"] is True
    assert obs["padraoTemConstantes"] is True


def test_sidebar_com_tema_pinta_com_as_cores_do_tema_e_nao_com_as_padroes(obs: dict) -> None:
    assert obs["temaTemCores"] is True
    assert obs["temaSemConstantes"] is True


def test_done_bg_e_fixo_mesmo_com_tema(obs: dict) -> None:
    assert obs["doneFixo"] is True  # o pisca de "terminou" é âmbar com qualquer tema
    assert obs["textoIgual"] is True  # o tema muda só a cor, não o texto


def test_o_que_pink_ui_emite_e_lido_pelo_mux(obs: dict) -> None:
    assert "installErro" not in obs, obs.get("installErro")
    assert obs["emitido"] == "pink-theme=22aa44,888888,333333,101820,ff0000,dark"
    assert obs["emitidoLido"] == {"accent": "22aa44", "muted": "888888", "border": "333333", "bg": "101820", "error": "ff0000", "appearance": "dark"}
    assert obs["emitidoPaleta"] == "38;2;34;170;68"


@pytest.mark.parametrize(("sufixo", "indice", "sgr"), [
    (",5", 5, "35"), (",13", 13, "95"), (",200", 200, "38;5;200"),
    ("", None, "38;2;34;170;68"), (",0", 0, "30"), (",255", 255, "38;5;255"),
])
def test_indice_do_sinal_define_a_cor_da_lateral(tmp_path, sufixo, indice, sgr):
    """Dado um sinal de tema; quando o mux o lê; então usa o índice ou RGB na lateral."""
    script = """
import { pathToFileURL } from 'node:url';
const mux = await import(pathToFileURL(process.argv[2]).href);
const theme = mux.themeSignal('pink-theme=22aa44,888888,333333,101820,ff0000,dark' + process.argv[3]);
console.log(JSON.stringify({index: theme.index ?? null, pink: mux.sidebarPalette(theme).pink}));
"""
    run = subprocess.run(["node", "--input-type=module", "-e", script, "driver", str(ROOT / "mux" / "pink.mjs"), sufixo],
                         cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", timeout=30, check=True)
    assert json.loads(run.stdout) == {"index": indice, "pink": sgr}


def test_indice_256_e_rejeitado(tmp_path):
    """Dado índice 256; quando o mux lê o sinal; então rejeita o tema inteiro."""
    script = """
import { pathToFileURL } from 'node:url';
const {themeSignal} = await import(pathToFileURL(process.argv[2]).href);
console.log(JSON.stringify(themeSignal('pink-theme=22aa44,888888,333333,101820,ff0000,dark,256') === undefined));
"""
    run = subprocess.run(["node", "--input-type=module", "-e", script, "driver", str(ROOT / "mux" / "pink.mjs")],
                         cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", timeout=30, check=True)
    assert json.loads(run.stdout) is True
