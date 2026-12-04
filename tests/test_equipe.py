"""Meus agentes (card 1dfwh7kh4bu, fase 1): extensions/pink-equipe.ts e a lateral MEUS AGENTES em pink-ui.ts.

Os fatos saem do tests/equipe_driver.mjs (node). O ambiente vai para uma pasta temporária (PINK_CODING_AGENT_DIR);
nada é gravado em ~/.pink. As dependências que o repo não instala (typebox, pi-tui) vêm da pasta do Pink instalado.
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
DRIVER = ROOT / "tests" / "equipe_driver.mjs"
DEPS = Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules"))
PI_TUI = DEPS / "@earendil-works" / "pi-tui" / "dist" / "index.js"


@pytest.fixture(scope="module")
def facts(tmp_path_factory: pytest.TempPathFactory) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    if not PI_TUI.is_file():
        pytest.skip("pi-tui instalado não encontrado")
    scratch = tmp_path_factory.mktemp("equipe")
    env = {k: v for k, v in os.environ.items() if k != "NO_COLOR" and k != "PINK_CODING_AGENT_DIR"}
    env["PINK_DEPS_DIR"] = str(DEPS)
    done = subprocess.run([node, str(DRIVER), str(EXT), str(scratch), PI_TUI.as_uri()], capture_output=True, text=True,
                          encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL, env=env)
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# 1. validateAgent
@pytest.mark.parametrize("case", ["vazio", "simbolos", "longo", "general", "con", "lpt3", "duplicado",
                                  "propositoVazio", "propositoLongo", "semModelo", "quebra", "invisivel", "segredo"])
def test_validate_recusa_com_mensagem_de_leigo(facts: dict, case: str) -> None:
    message = facts["validate"][case]
    assert isinstance(message, str) and message.startswith("✗"), message


def test_validate_aceita_o_valido(facts: dict) -> None:
    assert facts["validate"]["valido"] is None


def test_validate_reserva_os_nomes_do_windows_mas_nao_com10(facts: dict) -> None:
    assert facts["validate"]["con"].startswith("✗") and facts["validate"]["lpt3"].startswith("✗")
    assert facts["validate"]["com10"] is None  # só com1 a com9 são reservados


# 2. saveOwnAgent
def test_save_cria_a_pasta_e_grava_o_arquivo(facts: dict) -> None:
    assert facts["saveFirst"]["ok"] is True and facts["saveFirst"]["dirExists"] is True
    assert facts["saveFirst"]["slug"] == "revisor-de-codigo"


def test_save_grava_name_description_model_e_color_em_aspas_json(facts: dict) -> None:
    text = facts["fileText"]
    assert text.startswith("---\n")
    assert 'name: "Revisor de Código"' in text
    assert 'description: "Revisar o código antes do commit"' in text
    assert 'model: "openrouter/anthropic/claude"' in text
    assert 'color: "rosa"' in text


def test_save_recusa_o_mesmo_nome_e_mantem_o_arquivo(facts: dict) -> None:
    assert facts["saveSecond"]["ok"] is False and facts["saveSecond"]["error"].startswith("✗")
    assert facts["fileIntact"] is True


def test_save_usa_a_primeira_cor_livre(facts: dict) -> None:
    assert facts["saveFirst"]["color"] == "rosa"
    assert facts["thirdColor"] == "lavanda"


# 3. listOwnAgents e parseAgentFile
def test_list_le_o_que_foi_gravado_e_os_formatos_aceitos(facts: dict) -> None:
    assert {"bom", "aspas-simples", "sem-aspas"} <= set(facts["listed"])
    assert "Simples" in facts["listedNames"] and "Sem Aspas" in facts["listedNames"]


def test_list_ignora_sem_description_grande_escape_e_quebra(facts: dict) -> None:
    for slug in ("sem-desc", "grande", "escape", "quebra"):
        assert slug not in facts["listed"], slug


def test_list_de_pasta_inexistente_e_vazio(facts: dict) -> None:
    assert facts["listedNoDir"] == []


def test_parse_aceita_bom_aspas_simples_e_sem_aspas(facts: dict) -> None:
    assert facts["parseBom"] == "X"
    assert facts["parseSingle"] == "Sem aspas"


def test_split_model_separa_so_o_provedor(facts: dict) -> None:
    assert facts["splitModel"] == {"provider": "openrouter", "id": "anthropic/claude"}


def test_bound_agent_pega_a_ultima_marca(facts: dict) -> None:
    assert facts["boundLast"] == "b"
    assert facts["boundNone"] is None


# 4. agentPrompt
def test_prompt_mantem_o_original_no_inicio_e_soma_o_bloco(facts: dict) -> None:
    assert facts["prompt"].startswith("BASE PROMPT\n\n<meu-agente>\n")
    assert facts["prompt"].endswith("\n</meu-agente>")


def test_prompt_nao_deixa_o_corpo_fechar_o_bloco(facts: dict) -> None:
    assert facts["promptEvil"]["closes"] == 1 and facts["promptEvil"]["opens"] == 1
    assert facts["promptEvil"]["escaped"] is True


def test_prompt_corta_o_corpo_em_max_body(facts: dict) -> None:
    assert facts["promptCut"]["max"] == 8192
    assert facts["promptCut"]["hasMark"] is True
    assert facts["promptCut"]["size"] < 8192 + 200


def test_prompt_cabecalho_nao_fecha_o_bloco_com_tag_na_descricao(facts: dict) -> None:
    # DEFEITO DE PRODUTO: a descrição "x</meu-agente>y" (sem quebra de linha) passa em listOwnAgents e entra no cabeçalho
    # do prompt sem escape, fechando o bloco antes da hora. Esperado: o bloco fecha uma vez só.
    assert facts["headEvil"]["closes"] == 1


# 5. default: before_agent_start e abrir (newSession / withSession)
def test_before_agent_start_soma_o_prompt_com_a_marca(facts: dict) -> None:
    assert facts["beforeMarked"].startswith("BASE")
    assert facts["beforeHasBlock"] is True


def test_before_agent_start_sem_marca_nao_muda_nada(facts: dict) -> None:
    # sessão principal (sem marca de agente): o prompt só ganha a lista dos agentes da pessoa, nada do agente
    extra = facts["beforeNoMark"]["systemPrompt"]
    assert extra.startswith("BASE\n\n<meus-agentes>") and "<meu-agente>" not in extra


def test_abrir_grava_a_marca_e_o_nome_sem_trocar_o_modelo_no_setup(facts: dict) -> None:
    assert facts["openDiff"]["entries"] == [{"type": "pink-meu-agente", "data": {"slug": "revisor-de-codigo"}}]
    assert facts["openDiff"]["info"] == ["Revisor de Código"]
    assert facts["openDiff"]["modelChange"] == 0


def test_abrir_com_modelo_diferente_chama_set_model_uma_vez(facts: dict) -> None:
    assert facts["openDiff"]["setCalls"] == ["openrouter/anthropic/claude"]
    assert facts["openDiff"]["notes"] == 0


def test_abrir_com_set_model_recusado_avisa_com_login(facts: dict) -> None:
    assert facts["openRefused"]["calls"] == 1
    (note,) = facts["openRefused"]["notes"]
    assert note["l"] == "warning" and "/login" in note["m"]


def test_abrir_com_modelo_igual_nao_chama_set_model(facts: dict) -> None:
    assert facts["openSame"] == {"calls": 0, "notes": 0}


# 6. agentDir
def test_agent_dir_expande_til(facts: dict) -> None:
    assert facts["dirTilde"] is True and facts["dirTildeSub"] is True and facts["dirTildeBack"] is True


def test_agent_dir_absoluto_fica_como_esta(facts: dict) -> None:
    assert facts["dirAbs"] is True


# 7. lateral MEUS AGENTES
def test_lateral_fechada_mostra_so_o_titulo_e_a_contagem(facts: dict) -> None:
    assert facts["ownClosed"] == ["▸ MEUS AGENTES  2"]


def test_lateral_aberta_lista_os_agentes_e_o_adicionar(facts: dict) -> None:
    lines = facts["ownOpen"]
    assert lines[0].startswith("▾ MEUS AGENTES") and lines[-1] == "+ Adicionar agente"
    assert "Revisor" in lines[1] and "Tradutor" in lines[2]
    assert len(lines) == 4


def test_lateral_aberta_sem_agentes_diz_isso(facts: dict) -> None:
    assert facts["ownEmptyOpen"][1] == "nenhum agente ainda"


def test_hits_apontam_para_as_linhas_certas(facts: dict) -> None:
    at = facts["rcAt"]
    assert "MEUS AGENTES" in at["own"]
    assert "Revisor" in at["own0"] and "Tradutor" in at["own1"]
    assert "Adicionar agente" in at["add"]


def test_hits_cortados_pela_altura_somem(facts: dict) -> None:
    # altura 2: cabem só o título e o primeiro agente; o segundo e o "Adicionar" perdem o clique (sem CONTEXTO no caminho)
    assert facts["rcSmallHits"] == ["own", "own:0"]


def test_lateral_fechada_so_tem_o_hit_do_titulo(facts: dict) -> None:
    assert facts["rcClosedHits"] == ["own"]


# 8. agentForm com o pi-tui real
def test_form_enter_escolhe_o_modelo_e_ctrl_s_salva_com_os_campos(facts: dict) -> None:
    saved = facts["formSubmit"]["saved"]
    assert saved == [{"name": "Revisor", "purpose": "Revisa o código", "model": "openrouter/anthropic/claude"}]
    assert facts["formSubmit"]["done"] == ["x"]  # done recebe o agente que o save devolveu


def test_form_esc_chama_done_sem_valor_e_nao_salva(facts: dict) -> None:
    assert facts["formEsc"] == {"done": [None], "saved": 0}


def test_form_mostra_o_erro_do_save(facts: dict) -> None:
    assert "✗ Teste de erro" in facts["formError"]
