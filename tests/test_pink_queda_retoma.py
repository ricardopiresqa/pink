"""Retomada depois de queda (Pink, card 1dfwh7kh4bu): o mux reabre a sessão que caiu com PINK_CRASH_REOPEN=1, e o
session_start retoma o pedido cortado (com agente: send auto; sem agente: sendUserMessage). Positivos, negativos (turno
concluído, abortado pela pessoa, outro agente, sem a env) e a env que não vaza para a abertura seguinte.

Fatos de tests/queda_driver.mjs (node), que roda as fontes extensions/pink-agente.ts com agente, ctx e ui falsos e
PINK_CODING_AGENT_DIR numa pasta temporária. Não roda agente de verdade.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "queda_driver.mjs"
MUX_SRC = (ROOT / "mux" / "pink.mjs").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def queda() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_CRASH_REOPEN", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# mux: a reabertura leva a env (e só ela)
def test_mux_reabre_a_sessao_que_caiu_com_a_env() -> None:
    assert 'open([...laterArgs(argv), "--session", session.file], session.cwd, session.file, { PINK_CRASH_REOPEN: "1" });' in MUX_SRC


# funções puras
def test_pedido_cortado_do_agente_e_devolvido(queda: dict) -> None:
    assert queda["askCut"] == "faça X"


def test_pedido_com_resposta_depois_nao_e_cortado(queda: dict) -> None:
    assert queda.get("askDone") is None  # undefined some no JSON: .get


def test_pedido_de_outro_agente_nao_conta(queda: dict) -> None:
    assert queda.get("askOtherAgent") is None  # undefined some no JSON: .get


def test_sessao_sem_pedido_nao_tem_o_que_retomar(queda: dict) -> None:
    assert queda["askEmpty"] is None


def test_nativo_cortado_em_mensagem_do_usuario_resultado_ou_pedido_de_ferramenta(queda: dict) -> None:
    assert queda["nativeCut"] == "faça Y"
    assert queda["nativeTool"] == "faça Y"
    assert queda["nativeToolUse"] == "faça Y"


def test_nativo_concluido_ou_abortado_pela_pessoa_nao_e_retomado(queda: dict) -> None:
    assert queda["nativeDone"] is None
    assert queda["nativeAborted"] is None


def test_resumeText_de_queda_tem_a_frase_propria_e_o_pedido(queda: dict) -> None:
    assert queda["resumeCrashed"].startswith("O Pink caiu enquanto você trabalhava e reabriu esta sessão.")
    assert queda["resumeCrashed"].endswith("Pedido: faça X")
    assert queda["resumeCrashed"] != queda["resumePlain"]


# session_start com agente: aviso e um pedido de retomada (auto)
def test_queda_com_agente_avisa_e_manda_o_pedido_de_retomada(queda: dict) -> None:
    run = queda["posAgent"]["run"]
    assert queda["posAgent"]["notice"] is True
    assert run["agent"] == "codex"
    assert "Pedido atual:\nO Pink caiu enquanto você trabalhava" in run["text"]
    assert run["text"].endswith("Pedido: faça X")


# session_start sem agente: sendUserMessage com o pedido
def test_queda_sem_agente_manda_o_pedido_pelo_sendUserMessage(queda: dict) -> None:
    assert queda["posNative"]["notice"] is True
    assert len(queda["posNative"]["users"]) == 1
    assert queda["posNative"]["users"][0].endswith("Pedido: faça Y")


# negativos
def test_turno_concluido_nao_e_retomado(queda: dict) -> None:
    assert queda["negConcluded"]["runs"] == 0


def test_abortado_pela_pessoa_nao_e_retomado(queda: dict) -> None:
    assert queda["negAborted"] == {"users": 0, "runs": 0}


def test_pedido_de_outro_agente_nao_e_retomado_no_agente_ativo(queda: dict) -> None:
    assert queda["negOtherAgent"]["runs"] == 0


def test_sem_a_env_nao_ha_retomada(queda: dict) -> None:
    assert queda["negNoEnv"]["runs"] == 0


# a env é lida e apagada na abertura: não vaza para a seguinte
def test_a_env_some_depois_do_session_start(queda: dict) -> None:
    assert queda["posAgent"]["envLeft"] is None
    assert queda["noLeak"]["leftAfterFirst"] is None


def test_a_abertura_seguinte_sem_env_nao_repete_o_pedido(queda: dict) -> None:
    assert queda["noLeak"]["nextRuns"] == 0


# isolamento: a pasta do Pink é a temporária do teste
def test_o_teste_usa_pasta_temporaria_e_nao_a_real(queda: dict) -> None:
    pasta = os.path.normcase(os.path.abspath(queda["envDir"]))
    real = os.path.normcase(os.path.abspath(os.path.join(os.path.expanduser("~"), ".pink")))
    assert not pasta.startswith(real)
