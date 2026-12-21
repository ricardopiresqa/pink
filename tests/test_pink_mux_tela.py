# ruff: noqa: E501
"""Últimas linhas da tela no crash.log do mux (mux/pink.mjs: screenTail, logChildExit) e relatório de erro fatal do node.

Gherkin:
  Funcionalidade: a tela do filho que caiu vai para o crash.log
    Cenário: terminal com mais de 15 linhas devolve as 15 últimas com texto, de baixo para cima
      Dado um terminal @xterm/headless real com 30 linhas e linhas vazias no meio
      Quando o mux lê a tela da sessão que saiu
      Então vêm as linhas 16 a 30, na ordem, sem as vazias
    Cenário: controles e buffer com erro não quebram a leitura
      Dado um buffer com caracteres de controle, uma linha indefinida e um getLine que lança erro
      Então os controles somem e a leitura devolve o que já pegou
    Cenário: a linha do crash.log traz a tela com o prefixo "    | "
      Dado uma saída com tela [linha 1, linha 2]
      Então a linha termina com " · últimas linhas da tela:" e cada linha vem prefixada
    Cenário: sem tela, o formato é o de antes
      Dado uma saída sem o argumento de tela
      Então a linha é idêntica à de tela vazia e não tem "| "
    Cenário: o mux passa --report-on-fatalerror e --report-directory às sessões, só se ainda não tiver
      Dado o mux aberto sem opções de relatório
      Quando o mux abre a sessão
      Então o filho recebe --report-on-fatalerror e --report-directory=<pasta do agente>
      Dado o mux aberto já com --report-on-fatalerror
      Então o filho recebe só uma --report-on-fatalerror e nenhum --report-directory

Roda o driver tests/mux_tela_driver.mjs com o xterm-headless instalado junto do pacote global @thothdev/pink
(ou o caminho em PINK_XTERM_HEADLESS). Os casos de sessão usam ConPTY (pywinpty) no Windows, como test_pink_mux_execargv.py.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_pink_mux_execargv import _sessao_com_opcao  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"
DRIVER = ROOT / "tests" / "mux_tela_driver.mjs"
XTERM = Path(
    os.environ.get("PINK_XTERM_HEADLESS")
    or r"C:\Users\rixar\AppData\Roaming\npm\node_modules\@thothdev\pink\node_modules\@xterm\headless\lib-headless\xterm-headless.js"
)


@pytest.fixture(scope="module")
def tela(tmp_path_factory) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    if not XTERM.exists():
        pytest.skip("@xterm/headless não encontrado (defina PINK_XTERM_HEADLESS)")
    pasta = tmp_path_factory.mktemp("mux_tela")
    proc = subprocess.run(
        [node, str(DRIVER), MUX.as_uri(), XTERM.as_uri(), str(pasta)],
        capture_output=True, text=True, timeout=120, encoding="utf-8",
    )
    assert proc.returncode == 0, proc.stderr[-2000:]
    return json.loads(proc.stdout.strip().splitlines()[-1])


def test_tela_com_mais_de_15_linhas_devolve_as_15_ultimas(tela: dict) -> None:
    assert tela["muitas"] == [f"linha {i}" for i in range(16, 31)]


def test_pede_so_as_duas_ultimas(tela: dict) -> None:
    assert tela["dois"] == ["linha 29", "linha 30"]


def test_poucas_linhas_e_terminal_vazio(tela: dict) -> None:
    assert tela["poucas"] == ["a", "b"]
    assert tela["vazio"] == []


def test_controles_ansi_e_titulo_nao_entram_no_texto(tela: dict) -> None:
    assert tela["ansi"] == ["vermelho", "oi"]


def test_so_o_que_ainda_esta_na_tela_entra(tela: dict) -> None:
    rolou = tela["rolou"]
    assert "linha 30" in rolou and "linha 1" not in rolou and "linha 7" not in rolou


def test_controles_removidos_e_indefinida_pulada(tela: dict) -> None:
    assert tela["controles"] == ["ola mundo"]
    assert tela["indefinida"] == ["x0", "x2"]


def test_erro_no_buffer_devolve_o_que_ja_pegou(tela: dict) -> None:
    assert tela["erro"] == ["L3", "L4"]


def test_linha_do_crash_log_com_tela(tela: dict) -> None:
    texto = tela["comTela"]
    assert re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T[\d:.]+Z mux: sessão C:/Projetos/app saiu sozinha · código 1 · 5s aberta · últimas linhas da tela:\n"
        r"    \| linha 1\n    \| linha 2\n",
        texto,
    ), texto


def test_sem_tela_formato_identico_ao_antigo(tela: dict) -> None:
    sem = re.sub(r"^\S+ ", "", tela["semTela"])
    vazio = re.sub(r"^\S+ ", "", tela["tailVazio"])
    assert sem == vazio
    assert sem.endswith("5s aberta\n")
    assert "| " not in sem and "últimas linhas" not in sem


def test_com_sinal_a_tela_vem_depois_do_sinal(tela: dict) -> None:
    assert " · sinal SIGKILL · 5s aberta · últimas linhas da tela:\n    | fim\n" in tela["comSinal"]


def test_grava_no_crash_log_da_pasta_do_agente(tela: dict) -> None:
    assert tela["arquivo"].endswith("/crash.log")


def test_falha_do_write_nao_lanca(tela: dict) -> None:
    assert tela["lancou"] is False


def test_supervisor_so_adiciona_relatorio_se_ainda_nao_tem_fonte() -> None:
    texto = MUX.read_text(encoding="utf-8")
    # cada opção só entra se o execArgv ainda não a tem (--report-directory do usuário não fica duplicado)
    assert 'has("--report-on-fatalerror") ? [] : ["--report-on-fatalerror", ...(has("--report-directory") ? [] : [`--report-directory=${reportDir}`])]' in texto
    assert "[...process.execArgv, ...guard, ...report, process.argv[1], ...args]" in texto
    assert "[...process.execArgv, CLI, ...args]" in texto


@pytest.mark.skipif(sys.platform != "win32", reason="o teste de sessão usa ConPTY (pywinpty)")
def test_sessao_herda_relatorio_de_erro_fatal(tmp_path: Path) -> None:
    pytest.importorskip("winpty")
    filhos = _sessao_com_opcao(tmp_path, "")
    assert filhos, "o filho falso não foi aberto"
    opcoes = filhos[0]["execArgv"]
    assert "--report-on-fatalerror" in opcoes, opcoes
    diretorio = [o for o in opcoes if o.startswith("--report-directory=")]
    assert len(diretorio) == 1 and diretorio[0].replace("\\", "/").lower().endswith("/.pink/agent"), opcoes


@pytest.mark.skipif(sys.platform != "win32", reason="o teste de sessão usa ConPTY (pywinpty)")
def test_relatorio_ja_pedido_pelo_usuario_nao_se_repete(tmp_path: Path) -> None:
    pytest.importorskip("winpty")
    filhos = _sessao_com_opcao(tmp_path, "--report-on-fatalerror")
    assert filhos, "o filho falso não foi aberto"
    opcoes = filhos[0]["execArgv"]
    assert sum(1 for o in opcoes if o.startswith("--report-on-fatalerror")) == 1, opcoes
    assert not any(o.startswith("--report-directory=") for o in opcoes), opcoes
