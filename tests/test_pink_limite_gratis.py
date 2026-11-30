"""Limite grátis do opencode (Pink, card 1dfwh7kh4bu): o erro provider.free-limit gravado no banco do opencode (ou o aviso
curto no texto) troca para a reserva; erro antigo, texto longo que cita "rate limit" e limite sem reserva não trocam.

Fatos de tests/limite_driver.mjs (node): node:sqlite falso em pasta temporária (XDG_DATA_HOME), servidor ACP falso
(tests/fake_acp.mjs). PINK_CODING_AGENT_DIR isolado. Não chama o opencode nem a rede.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "limite_driver.mjs"


@pytest.fixture(scope="module")
def limite() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD", "FAKE_ACP_BAD", "FAKE_ACP_LIMIT", "FAKE_ACP_TEXT", "FAKE_ACP_TEXT_MODEL", "FAKE_ACP_DB", "XDG_DATA_HOME")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=240,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# limitError: banco, janela de tempo e texto
def test_erro_fresco_no_banco_vira_o_aviso_do_provedor(limite: dict) -> None:
    assert limite["u1"] == "Free usage limit reached"


def test_erro_antigo_antes_da_tentativa_nao_troca(limite: dict) -> None:
    assert limite["u2"] is None


def test_texto_longo_citando_rate_limit_nao_e_aviso(limite: dict) -> None:
    assert limite["u3"] is None


def test_texto_curto_com_o_aviso_e_o_proprio_aviso(limite: dict) -> None:
    assert limite["u4"] == "Free usage limit reached"


# cadeia do runExternal
def test_limite_no_banco_troca_para_a_reserva_e_avisa(limite: dict) -> None:
    c = limite["c1"]
    assert c["stopReason"] == "stop" and c["model"] == "opencode/big-pickle"
    assert c["agentModel"] == "opencode/big-pickle"
    assert c["notice"] is True
    assert c["answer"] is True


def test_aviso_curto_no_texto_troca_para_a_reserva(limite: dict) -> None:
    c = limite["c2"]
    assert c["stopReason"] == "stop" and c["model"] == "opencode/big-pickle"
    assert c["agentModel"] == "opencode/big-pickle"


def test_texto_longo_com_rate_limit_nao_troca(limite: dict) -> None:
    c = limite["c3"]
    assert c["stopReason"] == "stop" and c["model"] == "opencode/falso-longo"
    assert c["agentModel"] == "opencode/falso-longo"


def test_limite_sem_reserva_fica_como_erro_e_o_modelo_nao_muda(limite: dict) -> None:
    c = limite["c4"]
    assert c["stopReason"] == "error" and c["hasLimitError"] is True
    assert c["agentModel"] == "opencode/falso-free"


# checagem de fonte: o membro do líder usa resume local só para o id da sessão
def test_runExternal_verifica_o_texto_para_todos_e_o_banco_so_no_opencode() -> None:
    # owner 2026-11-29: o texto de limite vale para qualquer agente externo; o banco do opencode só para o opencode
    src = (ROOT / "extensions" / "pink-external-agents.ts").read_text(encoding="utf-8")
    assert 'const opencode = /opencode/i.test(agent.command ?? "");' in src
    assert 'const limit = result.stopReason !== "error" ? await limitError(result, opencode ? probe.id : undefined, since) : undefined;' in src
