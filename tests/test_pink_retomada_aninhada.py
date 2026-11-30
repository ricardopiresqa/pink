"""Retomada não embrulha a anterior (Pink, card 1dfwh7kh4bu, owner 2026-11-29): originalAsk e resumeText.

Fatos de tests/retomada_driver.mjs (node): fontes de extensions/pink-agente.ts, sem sessão nem rede.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "retomada_driver.mjs"


@pytest.fixture(scope="module")
def ret() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_pedido_simples_nao_muda(ret: dict) -> None:
    assert ret["simples"] == "faça X"


def test_uma_retomada_volta_ao_pedido_original(ret: dict) -> None:
    assert ret["umaQueda"] == "faça X"


def test_retomada_de_retomada_tem_um_pedido_so(ret: dict) -> None:
    assert ret["umaQuedaPedidos"] == 1


def test_tres_retomadas_aninhadas_voltam_ao_sim(ret: dict) -> None:
    assert ret["aninhadaOriginal"] == "sim"


def test_trava_sobre_retomada_volta_ao_pedido(ret: dict) -> None:
    assert ret["aninhadaTrava"] == "sim"


def test_resumeText_sobre_texto_retomado_tem_exatamente_um_pedido(ret: dict) -> None:
    assert ret["aninhadaPedidos"] == 1
    assert ret["aninhadaFim"] is True
    assert ret["aninhadaEspaco"] == 1
