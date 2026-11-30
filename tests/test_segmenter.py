"""Troca "segmenter-safe" (rebrand.json, chunk-T726RZZU.js): o Intl.Segmenter que lança não derruba o Pink.

(1) a troca aplica uma vez no pacote construído; (2) largura, fatia e quebra dão o mesmo resultado de antes (acento,
modificador de emoji, ANSI, tab, CJK, família, bandeira); (3) com o segmentador lançando no primeiro uso a largura
continua certa e nada lança; lançando sempre, cai para codepoint sem erro (emoji com sequência perdem largura: limite
conhecido do fallback). Os fatos saem de tests/segmenter_driver.mjs (node); o pacote vem de out/work/package.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "segmenter_driver.mjs"
CHUNKS = ROOT / "out" / "work" / "package" / "dist" / "bundle" / "chunks"
CHUNK = CHUNKS / "chunk-T726RZZU.js"


def run(mode: str) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(CHUNKS), mode], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def chunk_text() -> str:
    assert CHUNK.is_file(), "pacote construído não encontrado (rode build_pink.py)"
    return CHUNK.read_text(encoding="utf-8")


def test_troca_aplica_uma_vez_no_pacote(chunk_text: str) -> None:
    assert chunk_text.count("var __pinkSafeSegmenter=") == 1
    assert "var graphemeSegmenter=new Intl.Segmenter(void 0,{granularity:\"grapheme\"})" not in chunk_text


def test_largura_fatia_e_quebra_iguais_as_de_antes() -> None:
    result = run("compare")
    assert result["diff"] == []
    assert result["sample"] == {"acento": 12, "familia": 10, "ansi": 23, "tab": 9}


def test_segmentador_que_lanca_no_primeiro_uso_nao_derruba_e_a_largura_sai_certa() -> None:
    result = run("throw-once")
    assert result["errors"] == []
    assert result["allWidthsEqual"] is True
    assert result["calls"] >= 2  # a primeira chamada lançou e a segunda (recriada) passou


def test_segmentador_sempre_lancando_cai_para_codepoint_sem_erro() -> None:
    result = run("throw-always")
    assert result["errors"] == []
    assert result["plainWidthOk"] is True  # acento, tab e ANSI continuam certos
    # limite conhecido: emoji com modificador, família e bandeira contam por codepoint no fallback
    assert {name for name, ok in result["widthsEqual"] if not ok} == {"emojiModificador", "familia", "bandeira"}
