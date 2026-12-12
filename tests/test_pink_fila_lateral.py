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
    assert o["doisAvisos"] == [4, 2, 1, 3]
    assert o["erroMaisRecente"] == [3, 4, 2, 1]
    assert o["vistaNaoMudaOrdem"] == [4, 2, 1, 3]  # ver a sessão 2 não a devolve ao lugar de antes
    assert o["agenteFicaNoGrupoDele"] == [4, 1, 3, 2]
    assert o["fechadaNaoSobe"] == [1, 2, 3]  # sessão encerrada fica onde estava
    assert o["onSignalMarca"] is True
    assert o["bellMarca"] is True and o["backgroundMarca"] is True  # todo caminho que põe attention grava surfaced
    assert o["vistaSoTiraDestaque"] is True  # markSeen limpa o aviso e mantém a posição


def test_fila_com_contador_real_ver_nao_muda_e_nova_conclusao_sobe_e_empilha() -> None:
    o = _obs()
    assert o["filaReal"] == [1, 3, 2, 4]  # 2 concluiu, depois 3, depois 1: a última em cima
    assert o["filaVerNaoMuda"] == [1, 3, 2, 4]  # markSeen na do topo: ordem idêntica
    assert o["filaVerTiraDestaque"] is True  # o destaque sai e a posição (surfaced) fica
    assert o["filaNovaSobe"] == [2, 1, 3, 4]  # outra sessão conclui de novo: sobe acima
    assert o["filaEmpilha"] == [3, 2, 1, 4]  # a seguinte empilha por cima das demais
    assert o["filaAtivaNaoSobe"] == [3, 2, 1, 4]  # sessão ativa que termina não sobe
