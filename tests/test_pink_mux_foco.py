"""Foco da janela no mux (mux/pink.mjs): ?1004 liga e desliga, CSI I/O troca a sessão ativa e não vira texto.

Cenários (Gherkin):

Funcionalidade: foco da janela no mux

  Cenário: CSI I e CSI O não viram texto
    Dado uma leitura do terminal com CSI I ou CSI O no meio
    Quando o mux trata a entrada
    Então a sequência é tirada antes do parseKeys, e o parseKeys sozinho a encaminharia como texto

  Cenário: o leitor da sessão reconhece cada sequência e devolve o resto limpo
    Quando a sessão lê CSI I, CSI O ou texto comum
    Então o foco é True, False ou desconhecido, e o resto não tem a sequência

  Cenário: o mux liga ?1004 ao abrir e desliga na saída
    Dado o mux iniciando e encerrando
    Então FOCUS_ON é escrito na abertura e FOCUS_OFF no encerramento e na saída do processo

  Cenário: trocar de sessão manda CSI O para a anterior e CSI I para a nova
    Dado a janela com foco
    Quando a pessoa troca de sessão
    Então a anterior recebe CSI O e a nova recebe CSI I

Fatos de mux/pink.mjs (fonte) e de tests/mux_foco_driver.mjs (node). O handle() e o main() não são exportados,
então a ordem do filtro e o ciclo de ?1004 são checados no fonte, como em test_mux_agentes.py.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "mux_foco_driver.mjs"
MUX_SRC = (ROOT / "mux" / "pink.mjs").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_sem_filtro_o_parsekeys_encaminharia_csi_como_texto(facts: dict) -> None:
    # prova de que o filtro no handle() é necessário
    assert facts["parseIn"] == [{"forward": "\x1b[I"}]
    assert facts["parseOut"] == [{"forward": "\x1b[O"}]
    assert facts["parseMid"] == [{"forward": "a\x1b[Ob"}]


def test_handle_tira_o_foco_antes_do_parsekeys_no_fonte() -> None:
    start = MUX_SRC.index("const handle = (data) =>")
    filtro = MUX_SRC.index("data.includes(FOCUS_IN) || data.includes(FOCUS_OUT)", start)
    parse = MUX_SRC.index("const parts = parseKeys(data, keys)", start)
    assert start < filtro < parse
    assert 'data = data.split(FOCUS_IN).join("").split(FOCUS_OUT).join("");' in MUX_SRC


def test_leitor_da_sessao_reconhece_cada_sequencia(facts: dict) -> None:
    assert facts["readIn"] == {"focus": True, "rest": ""}
    assert facts["readOut"] == {"focus": False, "rest": ""}
    assert facts["readLast"] == {"focus": False, "rest": ""}
    assert facts["readPlain"] == {"focus": None, "rest": "abc"}
    assert facts["readMixed"] == {"focus": True, "rest": "xy"}


def test_constantes_de_foco_do_mux() -> None:
    assert 'FOCUS_ON = "\\x1b[?1004h"' in MUX_SRC and 'FOCUS_OFF = "\\x1b[?1004l"' in MUX_SRC
    assert 'FOCUS_IN = "\\x1b[I"' in MUX_SRC and 'FOCUS_OUT = "\\x1b[O"' in MUX_SRC


def test_liga_na_abertura_e_desliga_na_saida_no_fonte() -> None:
    assert "${MOUSE_ON}${FOCUS_ON}" in MUX_SRC  # abertura
    assert MUX_SRC.count("${FOCUS_OFF}") >= 2  # finish e o exit do processo
    assert 'process.on("exit", () => finished || out.write(`${MOUSE_OFF}${FOCUS_OFF}' in MUX_SRC


def test_troca_de_sessao_manda_csi_o_e_csi_i_no_fonte() -> None:
    assert "const sendFocus = (session, on) =>" in MUX_SRC
    assert "sendFocus(before, false)" in MUX_SRC
    assert "if (outerFocus) sendFocus(sessions[active], true)" in MUX_SRC
    assert "let outerFocus = true" in MUX_SRC
