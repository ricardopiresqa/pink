"""Saída das ferramentas (⎿), moldura de pedido, profundidade de cor e agentes externos (extensions/*.ts).

Os fatos saem do tests/saida_driver.mjs (node). O agente (pink-agente.ts) importa o transporte de
examples/, que não existe na árvore: o driver troca só esse import por um stub (tests/saida_hooks.mjs).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extensions"
DRIVER = ROOT / "tests" / "saida_driver.mjs"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k != "NO_COLOR"}
    done = subprocess.run([node, str(DRIVER), str(EXT)], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL, env=env)
    assert done.returncode == 0, done.stderr[-400:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# 1. saída em três linhas
def test_tail_guarda_so_as_tres_ultimas_e_conta_as_ocultas(facts: dict) -> None:
    assert facts["tail"]["lines"] == ["linha 3", "linha 4", "linha 5"]
    assert facts["tail"]["hidden"] == 2


def test_tail_rows_mostra_a_contagem_e_o_seta_so_na_primeira(facts: dict) -> None:
    rows = facts["tailRows"]
    assert rows[0].lstrip().startswith("⎿") and "2 linhas ocultas" in rows[0]
    assert all("⎿" not in row for row in rows[1:])


def test_codigos_de_terminal_saem_da_saida(facts: dict) -> None:
    assert facts["tailCodes"] == ["a", "vermelho"]  # o código de cor sai, o texto fica


def test_nenhuma_linha_passa_da_largura(facts: dict) -> None:
    assert all(len(row) <= 30 for row in facts["tailLong"]), facts["tailLong"]


# 2. renderer de ferramenta
def test_bash_com_saida_mostra_o_seta_com_a_saida(facts: dict) -> None:
    rows = facts["bashResult"]
    assert any(row.lstrip().startswith("⎿") for row in rows)
    assert any("ok 4" in row for row in rows)


def test_read_sem_erro_nao_mostra_a_saida(facts: dict) -> None:
    assert not any("⎿" in row for row in facts["readOk"])
    assert not any("conteudo" in row for row in facts["readOk"])


def test_read_com_erro_mostra_a_saida(facts: dict) -> None:
    assert any("⎿" in row and "arquivo não existe" in row for row in facts["readErr"])


# 3. moldura
def test_moldura_tem_cantos_e_titulo_no_topo(facts: dict) -> None:
    frame = facts["frame"]
    assert frame[0].startswith("╭") and frame[0].endswith("╮")
    assert frame[-1].startswith("╰") and frame[-1].endswith("╯")
    assert "Confirmar bash" in frame[0]
    assert all(row.startswith("│") and row.endswith("│") for row in frame[1:-1])


def test_linha_longa_quebra_dentro_da_caixa_com_a_mesma_largura(facts: dict) -> None:
    frame = facts["frame"]
    assert len(frame) > 3  # o corpo longo quebrou em mais de uma linha
    assert len({len(row) for row in frame}) == 1, frame


# 4. cor
@pytest.mark.parametrize(("key", "expected"), [
    ("forced", "256"),
    ("truecolor", "truecolor"),
    ("wt", "truecolor"),
    ("term256", "256"),
    ("linux16", "16"),
])
def test_profundidade_de_cor(facts: dict, key: str, expected: str) -> None:
    assert facts["depth"][key] == expected


def test_sgr_por_profundidade(facts: dict) -> None:
    assert facts["sgr"]["tc"] == "38;2;255;110;180"
    assert facts["sgr"]["c256"].startswith("38;5;")
    assert 30 <= int(facts["sgr"]["c16"]) <= 37 or 90 <= int(facts["sgr"]["c16"]) <= 97


def test_readable_no_tema_claro_tem_contraste_de_4_5(facts: dict) -> None:
    assert facts["contrastLight"] >= 4.5


def test_readable_no_tema_escuro_nao_muda_a_cor(facts: dict) -> None:
    assert facts["readableDark"] == [255, 110, 180]


# 5. agentes externos
def test_tool_result_do_claude_guarda_saida_e_falha(facts: dict) -> None:
    bash = next(part for part in facts["claudeParts"] if part["name"] == "Bash")
    read = next(part for part in facts["claudeParts"] if part["name"] == "Read")
    assert bash["output"].startswith("falha 1") and bash["failed"] is True
    assert read["output"] == "conteudo" and read["failed"] is False


def test_tool_call_update_do_acp_guarda_saida_e_falha(facts: dict) -> None:
    part = facts["acpPart"]
    assert part["output"].startswith("erro 1") and part["failed"] is True


def test_steps_carrega_o_tail_so_de_comando_ou_falha(facts: dict) -> None:
    # bash (comando): tail; read sem erro: nenhum; edit com falha: tail
    assert facts["stepTails"] == [
        {"hasTail": True, "failed": False},
        {"hasTail": False, "failed": False},
        {"hasTail": True, "failed": True},
    ]


def test_compact_mantem_o_tail(facts: dict) -> None:
    assert [item["hasTail"] for item in facts["compactTails"]] == [True, False, True]


def test_live_lines_mostra_o_seta(facts: dict) -> None:
    assert any(row.lstrip().startswith("⎿") for row in facts["live"]), facts["live"]
