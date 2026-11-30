"""Reabertura automática do mux (Pink, card 1dfwh7kh4bu): supervise chama run(args, crashed); só a reabertura após queda leva
crashed=true, o run real põe PINK_MUX_CRASHED=1 nesse caso, e a restauração das sessões salvas só passa PINK_CRASH_REOPEN
quando PINK_MUX_CRASHED=1.

Fatos de tests/supervise_driver.mjs (node): run falso e relógio controlado, PINK_CODING_AGENT_DIR numa pasta temporária.
A restauração dentro de main() não roda isolada: essa parte é checagem de fonte, marcada como tal.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "supervise_driver.mjs"
MUX_SRC = (ROOT / "mux" / "pink.mjs").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def sup() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_MUX_CRASHED", "PINK_CRASH_REOPEN", "PINK_MUX_CHILD", "PINK_OPEN_AGENT")}
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_queda_seguida_de_saida_limpa_recebe_crashed_false_e_depois_true(sup: dict) -> None:
    assert sup["crashThenOk"]["crashed"] == [False, True]
    assert sup["crashThenOk"]["result"] == 0


def test_a_reabertura_leva_as_sessoes_salvas(sup: dict) -> None:
    assert sup["crashThenOk"]["secondArgs"] == ["--um"]


def test_sem_queda_nunca_recebe_crashed_true(sup: dict) -> None:
    assert sup["noCrash"] == {"result": 0, "crashed": [False]}


def test_saida_comum_nao_e_queda_e_nao_reabre(sup: dict) -> None:
    assert sup["plainExit"] == {"result": 1, "crashed": [False]}


def test_depois_de_tres_quedas_em_dez_minutos_para_de_reabrir(sup: dict) -> None:
    # a 1ª chamada é false; as três reaberturas são true; a quarta queda devolve o código sem reabrir
    assert sup["limit"]["crashed"] == [False, True, True, True]
    assert sup["limit"]["result"] == 0xC0000005


def test_o_teste_usa_pasta_temporaria_e_nao_a_real(sup: dict) -> None:
    pasta = os.path.normcase(os.path.abspath(sup["envDir"]))
    real = os.path.normcase(os.path.abspath(os.path.join(os.path.expanduser("~"), ".pink")))
    assert not pasta.startswith(real)


# checagem de fonte: o run real põe a env só na reabertura, e a restauração só a usa com PINK_MUX_CRASHED=1
def test_run_real_so_passa_a_env_na_reabertura_depois_de_queda() -> None:
    assert 'env: crashed ? { ...env, PINK_MUX_CRASHED: "1" } : env }' in MUX_SRC


def test_restauracao_passa_crash_reopen_so_com_pink_mux_crashed() -> None:
    assert 'open([...argv, "--session", item.file], item.cwd, item.file, process.env.PINK_MUX_CRASHED === "1" ? { PINK_CRASH_REOPEN: "1" } : undefined);' in MUX_SRC
