"""Ressalvas da revisão do Pink (1.0.98): A2 closeKept encerra os subagentes de 2º plano; A4 isProof do /goal.

Driver: tests/ressalvas_driver.mjs (conexão falsa, sem processo real). A1 (resumeAfter no pink-agente.ts) não tem teste de
execução: o cenário exige o banco do opencode e o vigia de 3 min; fica verificado por leitura de código.
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "ressalvas_driver.mjs"


@pytest.fixture(scope="module")
def obs() -> dict:
    env = {**os.environ, "PINK_DEPS_DIR": os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")}
    env.pop("PINK_SUBAGENT", None)
    env.pop("PINK_MUX_CHILD", None)
    run = subprocess.run(["node", str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads([item for item in run.stdout.splitlines() if item.startswith("{")][-1])


def test_a2_fechar_com_conexao_viva_encerra_os_subagentes_de_segundo_plano_uma_vez(obs: dict) -> None:
    c = obs["closeKeptComConexao"]
    # a segunda chamada chama o end de novo, e é no-op (endPending zera as listas): o efeito sai uma vez só
    assert c["ends"] == 1 and c["endsDepois"] >= 1
    assert c["live"] is True and c["stdinEnded"] is True and c["killed"] is True


def test_a2_sem_conexao_viva_a_chamada_encerra_o_late(obs: dict) -> None:
    # 1.0.99: closeKept encerra o late mesmo sem conexão viva (cloud)
    assert obs["closeKeptSemConexao"]["ends"] == 1


def test_a2_sem_late_nao_quebra(obs: dict) -> None:
    assert obs["closeKeptSemLate"] == {"erro": False}


def test_a4_prova_real_passa_em_12_de_12_e_em_100_por_cento(obs: dict) -> None:
    assert obs["prova"]["dozeDoze"] is True and obs["prova"]["cem"] is True
    assert obs["prova"]["textoReal"] is True


def test_a4_placeholders_e_pontuacao_nao_sao_prova(obs: dict) -> None:
    p = obs["prova"]
    assert p["evidenciaEntreColchetes"] is True  # "[evidência]." rejeitado
    assert p["prova"] is True  # "<prova>" rejeitado
    assert p["reticencias"] is True and p["colcheteReticencias"] is True  # "..." e "[…]" rejeitados
    assert p["travessao"] is True and p["ponto"] is True  # "—" e "·" rejeitados
    assert p["semEvidencia"] is True
