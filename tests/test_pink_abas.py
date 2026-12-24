"""Abas no topo do Pink (card 1dfwh7knhd3, tarefa pink-abas-no-topo).

Gherkin por criterio (resumo; o texto completo vai ao card):
  1. Dado o Pink aberto, Entao as sessoes estao em abas no topo com "+ nova sessao", sem coluna a esquerda.
  2. Cada aba mostra nome e sinal de estado; o x so na aba aberta.
  3. Nao existe favorito (estrela); uma lista salva pela versao anterior (com pin/favorite) reabre sem erro.
  4. Ordem fixa de abertura; arrastar reordena; a ordem volta ao reabrir.
  5. Abas demais para a largura: a aberta fica visivel e as outras sao alcancaveis (setas e roda).
  6. Clique, cursor, roda e menus na posicao certa em 60, 100 e 200 colunas.   [real: pendente, ver skip]
  7. Sair por alt+x e por /sair-do-pink fecha tudo e reabre na proxima vez.    [real: pendente, ver skip]
  8. Sessoes de agente so aparecem com a principal delas.

Parte pura: tests/abas_driver.mjs (funcoes de mux/pink.mjs, sem PTY). Parte real (criterios 6 e 7 num Pink de verdade,
a partir do pacote de out\) so roda quando o tgz e mais novo que mux/pink.mjs; hoje nao esta pronta: ver o skip.
"""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

PINK = Path(__file__).resolve().parent.parent
DRIVER = PINK / "tests" / "abas_driver.mjs"


@pytest.fixture(scope="module")
def facts(tmp_path_factory) -> dict:
    dados = tmp_path_factory.mktemp("pink-abas-dados")  # pasta temporaria: nunca ~/.pink
    env = dict(os.environ, PINK_LOCAL_AI="0")
    r = subprocess.run(["node", str(DRIVER), str(PINK), str(dados)], capture_output=True, text=True, timeout=120, env=env)
    assert r.returncode == 0, r.stderr[-800:]
    return json.loads(r.stdout)


# ---------------------------------------------------------------- 1. faixa no topo, sem coluna

def test_c1_abas_no_topo_com_nova_sessao(facts):
    assert facts["c1_linhas"] == 2, "a faixa tem a linha de abas e a fina"
    assert facts["c1_tem_nova"] is True
    assert all(n == 100 for n in facts["c1_largura"]), f"a faixa nao ocupa a largura toda: {facts['c1_largura']}"


# ---------------------------------------------------------------- 2. nome, estado e x so na aberta

def test_c2_cada_aba_tem_nome(facts):
    assert facts["c2_nomes"] == [True, True, True]


def test_c2_x_so_na_aberta(facts):
    assert facts["c2_x"] == 1, "so a aba aberta mostra o x"
    assert facts["c2_hits_close"] == ["close:0"], "o x so e clicavel na aberta"


def test_c2_sinal_de_estado(facts):
    assert facts["c2_icones"] >= 3, "cada aba mostra o sinal de estado (idle: ·)"
    assert facts["c2_icone_bloqueado"] is True, "sessao bloqueada mostra ?"


# ---------------------------------------------------------------- 3. sem favorito; lista antiga reabre

def test_c3_sem_favorito_na_faixa(facts):
    assert facts["c3_favorito_na_faixa"] is False


def test_c3_lista_antiga_com_pin_reabre_sem_erro(facts):
    lista = facts["c3_lista_antiga"]
    assert lista["ok"] is True, lista.get("erro")
    assert lista["n"] == 1, "a sessao da lista antiga nao sumiu"


# ---------------------------------------------------------------- 4. ordem fixa, arrastar, volta ao reabrir

def test_c4_ordem_de_abertura(facts):
    assert facts["c4_antes"] == ["pink - um", "pink - dois", "pink - tres"]


def test_c4_arrastar_reordena(facts):
    assert facts["c4_arrasto_ok"] is True, facts["c4_depois"]


def test_c4_ordem_volta_ao_reabrir(facts):
    assert facts["c4_reaberto_ordenado"] == ["pink - tres", "pink - um", "pink - dois"]


# ---------------------------------------------------------------- 5. muitas abas: a aberta visivel, as outras alcancaveis

def test_c5_aberta_sempre_visivel(facts):
    assert facts["c5_aberta_visivel"] is True, facts["c5_linha"]


def test_c5_outras_alcancaveis_por_setas(facts):
    assert facts["c5_setas"] is True
    assert set(facts["c5_hits_tabs"]) == {"tabs:-1", "tabs:1"}


def test_c5_janela_estreita_nao_estoura(facts):
    assert all(n == 12 for n in facts["c5_minima_largura"]), facts["c5_minima_largura"]


# ---------------------------------------------------------------- 8. agentes so com a principal

def test_c8_agente_aparece_com_a_principal_dela(facts):
    assert facts["c8_com_dona_ativa"] == [0, 2, 1]


def test_c8_agente_some_com_outra_principal(facts):
    assert facts["c8_sem_dona_ativa"] == [0, 2]


def test_c8_agente_orfao_continua_acessivel(facts):
    assert facts["c8_agente_sem_dono"] == [0, 1]


# ---------------------------------------------------------------- 7. (parcial) sinal de sair

def test_c7_sinal_de_sair_existe(facts):
    assert facts["c7_sinal"] is True


# ---------------------------------------------------------------- 6 e 7 num Pink de verdade

def _tgz_mais_novo_que_o_codigo() -> tuple[bool, str]:
    out = PINK / "out"
    tgzs = sorted(out.glob("thothdev-pink-*.tgz"), key=lambda p: p.stat().st_mtime) if out.is_dir() else []
    if not tgzs:
        return False, "sem pacote em out\\"
    ultimo = tgzs[-1]
    if ultimo.stat().st_mtime < (PINK / "mux" / "pink.mjs").stat().st_mtime:
        return False, f"{ultimo.name} e mais antigo que mux\\pink.mjs: falta o build"
    return True, ultimo.name


@pytest.mark.skip(reason="pendente: driver de PTY para cursor, menus, roda e alt+x ainda nao escrito; ver card")
def test_c6_clique_cursor_roda_menus_em_60_100_200_colunas():
    pass


@pytest.mark.skip(reason="pendente: driver de PTY para alt+x e /sair-do-pink ainda nao escrito; ver card")
def test_c7_sair_por_atalho_e_comando_fecha_e_reabre():
    pass


def test_pacote_de_out_e_mais_novo_que_o_codigo():
    ok, motivo = _tgz_mais_novo_que_o_codigo()
    assert ok, motivo
