"""Modelo reserva (Pink 1.0.42, card 1dfwh7kh4bu): lista do agente (cabeçalho "fallback") e do Pink principal
(<pasta do agente>/reserva.json), falha de resposta, troca de modelo, /reserva e a troca "subagent-child-env".
Fatos de tests/reserva_driver.mjs (node). Ambiente isolado em pasta temporária. O item "Modelo reserva" do menu do
agente (pickChain com o menu) não está coberto aqui: precisa de uma ui de menu falsa que o driver ainda não tem.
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
DRIVER = ROOT / "tests" / "reserva_driver.mjs"
SUBAGENT_INDEX = ROOT / "out" / "work" / "package" / "examples" / "extensions" / "subagent" / "index.ts"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_SUBAGENT_AGENT")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(EXT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# 1. fallback no cabeçalho do agente
def test_cabecalho_le_a_linha_fallback(facts: dict) -> None:
    assert facts["parsedFallback"] == "a/b, c/d"


def test_lista_do_agente_sai_em_ordem_e_vazia_quando_nao_ha(facts: dict) -> None:
    assert facts["listEmpty"] == []
    assert facts["listFallback"] == ["a/b", "c/d"]


def test_set_field_troca_ou_acrescenta_o_fallback(facts: dict) -> None:
    assert facts["setFieldReplace"] == 'fallback: "z/q"' and facts["setFieldCount"] == 1
    assert facts["setFieldAdds"] is True


# 2. reserva do Pink principal
def test_arquivo_da_reserva_fica_na_pasta_do_agente(facts: dict) -> None:
    assert facts["reserveFileName"] == "reserva.json"


def test_ler_reserva_ignora_json_ruim_e_itens_sem_barra(facts: dict) -> None:
    assert facts["readMissing"] == []
    assert facts["readBad"] == []
    assert facts["readFiltered"] == ["p/m1", "p/m2"]


def test_salvar_reserva_grava_principal_sem_tmp(facts: dict) -> None:
    assert facts["saved"] == {"principal": ["p/m1", "p/m2"]}
    assert facts["savedTmpLeft"] is False


# 3. nextFallback e failedEntry
def test_proximo_da_lista_que_nao_foi_tentado(facts: dict) -> None:
    assert facts["next"] == "c/d"
    assert facts["nextNone"] is None


def test_falha_de_resposta_aponta_a_entrada_do_erro(facts: dict) -> None:
    assert facts["failed"] == {"id": "e2", "error": "rate limit exceeded"}


def test_estouro_de_contexto_e_resposta_sem_erro_nao_trocam_modelo(facts: dict) -> None:
    assert "failedOverflow" not in facts  # undefined: não é falha de modelo
    assert facts["failedNotError"] is None


# 4. agent_before_settle e a ordem dos modelos
def test_resposta_ok_nao_troca(facts: dict) -> None:
    assert facts["settleOk"] is None


def test_falha_troca_para_o_primeiro_da_reserva_e_remove_a_resposta_com_erro(facts: dict) -> None:
    first = facts["settleFirst"]
    assert first["set"] == ["p/m1"]
    assert first["cont"] is True
    assert first["entries"] == [{"type": "context_edit", "targetId": "e2", "replacement": None}]


def test_modelo_recusado_pelo_login_pula_para_o_proximo(facts: dict) -> None:
    assert facts["settleSkipsRefused"]["set"] == ["p/m1", "p/m2"]


def test_modelo_inexistente_pula(facts: dict) -> None:
    assert facts["settleSkipsMissing"]["set"] == ["p/m2"]
    assert facts["settleSkipsMissing"]["cont"] is True


def test_lista_vazia_nao_faz_nada(facts: dict) -> None:
    assert facts["settleEmpty"] is None


def test_mesmo_pedido_nao_repete_modelo_e_pedido_novo_zera(facts: dict) -> None:
    assert facts["resetPerRequest"]["sameRequest"] == ["p/m1", "p/m2"]  # o segundo erro do mesmo pedido vai para m2
    assert facts["resetPerRequest"]["afterUser"] == ["p/m1"]  # a mensagem do usuário zera a lista


def test_membro_usa_a_lista_do_proprio_agente_sem_diferenciar_maiusculas(facts: dict) -> None:
    assert facts["memberOwnList"] == ["p/m1"]  # PINK_SUBAGENT_AGENT="QA" e agente "QA" com fallback p/m1


def test_membro_sem_lista_propria_usa_a_reserva_principal(facts: dict) -> None:
    assert facts["memberNoListUsesMain"] == ["p/m2"]


# 5. /reserva
def test_reserva_escolhe_um_a_um_e_salva(facts: dict) -> None:
    assert facts["reservaSaved"] == ["p/m1", "p/m2"]


def test_sem_reserva_limpa(facts: dict) -> None:
    assert facts["reservaCleared"] == []


# 6. troca subagent-child-env no pacote construído
def test_filho_do_subagente_recebe_o_nome_do_agente() -> None:
    if not SUBAGENT_INDEX.is_file():
        pytest.skip("pacote construído não encontrado (rode build_pink.py)")
    text = SUBAGENT_INDEX.read_text(encoding="utf-8")
    assert text.count('env: { ...process.env, PINK_SUBAGENT: "1", PINK_SUBAGENT_AGENT: agent.name },') == 1
