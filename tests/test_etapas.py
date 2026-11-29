"""Rastro de etapas do Pink (extensions/pink-ui.ts): stageOf, pushStage e stageLines.

Os fatos saem do tests/etapas_driver.mjs (node, sem o runtime do Pi). Não há efeito em disco.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UI_FILE = ROOT / "extensions" / "pink-ui.ts"
DRIVER = ROOT / "tests" / "etapas_driver.mjs"
ESC_COLOR = re.compile(r"\x1b\[[0-9;]*m")
RGB = "38;2;"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(UI_FILE)], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-400:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# -- stageOf
@pytest.mark.parametrize(("tool", "key", "detail"), [
    ("grep", "map", "TODO"),
    ("find", "map", "src"),
    ("ls", "map", "src"),
    ("read", "investigate", "app.py"),
    ("edit", "build", "a.ts"),
    ("write", "build", "b.ts"),
    ("bashTest", "validate", "npm test"),
    ("bashPytest", "validate", "pytest -q"),
    ("bashGit", "command", "git status"),
    ("unknown", "investigate", "ferramenta_x"),
])
def test_stage_of(facts: dict, tool: str, key: str, detail: str) -> None:
    got = facts["stageOf"][tool]
    assert got["key"] == key
    assert got["detail"] == detail


def test_read_mostra_so_o_nome_do_arquivo(facts: dict) -> None:
    assert facts["stageOf"]["read"]["detail"] == "app.py"
    assert "\\" not in facts["stageOf"]["read"]["detail"]


# -- pushStage
def test_mesma_etapa_seguida_nao_cria_linha_troca_detalhe_e_soma(facts: dict) -> None:
    assert facts["sameStage"]["lines"] == 1
    assert facts["sameStage"]["detail"] == "c"
    assert facts["sameStage"]["count"] == 3


def test_limite_de_seis_linhas(facts: dict) -> None:
    assert facts["limitLines"] == 6
    assert facts["limitLast"] == "investigate"


# -- stageLines
def _icon(line: str) -> str:
    return line.strip().split(" ")[0]


def test_so_a_ultima_linha_anima(facts: dict) -> None:
    first, second = facts["animNow1"], facts["animNow2"]
    assert _icon(second[-1]) != _icon(first[-1])  # o ícone da última muda com now
    for line in first[:-1]:
        assert "✓" in line


def test_anteriores_mostram_check(facts: dict) -> None:
    for line in facts["animNow1"][:-1]:
        assert line.lstrip().startswith("✓")
    assert not facts["animNow1"][-1].lstrip().startswith("✓")


def test_icone_parado_com_still(facts: dict) -> None:
    assert _icon(facts["stillNow1"][-1]) == _icon(facts["stillNow2"][-1])


def test_ícone_parado_com_reduced_motion(facts: dict) -> None:
    assert facts["reducedEnv"]["same"] is True


def test_no_color_nenhuma_linha_leva_cor_das_etapas(facts: dict) -> None:
    for line in facts["noColor"]:
        assert RGB not in line, line


def test_nenhuma_linha_passa_da_largura(facts: dict) -> None:
    assert facts["widths"], "sem linhas"
    assert all(width <= facts["width"] for width in facts["widths"]), facts["widths"]
