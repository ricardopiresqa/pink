"""Agente que trabalha aparece animado na lateral (Pink 1.0.42, card 1dfwh7kh4bu): o quadro de agentMark no lugar do
"●" para quem está em busy (nome sem diferenciar maiúsculas), equipe (◆) não anima, sem busy fica "●". rightColumn
monta o conjunto com os subagentes sem marca ou com "●"; ✓ e ✗ (DAG) não contam. Fatos de tests/busy_driver.mjs.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extensions"
DRIVER = ROOT / "tests" / "busy_driver.mjs"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(EXT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_sem_busy_todos_ficam_com_o_ponto(facts: dict) -> None:
    assert facts["idleDots"] == ["●", "●"]


def test_agente_em_busy_mostra_o_quadro_animado(facts: dict) -> None:
    assert facts["busyMarkNow0"] == facts["busyExpectedNow0"]
    assert facts["busyMarkNow125"] == facts["busyExpectedNow125"]
    assert facts["busyMarkNow0"] != facts["busyMarkNow125"]  # o quadro muda com o tempo


def test_outro_agente_sem_busy_segue_com_o_ponto(facts: dict) -> None:
    assert facts["busyOthersDot"] == "●"


def test_equipe_nao_anima(facts: dict) -> None:
    assert facts["teamDiamondWhenBusy"] == "◆" and facts["teamDiamondWhenBusyLater"] == "◆"


def test_coluna_conta_sem_marca_e_ponto_como_ocupado(facts: dict) -> None:
    assert facts["colDotBusy"] == "◜"  # sem marca: trabalhando (quadro animado)
    assert facts["colDotBusyWithMark"] == "◜"  # "●": trabalhando


def test_coluna_ignora_check_e_erro_do_dag(facts: dict) -> None:
    assert facts["colCheckNotBusy"] == "●"
    assert facts["colErrNotBusy"] == "●"


def test_nome_sem_diferenciar_maiusculas(facts: dict) -> None:
    assert facts["colCaseInsensitive"] == "◜"
