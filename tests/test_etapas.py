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
    return ESC_COLOR.sub("", line).strip().split(" ")[0]


def test_so_a_ultima_linha_anima(facts: dict) -> None:
    first, second = facts["animNow1"], facts["animNow2"]
    assert _icon(second[-1]) != _icon(first[-1])  # o ícone da última muda com now
    for line in first[:-1]:
        assert "✓" in line


def test_anteriores_mostram_check(facts: dict) -> None:
    plain = [ESC_COLOR.sub("", line).strip() for line in facts["animNow1"]]
    for line in plain[:-1]:
        assert line.startswith("✓")
    assert not plain[-1].startswith("✓")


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


# -- respiração (breathe) e brilho (shimmer)
def _close(rgb: list[int], target: list[int], tol: int = 3) -> bool:
    return all(abs(a - b) <= tol for a, b in zip(rgb, target))


def test_breathe_rosa_da_marca_em_0_e_1600(facts: dict) -> None:
    assert facts["breathe0"] == [255, 110, 180]
    assert facts["breathe1600"] == [255, 110, 180]


def test_breathe_no_meio_do_ciclo_fica_perto_do_rosa_escuro(facts: dict) -> None:
    assert _close(facts["breathe800"], [194, 69, 127])


def test_breathe_muda_so_em_passos_de_83_ms(facts: dict) -> None:
    assert facts["breathe0"] == facts["breathe80"]


def test_shimmer_texto_visivel_igual_ao_original(facts: dict) -> None:
    assert facts["shimmerPlain"] == "Executando comando"


def test_shimmer_muda_entre_0_e_166(facts: dict) -> None:
    assert facts["shimmer0"] != facts["shimmer166"]


# -- fechamento (done)
def _strip(lines: list[str]) -> list[str]:
    return [line.strip() for line in lines]


def test_logo_apos_at_a_ultima_linha_e_pronto_e_as_etapas_acendem_em_sequencia(facts: dict) -> None:
    at = _strip(facts["doneAt"])
    assert at[-1] == "✓ Pronto · 3 s · 120 tokens"
    mid = _strip(facts["doneMid"])
    assert mid[-1] == "✓ Pronto · 3 s · 120 tokens"
    checks = [line.startswith("✓") for line in mid[:-1]]
    assert any(checks) and not all(checks), mid  # com now = at + 60, nem todas têm ✓


def test_depois_de_2s_sai_so_a_linha_de_pronto(facts: dict) -> None:
    after = _strip(facts["doneAfter"])
    assert after == ["✓ Pronto · 3 s · 120 tokens"]


def test_still_mostra_todas_as_etapas_com_check(facts: dict) -> None:
    lines = _strip(facts["doneStill"])
    assert all(line.startswith("✓") for line in lines[:-1]), lines
    assert lines[-1] == "✓ Pronto · 3 s · 120 tokens"


# -- uma linha animada só, sem repetir o comando, e falha com ✗ (owner 2026-11-29)
def test_codigo_de_saida_diferente_de_zero_e_falha(facts: dict) -> None:
    assert facts["exitFailed"] == [True, False, True, False, False]
    assert facts["trailFailed"] is True


def test_etapa_atual_leva_o_status_e_nenhuma_repete_o_detalhe(facts: dict) -> None:
    lines = facts["liveStatus"]
    assert lines[-1].endswith("(15s · ↓ 739 tokens)"), lines
    assert all(line.startswith(" ") and not line.startswith("  ") for line in lines), lines  # alinha com "→ ferramenta"
    assert not any(word in "\n".join(lines) for word in ("TODO", "app.py", "a.ts")), lines


# -- caixa: barra com barRgb ou accent do tema
def test_barra_usa_barrgb_quando_informada(facts: dict) -> None:
    assert facts["barRgbRows"], "sem linha de barra"
    assert all("38;2;1;2;3m" in line for line in facts["barRgbRows"]), facts["barRgbRows"]


def test_barra_sem_barrgb_usa_a_accent_do_tema(facts: dict) -> None:
    assert facts["barAccentRows"], "sem linha de barra"
    assert all("<accent>▌</>" in line for line in facts["barAccentRows"]), facts["barAccentRows"]
    assert all("38;2" not in line for line in facts["barAccentRows"])


def test_efeitos_salva_e_troca_movimento_e_cor(facts: dict) -> None:
    assert facts["effects"] == [True, "1", "1", True, None, None, False, "completo"]