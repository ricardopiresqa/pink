"""Agentes com modelo opencode/… (Pink, card 1dfwh7kh4bu): asOpencode lê o modelo e a reserva do arquivo do agente e só
vale com o opencode no PATH; a cadeia do runExternal troca para a reserva quando o modelo falha, avisa, atualiza o modelo
do agente, e com a reserva também falhando devolve erro sem trocar o modelo.

Fatos de tests/reserva_opencode_driver.mjs (node), com servidor ACP falso (tests/fake_acp.mjs). Pasta temporária e
PINK_CODING_AGENT_DIR isolado. Não chama o opencode nem a rede.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "reserva_opencode_driver.mjs"


@pytest.fixture(scope="module")
def reserva() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD", "FAKE_ACP_BAD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# asOpencode
def test_com_opencode_no_path_vira_agente_acp_com_modelo_reserva_e_instrucoes(reserva: dict) -> None:
    got = reserva["comOpencode"]
    assert got["external"] == "acp" and got["args"] == ["acp"]
    assert got["model"] == "opencode/nao-existe-free"
    assert got["fallback"] == ["opencode/big-pickle", "anthropic/claude-haiku-4-5"]  # lido da linha fallback do arquivo
    assert got["instructions"] == "Responda só OK."
    assert got["command"] is True


def test_sem_opencode_no_path_nao_vira_agente_acp(reserva: dict) -> None:
    assert reserva["semOpencode"] is None


def test_modelo_que_nao_e_opencode_nao_passa_por_aqui(reserva: dict) -> None:
    assert reserva["modeloNaoOpencode"] is None


def test_agente_ja_externo_nao_passa_por_aqui(reserva: dict) -> None:
    assert reserva["jaExterno"] is None


def test_sem_linha_de_reserva_a_lista_fica_vazia(reserva: dict) -> None:
    assert reserva["semLinhaReserva"] == []


# cadeia do runExternal
def test_o_primeiro_falha_o_segundo_responde_com_aviso_e_o_modelo_do_agente_muda(reserva: dict) -> None:
    a = reserva["cadeiaA"]
    assert a["stopReason"] == "stop"
    assert a["model"] == "opencode/big-pickle"
    assert a["agentModel"] == "opencode/big-pickle"  # o que respondeu vira o modelo do agente
    assert a["agentFallback"] == []
    assert a["notice"] is True  # "opencode/falha falhou (...) → seguindo na reserva opencode/big-pickle."
    assert a["answer"] is True  # a resposta veio do big-pickle


def test_se_a_reserva_tambem_falha_a_resposta_e_erro_e_o_modelo_nao_muda(reserva: dict) -> None:
    b = reserva["cadeiaB"]
    assert b["stopReason"] == "error" and b["hasError"] is True
    assert b["agentModel"] == "opencode/falha"
    assert b["notice"] is True
