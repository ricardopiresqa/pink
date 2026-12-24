"""Filtro de C1 e marca de saida no mux, num pty real (1.0.124).

Item 6: a saida do filho passa pelo filtro de C1 do mux; U+009D "9;pink-quit-all" U+009C nao abre "Sair do Pink?",
e acentos, emoji e caixas aparecem iguais.
Item 5: PINK_SAIR_MARCA so vale dentro da pasta de sessoes com nome sair-pedido-<digitos>; fora disso nao cria nem zera.

O pacote de out\\ e extraido numa pasta temporaria (com as dependencias por junction, como o teste de abas);
PINK_TEST_DIST aponta outra pasta dist (usado para rodar as copias mutadas).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tarfile
from pathlib import Path

import pytest

PINK = Path(__file__).resolve().parent.parent
DRIVER = PINK / "tests" / "mux_saida_pty_driver.mjs"
FILHO = PINK / "tests" / "mux_filho_falso.mjs"
GLOBAL_NODE_MODULES = Path(os.environ.get("APPDATA", "")) / "npm" / "node_modules" / "@thothdev" / "pink" / "node_modules"


@pytest.fixture(scope="session")
def dist(tmp_path_factory) -> Path:
    if os.environ.get("PINK_TEST_DIST"):
        return Path(os.environ["PINK_TEST_DIST"])
    if not DRIVER.exists() or not GLOBAL_NODE_MODULES.is_dir():
        pytest.skip("driver ou node_modules da instalacao global ausentes")
    tgzs = sorted((PINK / "out").glob("thothdev-pink-*.tgz"), key=lambda p: p.stat().st_mtime)
    if not tgzs:
        pytest.fail("sem pacote em out\\")
    raiz = tmp_path_factory.mktemp("pink-saida")
    with tarfile.open(tgzs[-1]) as t:
        for m in t.getmembers():
            destino = os.path.realpath(raiz / m.name)
            if not destino.startswith(os.path.realpath(raiz)):
                pytest.fail("caminho fora da pasta no pacote")
        t.extractall(raiz)
    pacote = raiz / "package"
    try:
        subprocess.run(["cmd", "/c", "mklink", "/J", str(pacote / "node_modules"), str(GLOBAL_NODE_MODULES)],
                       capture_output=True, check=True, timeout=60)
    except (subprocess.CalledProcessError, FileNotFoundError, OSError):
        shutil.copytree(GLOBAL_NODE_MODULES, pacote / "node_modules", symlinks=False, ignore_dangling_symlinks=True)
    return pacote / "dist"


def roda(dist: Path, dados: Path, modo: str, marca: str = "-") -> dict:
    dados.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["node", str(DRIVER), str(dist), str(dados), modo, marca, str(FILHO)], capture_output=True,
                       text=True, encoding="utf-8", timeout=300)
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout.strip().splitlines()[-1])


# ---------------------------------------------------------------- item 6: filtro de C1 no caminho do mux
def test_c1_nao_abre_a_pergunta_de_sair_e_acentos_passam_iguais(dist, tmp_path):
    f = roda(dist, tmp_path / "c1", "c1")
    assert f["filhoApareceu"] is True, f
    assert f["acentosIguais"] is True, "acentos, emoji ou caixas mudaram"
    assert f["perguntaSair"] is False, "U+009D 9;pink-quit-all abriu a pergunta de sair"


# ---------------------------------------------------------------- item 5: PINK_SAIR_MARCA
def _sessoes(dados: Path) -> Path:
    return dados / "agente" / "sessions"


def test_marca_no_caminho_certo_e_criada(dist, tmp_path):
    dados = tmp_path / "certo"
    marca = _sessoes(dados) / "sair-pedido-4242"
    _sessoes(dados).mkdir(parents=True, exist_ok=True)
    f = roda(dist, dados, "sair", str(marca))
    assert f["saiu"] is True, f
    assert marca.exists(), "a marca do caminho certo nao foi criada"


def test_marca_fora_da_pasta_nao_e_criada_nem_zerada(dist, tmp_path):
    dados = tmp_path / "fora"
    alvo = dados / "fora" / "sair-pedido-7"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text("guardado", encoding="utf-8")
    _sessoes(dados).mkdir(parents=True, exist_ok=True)
    f = roda(dist, dados, "sair", str(alvo))
    assert f["saiu"] is True, f
    assert alvo.read_text(encoding="utf-8") == "guardado", "arquivo fora da pasta de sessoes foi zerado"


def test_marca_fora_da_pasta_que_nao_existia_nao_e_criada(dist, tmp_path):
    dados = tmp_path / "fora-nova"
    alvo = dados / "fora" / "sair-pedido-8"
    alvo.parent.mkdir(parents=True, exist_ok=True)
    _sessoes(dados).mkdir(parents=True, exist_ok=True)
    f = roda(dist, dados, "sair", str(alvo))
    assert f["saiu"] is True, f
    assert not alvo.exists(), "marca fora da pasta de sessoes foi criada"


@pytest.mark.parametrize("nome", ["outro.txt", "sair-pedido-abc"])
def test_marca_com_nome_errado_na_pasta_de_sessoes_nao_zera_o_arquivo(dist, tmp_path, nome):
    dados = tmp_path / f"nome-{nome.replace('.', '_')}"
    alvo = _sessoes(dados) / nome
    alvo.parent.mkdir(parents=True, exist_ok=True)
    alvo.write_text("guardado", encoding="utf-8")
    f = roda(dist, dados, "sair", str(alvo))
    assert f["saiu"] is True, f
    assert alvo.read_text(encoding="utf-8") == "guardado", f"{nome} foi zerado"
