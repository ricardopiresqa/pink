"""hasMessages(ctx) (extensions/pink-ui.ts): decide se a UI abre na tela inicial.

Sessões falsas via tests/hasmessages_driver.mjs (node). A UI inteira (install) não é dirigida aqui.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UI_FILE = ROOT / "extensions" / "pink-ui.ts"
DRIVER = ROOT / "tests" / "hasmessages_driver.mjs"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(UI_FILE)], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-400:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_sessao_vazia_nao_tem_mensagens(facts: dict) -> None:
    assert facts["empty"] is False


def test_so_modelo_ou_outra_custom_message_nao_contam(facts: dict) -> None:
    assert facts["onlyModel"] is False
    assert facts["otherCustom"] is False


def test_pedido_do_agente_conta(facts: dict) -> None:
    assert facts["pedido"] is True


def test_message_conta(facts: dict) -> None:
    assert facts["message"] is True


def test_erro_ao_ler_as_entradas_devolve_false(facts: dict) -> None:
    assert facts["getEntriesThrows"] is False


def test_entrada_pink_agente_sozinha_conta(facts: dict) -> None:
    # o pedido diz que customType "pink-agente" também conta; hoje isAsk só reconhece "pink-agente-pedido" (defeito de produto)
    assert facts["pinkAgenteOnly"] is True
