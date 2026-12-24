"""Autorrecuperação do mux (Pink 1.0.42): UNCAUGHT_EXIT=70 reabre, supervise reabre sem a mensagem inicial e para no 4º
em 10 min, o mux reabre a si mesmo com PINK_MUX_SUPERVISED=1, e a troca "uncaught-exit-code" aplica uma vez no pacote.
Fatos de tests/mux_recover_driver.mjs (node). Nada roda o mux de verdade: o driver importa mux/pink.mjs sem entrar nele.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "mux_recover_driver.mjs"
MUX = ROOT / "mux" / "pink.mjs"
CHUNK = ROOT / "out" / "work" / "package" / "dist" / "bundle" / "chunks" / "chunk-MM3LKT73.js"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(MUX)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# 1. crashRestarts
def test_codigo_70_conta_como_queda(facts: dict) -> None:
    assert facts["uncaught"] == 70 and facts["c70"] == 1


def test_codigo_1_e_0_nao_reabrem(facts: dict) -> None:
    assert facts["c1"] is None and facts["c0"] is None


def test_ntstatus_de_falha_reabre_mas_ctrl_c_nao(facts: dict) -> None:
    assert facts["cAccess"] == 1  # 0xC0000005
    assert facts["cBreak"] == 1  # 0x80000003
    assert facts["cCtrlC"] is None  # 0xC000013A


def test_sinal_de_falha_reabre(facts: dict) -> None:
    assert facts["cSignal"] == 1


def test_limite_de_3_em_10_minutos(facts: dict) -> None:
    assert facts["limitFull"] is None  # três recentes: a quarta queda não reabre
    assert facts["limitOld"] == 1  # quedas com mais de 10 min não contam


# 2. supervise
def test_supervise_para_no_quarto_e_devolve_o_status(facts: dict) -> None:
    assert facts["superviseStatus"] == 70
    assert facts["superviseCalls"] == 4  # a primeira e três reaberturas
    assert facts["superviseLogs"] == 3


def test_reabertura_sem_a_mensagem_inicial_e_mantem_o_modelo(facts: dict) -> None:
    assert facts["superviseFirst"] == ["--model", "modelo-x", "faça o login"]
    assert facts["superviseRestartArgs"] == ["--model", "modelo-x"]


def test_log_diz_a_causa_e_a_contagem(facts: dict) -> None:
    assert facts["superviseLogText"] == "mux caiu (código 70) e foi reaberto · 1/3 em 10 min"


def test_saidas_0_e_1_voltam_direto_sem_log(facts: dict) -> None:
    assert (facts["zero"], facts["zeroCalls"], facts["zeroLogs"]) == (0, 1, 0)
    assert (facts["one"], facts["oneCalls"], facts["oneLogs"]) == (1, 1, 0)


def test_queda_seguida_de_saida_limpa_reabre_uma_vez(facts: dict) -> None:
    assert (facts["recoverThenZero"], facts["recoverCalls"], facts["recoverLogs"]) == (0, 2, 1)


def test_quedas_espacadas_nao_formam_laco(facts: dict) -> None:
    assert facts["spacedStatus"] == 0 and facts["spacedCalls"] == 5


# 3. o mux reabre a si mesmo (checagem no fonte, como o relançamento de node)
def test_fim_do_arquivo_reabre_com_supervisao_e_roda_direto_com_a_marca() -> None:
    source = MUX.read_text(encoding="utf-8")
    assert 'process.env.PINK_MUX_SUPERVISED !== "1" && wantsMux(' in source
    assert 'supervised ? { PINK_MUX_SUPERVISED: "1", PINK_SAIR_MARCA:' in source
    assert "const status = supervised ? supervise(" in source
    assert "else if (invoked) await main();" in source


# 4. troca "uncaught-exit-code" no pacote construído
def test_troca_uncaught_exit_code_aplica_uma_vez() -> None:
    if not CHUNK.is_file():
        pytest.skip("pacote construído não encontrado (rode build_pink.py)")
    text = CHUNK.read_text(encoding="utf-8")
    assert text.count('process.exit(process.env.PINK_MUX_CHILD==="1"?70:1)}async checkShutdownRequested(){') == 1
    assert "process.exit(1)}async checkShutdownRequested(){" not in text
