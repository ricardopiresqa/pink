"""Abas no topo num Pink de verdade (card 1dfwh7knhd3): criterios 6 e 7 pelo pacote de out\\ num pty.

O pacote mais novo de out\\ e extraido numa pasta temporaria; as dependencias vem da pasta node_modules
da instalacao global do Pink (so leitura, copiada para a pasta temporaria). Os dados sao isolados (pasta nova por rodada).
Falha se o pacote for mais antigo que mux\\pink.mjs: sem build novo o teste nao diz nada sobre o produto.

Gherkin (criterios 6 e 7):
  6. Dado o Pink de verdade em 60, 100 e 200 colunas, Quando clico numa aba, abro o seletor e fecho clicando numa aba,
     arrasto uma aba, digito na conversa e uso a roda na faixa, Entao cada acao chega na posicao certa e a conversa segue.
  7. Dado o Pink aberto, Quando aperto alt+x ou digito /sair-do-pink e confirmo com s, Entao o Pink fecha todas as sessoes,
     'n' cancela, e na proxima vez as mesmas abas reabrem na ordem gravada.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tarfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

PINK = Path(__file__).resolve().parent.parent
DRIVER = PINK / "tests" / "abas_pty_driver.mjs"
GLOBAL_NODE_MODULES = Path(os.environ.get("APPDATA", "")) / "npm" / "node_modules" / "@thothdev" / "pink" / "node_modules"


def _pacote_mais_novo() -> Path:
    tgzs = sorted((PINK / "out").glob("thothdev-pink-*.tgz"), key=lambda p: p.stat().st_mtime)
    if not tgzs:
        pytest.fail("sem pacote em out\\")
    ultimo = tgzs[-1]
    if ultimo.stat().st_mtime < (PINK / "mux" / "pink.mjs").stat().st_mtime:
        pytest.fail(f"{ultimo.name} e mais antigo que mux\\pink.mjs: falta o build do pacote")
    return ultimo


@pytest.fixture(scope="session")
def dist(tmp_path_factory) -> Path:
    if not DRIVER.exists() or not GLOBAL_NODE_MODULES.is_dir():
        pytest.skip("driver ou node_modules da instalacao global ausentes")
    tgz = _pacote_mais_novo()
    raiz = tmp_path_factory.mktemp("pink-pacote")
    with tarfile.open(tgz) as t:
        for m in t.getmembers():
            destino = os.path.realpath(raiz / m.name)
            if not destino.startswith(os.path.realpath(raiz)):
                pytest.fail("caminho fora da pasta no pacote")
        t.extractall(raiz)
    pacote = raiz / "package"
    # dependencias: junction (ou copia) para a node_modules global; so leitura
    try:
        subprocess.run(["cmd", "/c", "mklink", "/J", str(pacote / "node_modules"), str(GLOBAL_NODE_MODULES)],
                       capture_output=True, check=True, timeout=60)
    except (subprocess.CalledProcessError, FileNotFoundError, OSError):
        shutil.copytree(GLOBAL_NODE_MODULES, pacote / "node_modules", symlinks=False, ignore_dangling_symlinks=True)
    return pacote / "dist"


def _roda(dist: Path, largura: int, dados: Path) -> dict:
    dados.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["node", str(DRIVER), str(dist), str(largura), str(dados)], capture_output=True, text=True,
                       timeout=600, encoding="utf-8")
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="session")
def pty(dist, tmp_path_factory) -> dict:
    larguras = [60, 100, 200]
    with ThreadPoolExecutor(3) as ex:  # ate 3 processos de terminal ao mesmo tempo
        futuros = {w: ex.submit(_roda, dist, w, tmp_path_factory.mktemp(f"dados-{w}")) for w in larguras}
        return {w: f.result() for w, f in futuros.items()}


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c6_faixa_sem_coluna_e_abas_na_posicao(pty, largura):
    f = pty[largura]
    assert f["abriu"] is True
    assert f["semColuna"] is True
    assert f["xNaAberta"] == 1, "so a aba aberta mostra o x"
    assert f["abasInicio"] >= 4


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c6_cursor_clique_roda_e_seletor(pty, largura):
    f = pty[largura]
    assert f["digitado"] is True, "o que se digita na conversa nao aparece"
    assert f["cliqueMudouAtiva"] is True, "o clique na aba nao trocou a sessao ativa"
    assert f["rodaFaixaOk"] is True
    assert f["seletorAberto"] is True, "o botao + nova sessao nao abriu o seletor"
    assert f["seletorFechado"] is True, "o clique numa aba nao fechou o seletor"


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c4_arrastar_reordena_na_faixa(pty, largura):
    f = pty[largura]
    assert f["ordemDepoisArrasto"] != f["faixa"], "arrastar nao mudou a ordem"
@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c4_arrasto_com_botao_preso_solto_fora_da_faixa_nao_muda_a_ordem(pty, largura):
    f = pty[largura]
    assert f["ordemSoltaForaDaFaixa"] is True, "soltar o arrasto fora da faixa mudou a ordem"


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c7_alt_x_pede_confirmacao_e_n_cancela(pty, largura):
    f = pty[largura]
    assert f["altXPede"] is True
    assert f["naoSaiComN"] is True


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c7_sair_do_pink_comando_confirma_e_fecha(pty, largura):
    f = pty[largura]
    assert f["comandoPede"] is True, "/sair-do-pink nao pediu a confirmacao"
    assert f["saiComS"] is True, "o s nao fechou o Pink"


@pytest.mark.parametrize("largura", [60, 100, 200])
def test_c7_reabre_na_proxima_vez(pty, largura):
    f = pty[largura]
    assert f["reabriu"] is True, "as abas nao reabriram"
