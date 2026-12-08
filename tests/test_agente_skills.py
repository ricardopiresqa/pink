"""Meus agentes, skills do agente (extensions/pink-equipe.ts): cabeçalho skills, skillsText, agentPrompt, setField,
agente_criar e o hook before_agent_start (vinculado e membro). Fatos do tests/agente_skills_driver.mjs (node); o
ambiente vai para uma pasta temporária (PINK_CODING_AGENT_DIR), nunca ~/.pink.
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
DRIVER = ROOT / "tests" / "agente_skills_driver.mjs"
DEPS = Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules"))
ELL = "\u2026"
LT = "\u2039"


@pytest.fixture(scope="module")
def facts(tmp_path_factory: pytest.TempPathFactory) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    if not (DEPS / "typebox").is_dir():
        pytest.skip("typebox instalado não encontrado")
    scratch = tmp_path_factory.mktemp("agente-skills")
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(DEPS)
    done = subprocess.run([node, str(DRIVER), str(EXT), str(scratch)], capture_output=True, text=True,
                          encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL, env=env)
    assert done.returncode == 0, done.stderr[-800:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_ambiente_isolado_na_pasta_temporaria(facts: dict) -> None:
    assert facts["isolated"] is True


# 1. parse e listagem
def test_agente_sem_o_campo_skills_lista_vazio(facts: dict) -> None:
    assert facts["skillsSem"] == []
    assert facts["parseSem"] in (None, "")


def test_skills_do_cabecalho_viram_lista(facts: dict) -> None:
    assert facts["skillsCom"] == ["qa", "revisao-codigo"]
    assert facts["parseCom"] == "qa, x"


def test_nomes_invalidos_sao_descartados(facts: dict) -> None:
    # ../x, Maiuscula, com espaco e -inicio saem; ok-nome e a (um caractere) ficam
    assert facts["skillsInv"] == ["ok-nome", "a"]


def test_limite_de_cinco_skills_depois_de_filtrar(facts: dict) -> None:
    # "x!" é inválida e não conta; a1..a5 ficam, a6 e a7 cortadas
    assert facts["skillsLim"] == ["a1", "a2", "a3", "a4", "a5"]


def test_tamanho_do_nome_64_passa_65_nao(facts: dict) -> None:
    assert facts["skillsTam"] == ["a" + "b" * 63]


# 2. skillsText
def test_skills_text_le_o_skill_md_da_pasta_temporaria(facts: dict) -> None:
    ok = facts["stOk"]
    assert ok["startsBlock"] is True and ok["tag"] is True and ok["body"] is True
    assert ok["missing"] == []


def test_skill_nao_instalada_vai_para_missing(facts: dict) -> None:
    assert facts["stMissing"] == {"text": "", "missing": ["nao-existe"]}


def test_corte_de_20kb_somado_entre_as_skills(facts: dict) -> None:
    corte = facts["corte"]
    assert corte["alfaLen"] == 15000  # cabe inteiro
    assert corte["betaCut"] is True and corte["betaBody"] == 20480 - 15000  # o resto do limite, com a marca
    assert corte["missing"] == []


def test_corte_de_20kb_numa_skill_so(facts: dict) -> None:
    assert facts["corteUnico"] == {"body": 20480, "cut": True}


def test_tag_de_fechamento_dentro_da_skill_e_neutralizada(facts: dict) -> None:
    tag = facts["tag"]
    assert tag["closeMeuSkill"] == 1 and tag["openMeuSkill"] == 1  # só o bloco real
    assert tag["rawAgente"] is False and tag["neutralAgente"] is True
    assert tag["neutralUpper"] is True


def test_arquivo_maior_que_256kb_e_ignorado(facts: dict) -> None:
    assert facts["grande"] == {"text": "", "missing": ["grande"]}


def test_path_com_dois_pontos_e_ignorado(facts: dict) -> None:
    assert facts["escape"]["exists"] is True  # o arquivo existe; o caminho com ".." é que não conta
    assert facts["escape"]["text"] == "" and facts["escape"]["missing"] == ["escape"]


def test_arquivo_que_nao_se_chama_skill_md_e_ignorado(facts: dict) -> None:
    assert facts["readme"] == {"text": "", "missing": ["readme"]}


def test_fonte_que_nao_e_skill_e_ignorada(facts: dict) -> None:
    assert facts["outraFonte"] == {"text": "", "missing": ["qa"]}


def test_skills_text_nunca_lanca(facts: dict) -> None:
    naoLanca = facts["naoLanca"]
    assert naoLanca["threw"] is False
    assert naoLanca["hasQa"] is True  # a skill válida ao lado das quebradas ainda entra
    # pasta no lugar do SKILL.md (ilegível), nome vazio, número e entradas nulas viram missing
    assert naoLanca["missing"] == ["pasta", "", "5"]
    assert facts["vazio"] == {"text": "", "missing": []}


# 3. agentPrompt
def test_prompt_com_skills_poe_o_bloco_depois_do_fechamento(facts: dict) -> None:
    com = facts["promptCom"]
    assert com["apos"] is True and com["depoisDoFecho"] is True and com["fechos"] == 1


def test_prompt_sem_skills_fica_como_antes(facts: dict) -> None:
    sem = facts["promptSem"]
    assert sem["igual"] is True and sem["inicio"] is True and sem["fim"] is True and sem["semBloco"] is True


# 4. setField
def test_set_field_grava_e_relê(facts: dict) -> None:
    sf = facts["setField"]
    assert sf["lido"] == ["qa", "outra"] and sf["linha"] is True
    assert sf["linhas"] == 1 and sf["corpo"] is True  # uma linha só, corpo preservado


def test_set_field_troca_e_limpa(facts: dict) -> None:
    sf = facts["setField"]
    assert sf["trocado"] == ["so-uma"] and sf["linhasTrocado"] == 1
    assert sf["vazio"] == []


# 5. agente_criar
def test_criar_recusa_skill_nao_instalada_com_mensagem(facts: dict) -> None:
    ausente = facts["criarAusente"]
    assert "Skill não instalada no Pink: fantasma" in ausente["texto"]
    assert ausente["confirms"] == 0 and ausente["arquivo"] is False


def test_criar_com_skill_instalada_grava_e_aparece_na_confirmacao(facts: dict) -> None:
    ok = facts["criarOk"]
    assert "criado" in ok["texto"]
    assert ok["confirmaSkills"] is True  # a pergunta de confirmação lista "Skills: qa"
    assert ok["lido"] == ["qa"] and ok["linha"] is True


# 6. before_agent_start
def test_hook_do_agente_vinculado_injeta_a_skill(facts: dict) -> None:
    vinc = facts["hookVinculado"]
    assert vinc["temSkill"] is True and vinc["ordem"] is True
    assert vinc["avisos"] == 0


def test_hook_do_membro_injeta_a_skill_sem_meu_agente(facts: dict) -> None:
    membro = facts["hookMembro"]
    assert membro["temSkill"] is True and membro["semMeuAgente"] is True and membro["prefixo"] is True


def test_hook_com_skill_ausente_avisa_e_nao_quebra(facts: dict) -> None:
    aus = facts["hookAusente"]
    assert aus["threw"] is False and aus["temSkill"] is True  # segue com a skill que existe
    assert aus["avisos"] == 1


def test_hook_do_membro_so_com_skill_ausente_avisa_e_nao_muda_o_prompt(facts: dict) -> None:
    mem = facts["hookMembroAusente"]
    assert mem["threw"] is False
    assert mem["resultado"] is None  # nada a somar ao prompt
    assert mem["avisos"] == 1

