"""Fila da lateral do mux (1.0.94, owner 2026-12-11): quem terminou, perguntou ou deu erro sobe; a mais recente fica em cima.

Cenário: sessões 1 a 4; a 4 termina, depois a 2 pergunta, depois a 3 dá erro => ordem 3, 2, 4, 1 conforme o aviso mais recente.
"""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _obs() -> dict:
    run = subprocess.run(["node", str(ROOT / "tests" / "fila_lateral_driver.mjs"), str(ROOT)], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr[-800:]
    return json.loads(run.stdout.strip().splitlines()[-1])


def test_fila_da_lateral() -> None:
    o = _obs()
    assert o["semAviso"] == [1, 2, 3, 4]
    assert o["doisAvisos"] == [4, 2, 1, 3]
    assert o["erroMaisRecente"] == [3, 4, 2, 1]
    assert o["vistaVoltaAoLugar"] == [4, 1, 2, 3]
    assert o["agenteFicaNoGrupoDele"] == [4, 1, 3, 2]
    assert o["fechadaNaoSobe"] == [1, 2, 3]  # sessão encerrada fica onde estava
    assert o["onSignalMarca"] is True
    assert o["bellMarca"] is True and o["backgroundMarca"] is True  # todo caminho que põe attention grava surfaced\n    assert o["vistaLimpaAviso"] is True  # ver a sessão limpa o aviso e a posição no topo
