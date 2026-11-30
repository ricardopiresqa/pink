"""Meus agentes, parte 2 (card 1dfwh7kh4bu): instruções pela tela, memória por agente, equipes, ferramentas do agente
principal, editar/apagar e a lateral com subagentes ao vivo. Fatos do tests/equipe2_driver.mjs (node); ambiente isolado
em pasta temporária (PINK_CODING_AGENT_DIR). O menu do /meus-agentes (Conversar, Editar, Trocar modelo, Renomear, Apagar)
não está coberto aqui: precisa de uma ui de menu falsa que o driver ainda não tem.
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
DRIVER = ROOT / "tests" / "equipe2_driver.mjs"
DEPS = Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules"))


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(DEPS)
    done = subprocess.run([node, str(DRIVER), str(EXT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# A1. setInstructions
def test_instrucoes_trocam_so_o_corpo_e_mantem_o_cabecalho(facts: dict) -> None:
    assert facts["instrHeadKept"] is True and facts["instrBodyNew"] is True
    assert facts["instrTmpLeft"] is False


def test_instrucoes_recusam_grande_segredo_e_sem_cabecalho(facts: dict) -> None:
    assert facts["instrTooBig"].startswith("✗") and "8192" in facts["instrTooBig"]
    assert facts["instrSecret"].startswith("✗")
    assert facts["instrNoHead"] == "✗ O arquivo do agente está sem cabeçalho."


def test_instrucoes_recusadas_nao_mexem_no_arquivo(facts: dict) -> None:
    assert facts["instrStillAfterErrors"] is True


# A2. memória por agente
def test_pasta_de_memoria_do_agente(facts: dict) -> None:
    assert facts["memDir"] is True


def test_memoria_do_agente_sai_da_marca_da_sessao(facts: dict) -> None:
    assert facts["memAgent"] == {"name": "QA", "dir": True}
    assert facts["memNone"] is None  # sessão sem marca usa a memória do projeto


# A3. equipes
def test_ler_equipes_ignora_entradas_malformadas(facts: dict) -> None:
    assert facts["readTeamsKeys"] == ["ok"]
    assert facts["readTeams"] == {"name": "Ok", "lead": "revisor", "members": ["tradutor"]}


@pytest.mark.parametrize("case", ["saveEmpty", "saveHidden", "saveLeadOut", "saveOnlyLead", "saveDup"])
def test_salvar_equipe_recusa_o_invalido(facts: dict, case: str) -> None:
    assert facts[case].startswith("✗"), facts[case]


def test_salvar_equipe_mantem_as_existentes_e_grava_atomico(facts: dict) -> None:
    assert facts["teamsKeepExisting"] == ["time-a", "time-b"]
    assert facts["teamsAfterSave"] == {"time-a": {"name": "Time A", "lead": "revisor", "members": ["tradutor"]}}
    assert facts["teamsTmpLeft"] is False


# A4. teamPrompt e boundTeam
def test_prompt_da_equipe_lista_membros_e_travas(facts: dict) -> None:
    assert facts["teamPrompt"] == {"list": True, "max3": True, "twice": True, "tag": True}


def test_bound_team_pega_a_ultima_marca(facts: dict) -> None:
    assert facts["boundTeam"] == ["y", None]


# A5. liveSteps
def test_passos_ao_vivo_mostram_ferramenta_e_texto_sem_escondidos(facts: dict) -> None:
    steps = facts["liveSteps"]
    assert steps[0] == "→ read src/a.ts"
    assert steps[1:3] == ["● linha 1", "● linha 2"]  # o caractere escondido saiu
    assert len([s for s in steps if s.startswith("●")]) == 6  # no máximo 6 linhas por texto
    assert all("\u200b" not in s for s in steps)


# A6. before_agent_start e abrir equipe
def test_before_agent_start_com_equipe_soma_lider_e_membros(facts: dict) -> None:
    b = facts["beforeTeam"]
    assert b == {"hasEquipe": True, "hasAgent": True, "startsBase": True}


def test_before_agent_start_so_com_agente_nao_soma_equipe(facts: dict) -> None:
    assert facts["beforeSolo"] == {"hasEquipe": False, "hasAgent": True}


def test_abrir_equipe_grava_lider_e_equipe_e_nomeia_a_sessao(facts: dict) -> None:
    assert facts["openTeam"]["entries"] == [{"type": "pink-meu-agente", "data": {"slug": "revisor", "team": "time-a"}}]
    assert facts["openTeam"]["info"] == "Equipe Time A"


# A7. lista da lateral com equipes primeiro
def test_lista_mostra_equipes_antes_dos_agentes(facts: dict) -> None:
    items = facts["ownList"]
    assert items[0] == {"slug": "equipe:time-a", "team": True, "name": "Time A"}
    assert [item["team"] for item in items[1:]] == [False, False, False]
    assert facts["ownTeamColor"]["model"] == "openrouter/anthropic/claude"  # modelo do líder


# B. pink-memory
def test_dir_for_usa_a_memoria_do_agente_e_do_projeto(facts: dict) -> None:
    assert facts["dirForAgent"] is True and facts["dirForProject"] is True


def test_indice_e_prompt_da_memoria_do_agente(facts: dict) -> None:
    assert facts["readIndexAgent"] is True
    assert facts["memoryPrompt"] is True  # "# Memória do agente QA (Pink)" e <memory-index>


def test_ferramenta_memory_grava_na_pasta_do_agente(facts: dict) -> None:
    assert facts["memSave"] == {"error": False, "inAgent": True, "inProject": False}


def test_ferramenta_memory_recusa_pasta_nao_confiavel(facts: dict) -> None:
    assert facts["memUntrusted"] == {"error": True, "written": False}


# C. lateral: subagentes ao vivo e ◆ da equipe
def test_track_subagent_marca_cada_item_com_o_id_e_o_indice(facts: dict) -> None:
    assert facts["trackLive"]["index1"] == {"id": "c1", "index": 1} and facts["trackLive"]["n"] == 2


def test_track_live_guarda_passos_e_apaga_no_fim(facts: dict) -> None:
    assert facts["liveSet"] is True and facts["liveCleared"] is True


def test_lateral_grava_hit_so_dos_subagentes_com_passos(facts: dict) -> None:
    assert facts["subHits"] == ["sub:0"]
    assert facts["subHeader"] is True


def test_equipe_aparece_com_losango(facts: dict) -> None:
    assert facts["teamDiamond"] is True


# D. ferramentas do agente principal (ctx falso)
def test_agente_criar_recusa_modelo_fora_da_lista(facts: dict) -> None:
    assert facts["toolModelo"].startswith("Modelo indisponível: nao/existe")


def test_agente_criar_sem_tela_nao_cria(facts: dict) -> None:
    assert facts["toolSemTela"] is True


def test_agente_criar_sem_aprovacao_nao_grava(facts: dict) -> None:
    assert facts["toolNaoAprovou"].startswith("A pessoa não aprovou")
    assert facts["toolNaoAprovouGravou"] is False


def test_agente_criar_com_segredo_nas_instrucoes_recusa(facts: dict) -> None:
    assert facts["toolSegredo"] is True


def test_agente_criar_aprovado_grava_com_instrucoes(facts: dict) -> None:
    assert facts["toolOk"] is False and facts["toolOkGravou"] is True


def test_agente_criar_nome_repetido_recusa(facts: dict) -> None:
    assert facts["toolDuplicado"] is True


def test_equipe_criar_acha_por_nome_sem_diferenciar_maiusculas(facts: dict) -> None:
    assert facts["equipeOk"] == "ok"
    assert facts["equipeCaseInsensitive"].startswith("A pessoa não aprovou")  # achou "qa" e "TRADUTOR"


def test_equipe_criar_lista_os_inexistentes(facts: dict) -> None:
    assert facts["equipeMissing"].startswith("Agentes que não existem: ninguem")


# E. editar e apagar
def test_set_field_troca_nome_e_modelo_mantendo_corpo_e_slug(facts: dict) -> None:
    assert facts["setFieldName"] is True and facts["setFieldModel"] is True


def test_set_field_acrescenta_linha_que_falta(facts: dict) -> None:
    assert facts["setFieldAdds"] is True


def test_set_field_sem_cabecalho_erra(facts: dict) -> None:
    assert facts["setFieldNoHead"] == "sem cabeçalho"


def test_plano_de_apagar_lidera_some_e_unico_membro_some_membro_sai(facts: dict) -> None:
    assert facts["deletePlan"] == {"drop": ["lead", "solo"], "trim": ["many"]}


def test_apagar_agente_remove_md_e_aplica_o_plano(facts: dict) -> None:
    assert facts["afterDeleteAgent"] == {"md": False, "teams": ["keep", "many"], "many": ["outro"]}


def test_apagar_equipe_remove_so_ela(facts: dict) -> None:
    assert facts["afterDeleteTeam"] == ["many"]
