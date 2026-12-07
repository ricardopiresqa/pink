"""Plano B do clique em MEUS AGENTES (Pink): ctx velho não engole o clique (owner 2026-12-07).

Cenários (Gherkin):

Funcionalidade: clique em MEUS AGENTES tenta de novo quando o ctx da sessão está velho

  Cenário: ctx velho no watch direto cai no watchIn com o ctx da tela
    Dado um agente meu rodando e __pinkAgentClick.watch rejeitando com "ctx is stale"
    Quando a pessoa clica nele
    Então watchIn é chamado uma vez com o ctx desta tela e com o mesmo id/index, e a caixa fica vazia

  Cenário: watchIn também falhando cai no comando /acompanhar
    Dado watch e watchIn rejeitando
    Quando a pessoa clica no agente rodando
    Então a caixa recebe "/acompanhar ag1 2"

  Cenário: watch que devolve false cai no plano B
    Dado watch devolvendo false e watchIn dando certo
    Quando a pessoa clica no agente rodando
    Então watchIn é chamado uma vez e nada vai para a caixa

  Cenário: watch false e sem watchIn vai para o comando
    Dado watch devolvendo false e nenhum watchIn
    Quando a pessoa clica no agente rodando
    Então a caixa recebe "/acompanhar ag1 2"

  Cenário: watch e watchIn devolvendo false vai para o comando
    Dado watch e watchIn devolvendo false
    Quando a pessoa clica no agente rodando
    Então a caixa recebe "/acompanhar ag1 2"

  Cenário: open rejeitado roda /meus-agentes abrir
    Dado um agente meu parado e __pinkAgentClick.open rejeitando
    Quando a pessoa clica nele
    Então a caixa recebe "/meus-agentes abrir revisor"

  Cenário: sem open (fora do mux) roda o comando direto
    Dado um agente meu parado sem __pinkAgentClick.open
    Quando a pessoa clica nele
    Então a caixa recebe "/meus-agentes abrir revisor"

  Cenário: caminho feliz não chama fallback
    Dado watch resolvendo sem false (janela fechada pela pessoa)
    Quando a pessoa clica no agente rodando
    Então watchIn não é chamado e a caixa fica vazia

  Cenário: open feliz não roda comando
    Dado open resolvendo
    Quando a pessoa clica no agente parado
    Então a caixa fica vazia

  Cenário: sem __pinkAgentClick cai no comando (caminho antigo)
    Quando a pessoa clica no agente rodando sem o atalho global
    Então a caixa recebe "/acompanhar ag1 2"

Fatos de tests/clique_fallback_driver.mjs (node), que roda extensions/pink-ui.ts com editor falso e
PINK_CODING_AGENT_DIR numa pasta temporária. Não roda agente de verdade.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "clique_fallback_driver.mjs"


@pytest.fixture(scope="module")
def fallback() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_ctx_velho_no_watch_cai_no_watchin_com_o_ctx_da_tela(fallback: dict) -> None:
    assert fallback["ctxVelhoCaiNoWatchIn"] == {"typed": [], "watchInCalls": 1, "args": {"sameCtx": True, "id": "ag1", "index": 2}}


def test_watchin_falhando_cai_no_comando_acompanhar(fallback: dict) -> None:
    assert fallback["watchInFalhaCaiNoComando"] == ["/acompanhar ag1 2"]


def test_watch_que_devolve_false_cai_no_plano_b(fallback: dict) -> None:
    assert fallback["watchFalseCaiNoPlanoB"] == {"typed": [], "watchInCalls": 1}


def test_watch_false_sem_watchin_vai_para_o_comando(fallback: dict) -> None:
    assert fallback["watchFalseSemWatchIn"] == ["/acompanhar ag1 2"]


def test_watch_e_watchin_false_vao_para_o_comando(fallback: dict) -> None:
    assert fallback["watchFalseWatchInFalseComando"] == ["/acompanhar ag1 2"]


def test_open_rejeitado_roda_meus_agentes_abrir(fallback: dict) -> None:
    assert fallback["openRejeitadoRodaMeusAgentes"] == ["/meus-agentes abrir revisor"]


def test_sem_open_roda_o_comando_direto(fallback: dict) -> None:
    assert fallback["semOpenRodaMeusAgentes"] == ["/meus-agentes abrir revisor"]


def test_caminho_feliz_nao_chama_fallback(fallback: dict) -> None:
    assert fallback["caminhoFelizNaoChamaFallback"] == {"typed": [], "watchInCalls": 0}


def test_open_feliz_nao_roda_comando(fallback: dict) -> None:
    assert fallback["openFelizNaoRodaComando"] == []


def test_sem_atalho_global_cai_no_comando(fallback: dict) -> None:
    assert fallback["semDiretoRodaComando"] == ["/acompanhar ag1 2"]
