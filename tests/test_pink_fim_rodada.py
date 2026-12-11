"""Fim da rodada do /agente (extensions/pink-agente.ts, owner 2026-12-11): o motor e os ouvintes do pink:agent_settled recebem o
fim mesmo com erro no meio, e o subagente em segundo plano pendente expira sem a lateral aberta.

Roda o pacote construído (test_f50: o mesmo fixture dos testes do /agente). Driver: tests/fim_rodada_driver.mjs.

Funcionalidade: fim da rodada

  Cenário: a resposta que não chega ao Pink (sendMessage lança) ainda manda o pink:agent_settled, uma vez, com o texto
  Cenário: erro no começo da rodada (setStatus lança) ainda manda o pink:agent_settled
  Cenário: sem a lateral, o pendente em segundo plano expira pelo prazo de inatividade (o timer leve)
"""

import json
import subprocess
from pathlib import Path

import pytest

from test_f50 import built, cli, package_dir  # noqa: F401 - fixtures do pacote construído (cli: instalado com as dependências)

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("fim_rodada_driver.mjs")


@pytest.fixture(scope="module")
def fim(package_dir: Path, cli: Path) -> dict:
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    installed = cli.parents[2]  # <prefixo>/node_modules/@thothdev/pink: os componentes de tela vêm do pacote instalado
    tui = next(p for p in (installed / "node_modules" / "@earendil-works" / "pi-tui" / "dist" / "index.js", installed.parents[1] / "@earendil-works" / "pi-tui" / "dist" / "index.js") if p.is_file())
    done = subprocess.run(["node", str(DRIVER), url, tui.as_uri(), (installed / "dist" / "index.js").as_uri()], capture_output=True, text=True,
                          encoding="utf-8", timeout=180, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_a_resposta_que_nao_chega_ainda_manda_o_fim_da_rodada_uma_vez(fim: dict) -> None:
    assert fim["boomSettled"] == 1
    assert fim["boomText"] == "resposta a ok1"


def test_erro_no_comeco_da_rodada_ainda_manda_o_fim(fim: dict) -> None:
    assert fim["statusSettled"] == 1  # o fim sai (o motor e os ouvintes), mesmo sem resposta: a rodada nem chegou ao agente
    assert fim["statusText"] == ""


def test_pendente_sem_lateral_expira_pelo_prazo_de_inatividade(fim: dict) -> None:
    assert fim["pendingAtFirst"] == "running"
    assert fim["pendingAfterIdle"] == "failed"  # o timer leve encerra mesmo sem o tique do widget
