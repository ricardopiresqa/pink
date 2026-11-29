"""Histórico persistente (setas ↑/↓) e caixa da tela inicial do Pink (extensions/pink-ui.ts).

Os fatos saem do tests/historico_caixa_driver.mjs (node, sem o runtime do Pi). Tudo em pasta temporária:
PINK_CODING_AGENT_DIR aponta para tmp_path, nunca para o home real.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UI_FILE = ROOT / "extensions" / "pink-ui.ts"
DRIVER = ROOT / "tests" / "historico_caixa_driver.mjs"


@pytest.fixture
def facts(tmp_path: Path) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    agent_dir = tmp_path / "agent"
    agent_dir.mkdir()
    env = {**os.environ, "PINK_CODING_AGENT_DIR": str(agent_dir)}
    done = subprocess.run([node, str(DRIVER), str(UI_FILE), str(tmp_path / "scratch")], capture_output=True, text=True,
                          encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL, env=env)
    assert done.returncode == 0, done.stderr[-400:]
    data = json.loads(done.stdout.strip().splitlines()[-1])
    data["_agent_dir"] = str(agent_dir)
    return data


# -- histórico em disco
def test_salvar_e_carregar_devolve_a_mesma_lista(facts: dict) -> None:
    assert facts["savedOk"] is True
    assert facts["roundtrip"] == ["um", "dois"]


def test_limite_de_100_e_respeitado(facts: dict) -> None:
    assert facts["limitValue"] == 100
    assert facts["limitLoaded"] == 100
    assert facts["limitFirst"] == "cmd 0"  # guarda os 100 primeiros da lista recebida


@pytest.mark.parametrize("key", ["missing", "corrupt", "notList"])
def test_arquivo_ausente_corrompido_ou_nao_lista_devolve_vazio(facts: dict, key: str) -> None:
    assert facts[key] == []


def test_itens_que_nao_sao_texto_ou_vazios_saem(facts: dict) -> None:
    assert facts["filtered"] == ["ok", "também"]


def test_gravar_em_pasta_inexistente_cria_a_pasta(facts: dict) -> None:
    assert facts["mkdirCreated"] is True


def test_caminho_segue_pink_coding_agent_dir(facts: dict) -> None:
    assert facts["pathFromEnv"] == str(Path(facts["_agent_dir"]) / "historico.json")
    assert facts["pathFallbackHasPink"] is True  # sem a variável: ~/.pink/agent (não usado nos testes)


# -- caixa da tela inicial
def _rows(lines: list[str]) -> list[str]:
    return [line for line in lines if line.strip("▌ ")]


def test_caixa_com_mic_e_sem_dicas_tem_rotulo_a_esquerda_e_mic_a_direita(facts: dict) -> None:
    rows = _rows(facts["boxWithMic"])
    footer = [line for line in rows if "thoth  provider" in line]
    assert len(footer) == 1
    line = footer[0]
    assert line.index("thoth  provider") < line.index("MIC")
    assert line.rstrip().endswith("MIC")
    assert "Enter" not in "".join(facts["boxWithMic"]) and "shift+tab" not in "".join(facts["boxWithMic"])


def test_caixa_sem_mic_e_sem_dicas_tem_so_o_rotulo(facts: dict) -> None:
    text = "".join(facts["boxNoMic"])
    assert "thoth  provider" in text
    assert "MIC" not in text
    assert "Enter" not in text and "shift+tab" not in text and "ctrl+t" not in text


def test_fora_da_home_as_dicas_continuam(facts: dict) -> None:
    assert facts["boxHintsDefault"] == "Enter enviar · shift+tab pensar · ctrl+t ver pensamento"
    assert "Enter enviar" in "".join(facts["boxDefault"])


# -- linha de atalhos
@pytest.mark.parametrize("text", ["↑ anteriores", "shift+tab pensar"])
def test_linha_de_atalhos_inclui_anteriores_e_pensar(facts: dict, text: str) -> None:
    assert text in facts["hintsLine"]
