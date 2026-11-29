"""Logo com degradê, barra de baixo com o modelo e etapa com falha (extensions/pink-ui.ts).

Os fatos saem do tests/layout_driver.mjs. A variável NO_COLOR do ambiente é tirada do processo node,
exceto no caso que a testa de propósito.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UI_FILE = ROOT / "extensions" / "pink-ui.ts"
DRIVER = ROOT / "tests" / "layout_driver.mjs"
ESC = re.compile(r"\x1b\[[0-9;]*m")


def _facts(no_color: bool) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k != "NO_COLOR"}
    if no_color:
        env["NO_COLOR"] = "1"
    done = subprocess.run([node, str(DRIVER), str(UI_FILE)], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL, env=env)
    assert done.returncode == 0, done.stderr[-400:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def colored() -> dict:
    return _facts(no_color=False)


@pytest.fixture(scope="module")
def mono() -> dict:
    return _facts(no_color=True)


# -- logo com degradê
def _distinct_colors(text: str) -> set[str]:
    return set(re.findall(r"38;2;\d+;\d+;\d+", text))


def test_logo_sem_no_color_tem_mais_de_cinco_cores(colored: dict) -> None:
    assert colored["noColorSet"] is False
    assert len(_distinct_colors(colored["logoPlain"])) > 5


def test_sweep_muda_a_saida_e_mantem_o_texto_visivel(colored: dict) -> None:
    assert colored["logoSweep"] != colored["logoPlain"]
    assert ESC.sub("", colored["logoSweep"]) == ESC.sub("", colored["logoPlain"])
    assert colored["logoVisibleSweep"] == colored["logoVisiblePlain"]


def test_sem_no_color_nao_ha_cor_rgb_no_logo(mono: dict) -> None:
    assert mono["noColorSet"] is True
    assert "38;2" not in mono["logoPlain"] and "38;2" not in mono["logoSweep"]


# -- bottomBar com o modelo
def test_bottom_bar_mostra_build_e_modelo_em_90_colunas(colored: dict) -> None:
    line = colored["bottom90"]
    assert "BUILD" in line and "●" in line


def test_bottom_bar_nao_mostra_modelo_em_80_colunas(colored: dict) -> None:
    line = colored["bottom80"]
    assert "BUILD" not in line and "●" not in line


# -- etapa com falha
def test_etapa_com_falha_aparece_com_x_nas_passadas_done(colored: dict) -> None:
    lines = colored["failDone"]
    assert lines[0].lstrip().startswith("✗"), lines
    assert lines[1].lstrip().startswith("✓"), lines  # a última (fechada) segue ✓ no fim


def test_etapa_com_falha_aparece_com_x_nas_passadas_em_andamento(colored: dict) -> None:
    lines = colored["failRunning"]
    assert lines[0].lstrip().startswith("✗"), lines
