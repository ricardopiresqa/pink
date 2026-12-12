"""Subagentes do claude no Pink (extensions/pink-external-agents.ts): --agents, regras de roteamento, nomes, registro,
delegação, rótulo padrão e o painel (6 cenários). Sem claude real, sem PTY: tests/agentes_claude_driver.mjs.
Os nomes de agentes e personas são fixtures criadas na pasta temporária do driver.
"""
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "agentes_claude_driver.mjs"
SERVER = ROOT / "extensions" / "pink-mcp-server.mjs"
EXTERNAL = ROOT / "extensions" / "pink-external-agents.ts"


def _env():
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_THOTH_MCP_NAME", "PINK_MCP_TIMEOUT_MS", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = env.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    return env


@pytest.fixture(scope="module")
def out(tmp_path_factory):
    scratch = tmp_path_factory.mktemp("agentes")
    run = subprocess.run(["node", str(DRIVER), str(ROOT), str(scratch)], capture_output=True, text=True,
                         encoding="utf-8", timeout=180, check=False, env=_env(), cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads(run.stdout.strip().splitlines()[-1])


# --- as 4 regras de roteamento no JSON gerado (--agents) ---

def test_r1_agente_do_pink_vira_subagente_com_o_proprio_nome(out):
    assert out["regra1_agenteDoPink"]["existe"] is True
    assert out["regra1_agenteDoPink"]["prompt"] is True
    assert out["regra1_agenteDoPink"]["tools"] == '["mcp__pink__pink_tarefa"]'


def test_r2_persona_thoth_com_o_thoth_ligado_vira_thoth_slug_sem_prefixo_na_chamada(out):
    assert out["regra2_personaComThoth"]["chave"] is True
    assert out["regra2_personaComThoth"]["promptSemPrefixo"] is True


def test_r3_thoth_desligado_nao_gera_nenhum_thoth_e_o_pink_segue(out):
    assert out["regra3_thothDesligado"]["semThothStar"] is True
    assert out["regra3_thothDesligado"]["pinkSeguem"] is True


def test_r4_colisao_thoth_x_com_agente_do_pink_fica_o_do_pink_e_a_persona_e_pulada(out):
    assert out["regra4_colisao"]["descricaoDoPink"] == "Agente do Pink com nome de persona."
    assert out["regra4_colisao"]["pulou"] is True


# --- nomes: repetido, acento, 64 e 65 caracteres, slug do Thoth ---

def test_n1_duplicata_exata_pula_as_duas(out):
    # decisão nova: nome igual em dois agentes não escolhe um; os dois são pulados e vão ao registro
    assert out["nomes"]["repetidoAmbosPulados"] is True


def test_n7_ambiguo_por_caixa_o_primeiro_entra_e_o_segundo_e_pulado(out):
    # alpha.md com name "Beta" e outro.md com name "ALPHA": "alpha" resolve os dois pelo arquivo/nome, então o segundo pula
    assert out["ambiguo"]["betaEntra"] is True
    assert out["ambiguo"]["alphaPulado"] is True


def test_n8_nome_do_arquivo_sem_md_resolve_o_agente(out):
    assert out["resolveArquivo"]["semMd"] is True
    assert out["resolveArquivo"]["quantos"] == 2


def test_n9_ambiguo_vai_ao_registro_de_pulados(out):
    assert out["registroAmbiguo"] is True


def test_n2_nome_com_acento_e_pulado(out):
    assert out["nomes"]["acentoPulado"] is True


def test_n3_nome_de_64_caracteres_e_aceito(out):
    assert out["nomes"]["limite64Aceito"] is True


def test_n4_nome_de_65_caracteres_e_pulado(out):
    assert out["nomes"]["limite65Pulado"] is True


def test_n5_persona_com_acento_no_slug_e_pulada(out):
    assert out["nomes"]["personaAcentoPulada"] is True


def test_n6_slug_do_thoth_no_limite_de_41_e_aceito_e_42_e_pulado(out):
    assert out["nomes"]["slugNoLimiteAceito"] is True
    assert out["nomes"]["slugAcimaPulado"] is True


# --- registro dos pulados e ausência de --agents ---

def test_g1_pulados_vao_ao_registro_com_data_e_formato(out):
    assert out["registro"]["linhasAposDois"] >= 2
    assert out["registro"]["dataIso"] is True
    assert out["registro"]["formato"] is True


def test_g2_sem_mcp_do_pink_nao_ha_agents(out):
    assert out["semMcpPink"]["temAgents"] is False


def test_g3_sem_definicoes_nao_ha_agents(out):
    assert out["semDefinicoes"]["temAgents"] is False


# --- delegação e skills no prompt do Pink ---

def test_d1_bloco_delegacao_so_com_o_servidor_do_pink(out):
    assert out["delegacao"]["comBloco"] is True
    assert out["delegacao"]["semBloco"] is True


def test_d2_skills_do_pink_entram_com_a_nota_de_leitura(out):
    assert out["notaSkills"]["bloco"] is True


# --- rótulo padrão ---

def test_l1_subagente_sem_tipo_vem_com_o_rotulo_subagente_e_nao_general_purpose(out):
    assert out["rotulo"]["padrao"] == "subagente"


# --- painel: 6 cenários ---

def test_p1_chamada_direta_aparece_com_o_nome_do_agente_em_execucao(out):
    assert out["painel"]["p1_nomeDoAgente"] == {"agente": "revisor-x", "direto": True, "estado": "running"}


def test_p2_chamada_direta_sem_agente_aparece_como_pink(out):
    assert out["painel"]["p2_semAgenteVaiComoPink"] == {"agente": "Pink", "direto": True}


def test_p3_resultado_ok_fecha_so_a_linha_daquele_id(out):
    assert out["painel"]["p3_okFechaSoEsse"] == {"p1": "done", "p2": "running"}


def test_p4_resultado_com_erro_marca_so_o_id_dele(out):
    assert out["painel"]["p4_erroPorId"] == {"p1": "done", "p2": "failed"}


def test_p5_direta_no_turno_principal_aparece_mesmo_com_agent_aberto(out):
    # Agent em segundo plano aberto na mesma mensagem: a chamada direta (sem parent) entra na lateral
    assert out["painel"]["p5_semDuplicarNoAgente"]["chaves"] == "p5,w5"
    assert out["painel"]["p5_semDuplicarNoAgente"]["wrapper"] is True


def test_p5b_com_parent_de_agent_aberto_nao_aparece(out):
    assert out["painel"]["p5_semDuplicarNoAgente"]["comParentAbertoNaoAparece"] is True


def test_p6_fechamento_do_processo_marca_x_e_apaga_a_pasta_temporaria(out):
    assert out["painel"]["p6_fechamentoDoProcesso"]["estado"] == "failed"
    assert out["painel"]["p6_fechamentoDoProcesso"]["temFim"] is True
    assert out["painel"]["p6_fechamentoDoProcesso"]["pastaApagada"] is True


# --- timeout do MCP: valores fora de 1000..960000 viram padrão com aviso ---

def _aviso_do_timeout(valor):
    env = _env()
    if valor is None:
        env.pop("PINK_MCP_TIMEOUT_MS", None)
    else:
        env["PINK_MCP_TIMEOUT_MS"] = valor
    code = f"import({json.dumps((SERVER).as_uri())});"
    run = subprocess.run(["node", "-e", code], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-800:]
    return "inválido" in run.stderr


@pytest.mark.parametrize("valor", ["999", "960001", "abc", "1.5"])
def test_t1_valor_fora_da_faixa_avisa_e_vale_o_padrao(valor):
    assert _aviso_do_timeout(valor) is True


@pytest.mark.parametrize("valor", ["1000", "960000", None])
def test_t2_valor_na_faixa_ou_ausente_nao_avisa(valor):
    assert _aviso_do_timeout(valor) is False


# --- leitura: o que só se confirma olhando o código (a lateral não é executada aqui) ---

def test_x1_leitura_o_nome_padrao_do_subagente_e_subagente_no_codigo():
    texto = EXTERNAL.read_text(encoding="utf-8")
    assert 'String(agent || "subagente")' in texto
    assert '"general-purpose"' not in texto.split("export function subagentStart")[1].split("export function subagentEnd")[0]


def test_x2_leitura_a_definicao_do_pink_nao_usa_persona_fixa():
    texto = EXTERNAL.read_text(encoding="utf-8")
    trecho = texto.split("export function definicoesClaude")[1].split("function registrarPulados")[0]
    assert not re.search(r'"(cloud|tifa|cid|argus|sephiroth|yuffie|renoir|maelle)"', trecho)
