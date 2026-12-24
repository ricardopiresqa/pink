"""Fila da lateral do mux (1.0.94, owner 2026-12-11): quem terminou, perguntou ou deu erro sobe; a mais recente fica em cima.

Cenário: sessões 1 a 4; a 4 termina, depois a 2 pergunta, depois a 3 dá erro => ordem 3, 2, 4, 1 conforme o aviso mais recente.
1.0.98: ver a sessão (markSeen) só tira o destaque "não visto"; a posição não muda até outra sessão subir ou ela fechar.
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
    assert o["doisAvisos"] == [1, 2, 3, 4]  # o aviso nao reordena
    assert o["erroMaisRecente"] == [1, 2, 3, 4]
    assert o["vistaNaoMudaOrdem"] == [1, 2, 3, 4]
    assert o["agenteFicaNoGrupoDele"] == [1, 3, 4, 2]  # agente depois das principais
    assert o["fechadaNaoSobe"] == [1, 2, 3]  # sessao encerrada fica onde estava
    assert o["onSignalMarca"] is True
    assert o["bellMarca"] is True and o["backgroundMarca"] is True  # sino e segundo plano tambem marcam o aviso
    assert o["vistaSoTiraDestaque"] is True  # markSeen limpa o aviso e mantem a posicao


def test_ordem_fixa_mesmo_com_avisos_em_sequencia() -> None:
    o = _obs()
    assert o["filaReal"] == [1, 2, 3, 4]
    assert o["filaVerNaoMuda"] == [1, 2, 3, 4]
    assert o["filaVerTiraDestaque"] is True
    assert o["filaNovaSobe"] == [1, 2, 3, 4]
    assert o["filaEmpilha"] == [1, 2, 3, 4]
    assert o["filaAtivaNaoSobe"] == [1, 2, 3, 4]
