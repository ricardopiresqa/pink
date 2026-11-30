"""Sugestão de modelo quando o modelo e a reserva falham (Pink, card 1dfwh7kh4bu, owner 2026-11-29): pickSuggestion,
suggestModel (sim, não, sem ask, sem lista), __pinkAgentModelSwap gravando o model no arquivo do agente, agente do Pink
(membro) com confirm sim/não, Pink principal sem sugestão, e claude falso que falha → reserva → sugestão.

Fatos de tests/sugestao_driver.mjs (node): pasta temporária e PINK_CODING_AGENT_DIR isolado; servidor ACP falso
(tests/fake_acp.mjs). Não chama o opencode nem a rede.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "sugestao_driver.mjs"


@pytest.fixture(scope="module")
def sug() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD", "PINK_SUBAGENT_AGENT", "FAKE_ACP_BAD", "FAKE_ACP_OPTIONS", "FAKE_ACP_LIMIT", "FAKE_ACP_TEXT", "FAKE_ACP_TEXT_MODEL", "FAKE_ACP_DB")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=300,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# pickSuggestion
def test_pickSuggestion_prefere_big_pickle_depois_free_depois_o_primeiro(sug: dict) -> None:
    assert sug["pick"]["big"] == "opencode/big-pickle"
    assert sug["pick"]["free"] == "opencode/z-free"
    assert sug["pick"]["primeiro"] == "opencode/q"
    assert sug["pick"]["vazio"] is None
    assert sug["pick"]["todosTentados"] is None


# suggestModel: opencode
def test_sim_pergunta_uma_vez_com_titulo_e_tentados(sug: dict) -> None:
    s = sug["sim"]
    assert s["asked"] == 1
    assert s["title"] == "Os modelos de Teste Swap falharam"
    assert "Tentados: opencode/falha → opencode/falha2" in s["body"]
    assert "Trocar Teste Swap para opencode/big-pickle?" in s["body"]


def test_sim_roda_de_novo_no_sugerido_e_avisa(sug: dict) -> None:
    s = sug["sim"]
    assert s["stopReason"] == "stop" and s["answer"] is True
    assert s["notice"] is True  # "Trocado para opencode/big-pickle (aprovado)."
    assert s["agentModel"] == "opencode/big-pickle"


def test_sim_grava_o_modelo_no_arquivo_do_agente(sug: dict) -> None:
    assert sug["sim"]["fileModel"] == "opencode/big-pickle"


def test_nao_fica_o_erro_e_nada_muda(sug: dict) -> None:
    n = sug["nao"]
    assert n["asked"] == 1 and n["stopReason"] == "error" and n["hasError"] is True
    assert n["agentModel"] == "opencode/falha" and n["fileModel"] == "opencode/falha"


def test_sem_ask_fica_o_erro_sem_perguntar(sug: dict) -> None:
    s = sug["semAsk"]
    assert s["stopReason"] == "error" and s["agentModel"] == "opencode/falha" and s["fileModel"] == "opencode/falha"


def test_sem_lista_de_modelos_nao_pergunta(sug: dict) -> None:
    s = sug["semLista"]
    assert s["asked"] == 0 and s["stopReason"] == "error" and s["fileModel"] == "opencode/falha"


# __pinkAgentModelSwap
def test_swap_grava_no_arquivo_com_nome_sem_diferenciar_maiusculas(sug: dict) -> None:
    assert sug["swapArquivo"]["afterOk"] == "opencode/big-pickle"


def test_swap_recusa_referencia_invalida_e_mantem_o_arquivo(sug: dict) -> None:
    assert sug["swapArquivo"]["afterInvalid"] == "opencode/big-pickle"  # "x;y" (caractere fora da regra) não entra
    assert sug["swapArquivo"]["afterOpus"] == "opus"  # apelido sem provedor do claude grava


def test_swap_nao_mexe_na_reserva(sug: dict) -> None:
    assert sug["swapArquivo"]["fallbackKept"] == "opencode/falha2"


# agente do Pink (membro): modelo e reserva esgotados → confirm
def test_membro_sim_pergunta_e_grava_o_modelo_aprovado(sug: dict) -> None:
    m = sug["membroSim"]
    assert len(m["asked"]) == 1, "uma pergunta por pedido, não uma por falha"
    assert m["asked"][0]["title"] == "Os modelos de Conf falharam"
    assert "Trocar Conf para p/x?" in m["asked"][0]["body"]
    assert "p/x" in m["sets"]  # setModel no modelo aprovado
    assert m["r1"] is True and m["r2"] is True  # reserva e sim seguem o pedido
    assert m["r3"] is None and m["r4"] is None  # nova falha no mesmo pedido fica só com o erro
    assert sug["membroSimArquivo"] == "p/x"  # o aprovado grava no arquivo do agente


def test_membro_pedido_novo_pergunta_de_novo(sug: dict) -> None:
    assert len(sug["membroNovoPedido"]["asked"]) == 1


def test_membro_nao_nao_troca_nem_grava(sug: dict) -> None:
    m = sug["membroNao"]
    assert m["sets"] == ["p/m2"]  # só a reserva; o não não troca
    assert m["r2"] is None and m["r3"] is None
    assert sug["membroNaoArquivo"] == "p/m1"


def test_pink_principal_nao_recebe_sugestao(sug: dict) -> None:
    p = sug["principal"]
    assert p["asked"] == [] and p["sets"] == []


# claude falso: falha → reserva → sugestão
def test_claude_falso_pergunta_a_sugestao_depois_da_reserva(sug: dict) -> None:
    c = sug["claudeFalso"]
    assert c["asked"] == 1
    assert c["title"] == "Os modelos de Teste Swap falharam"
    assert c["body1"] == "Tentados: claude-x → claude-y"
    assert c["stopReason"] == "error"  # o claude falso falha de novo com a sugestão (opus)
    assert c["agentModel"] == "opus"


def test_claude_aprovado_grava_o_modelo_no_arquivo(sug: dict) -> None:
    # apelido do claude (opus) entra no arquivo do agente; a regex agora aceita ref sem provedor

    assert sug["claudeFalso"]["fileModel"] == "opus"
