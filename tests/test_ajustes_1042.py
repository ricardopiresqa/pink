"""Pink 1.0.42, ajustes da rodada: topBar com o contexto no formato novo, lateral sem CONTEXTO (hits depois do corte),
tempo limite do pink_tarefa (5 min) e o reset de __pinkLink no model_select do pink-agente.

Os fatos saem de tests/ajustes_driver.mjs (node). Ambiente isolado: PINK_CODING_AGENT_DIR vai para pasta temporária.
A activate do /agente (o outro ponto que zera __pinkLink) não é exercida aqui: precisa de um ctx e de um agente real.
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
DRIVER = ROOT / "tests" / "ajustes_driver.mjs"
DEPS = Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules"))


def run_driver(mode: str) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_MCP_TIMEOUT_MS", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(DEPS)
    # --import com caminho relativo: no Windows o absoluto vira esquema "C:" e o Node recusa
    done = subprocess.run([node, "--import", "./tests/equipe_hooks.mjs", str(DRIVER), str(EXT), mode],
                          capture_output=True, text=True, encoding="utf-8", timeout=180, check=False,
                          stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def short() -> dict:
    return run_driver("short")


@pytest.fixture(scope="module")
def default() -> dict:
    return run_driver("default")


# 1. topBar: "<medidor> 32k tokens · 25% de 128k" ("tokens" em destaque, o resto em muted)
def test_top_bar_mostra_tokens_e_de_no_formato_novo(short: dict) -> None:
    assert "32k tokens · 25% de 128k" in short["topPlain"]


def test_top_bar_sem_contexto_nao_mostra_medidor(short: dict) -> None:
    assert "tokens" not in short["topNoCtx"] and "de 128k" not in short["topNoCtx"]


def test_top_bar_nao_volta_ao_formato_antigo(short: dict) -> None:
    assert "25% · 32k / 128k" not in short["topPlain"]


# 2. lateral: sem CONTEXTO, a primeira seção é MEUS AGENTES
def test_lateral_nao_tem_mais_contexto(short: dict) -> None:
    assert short["rcHasContexto"] is False
    assert short["rcFirst"][0].startswith("│ ▾ MEUS AGENTES")


def test_hits_sobem_depois_do_corte_do_contexto(short: dict) -> None:
    hits = short["rcHits"]
    assert hits == {"own": 0, "own:0": 1, "own:1": 2, "ownAdd": 3, "mcp": 6}


def test_hits_apontam_para_o_texto_certo(short: dict) -> None:
    labels = short["rcLabels"]
    assert "MEUS AGENTES" in labels["own"] and "Revisor" in labels["own:0"] and "Tradutor" in labels["own:1"]
    assert "Adicionar agente" in labels["ownAdd"] and "MCP" in labels["mcp"]


def test_corte_pela_altura_tira_so_o_que_nao_cabe(short: dict) -> None:
    assert short["cutHits"] == ["own", "own:0", "own:1"]


# 3. pink_tarefa: o tempo estourado devolve o aviso
def test_tempo_estourado_com_limite_curto_devolve_o_aviso(short: dict) -> None:
    assert short["timeoutShort"]["text"].startswith("O Pink não respondeu em ")
    assert short["timeoutShort"]["error"] is True


def test_limite_padrao_e_de_5_minutos(default: dict) -> None:
    assert default["beforeFiveMin"] == {"settled": False, "closed": False}  # 4 min 59 s: ainda espera
    assert default["fiveMin"]["text"].startswith("O Pink não respondeu em 5 min e foi parado.")
    assert default["fiveMin"]["error"] is True


# 4. pink-agente: o model_select zera __pinkLink
def test_model_select_zera_o_link_do_agente_anterior(short: dict) -> None:
    assert short["modelSelectHandler"] == "function"
    assert short["linkAfterModelSelect"] == "undefined"
