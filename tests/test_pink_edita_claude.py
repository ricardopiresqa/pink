"""edita em pink_tarefa (extensions/pink-mcp-server.mjs): a edição liga só com true literal; o claude sem edita
tem só as três ferramentas do Thoth; codex e opencode não mudam. Sem claude real, sem PTY (tests/edita_claude_driver.mjs).
"""
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "edita_claude_driver.mjs"
SERVER = ROOT / "extensions" / "pink-mcp-server.mjs"
# nomes de persona que não podem aparecer na description da ferramenta (o agente escolhe pelo nome de MEUS AGENTES)
PERSONAS = ["cloud", "tifa", "cid", "argus", "sephiroth", "yuffie", "renoir", "maelle", "esquie", "luccia", "nikki",
            "cenobia", "quadratus", "glenn", "monoco", "dirge", "valus", "kuromori", "celosia", "avion", "pelagia",
            "hydrus", "phaedra", "aerith", "basaran", "gaius", "malus", "vincent", "red-xiii"]


@pytest.fixture(scope="module")
def out(tmp_path_factory):
    scratch = tmp_path_factory.mktemp("edita")
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_THOTH_MCP_NAME")}
    env["PINK_DEPS_DIR"] = env.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    run = subprocess.run(["node", str(DRIVER), str(ROOT), str(scratch)], capture_output=True, text=True,
                         encoding="utf-8", timeout=120, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads(run.stdout.strip().splitlines()[-1])


def test_1_claude_sem_edita_so_as_tres_ferramentas_e_sem_permissao(out):
    assert out["semEdita"]["temPermissao"] is False
    assert out["semEdita"]["allowedExatas"] is True
    assert out["semEdita"]["chamadas"] == 1


def test_2_claude_com_edita_acceptedits_antes_de_disallowed_e_allowed_por_ultimo(out):
    assert out["comEdita"]["acceptEdits"] is True
    assert out["comEdita"]["ordem"] is True
    assert out["comEdita"]["allowedUltimo"] is True
    assert out["comEdita"]["disallowedPink"] is True


def test_3_nenhuma_ferramenta_com_asterisco_nem_fora_da_lista(out):
    assert out["curinga"]["asterisco"] is False
    assert out["curinga"]["foraDaLista"] is False


def test_4_nome_invalido_recusa_o_claude_e_a_reserva_segue(out):
    for caso in ("espaco", "asterisco", "parenteses"):
        assert out["nomeInvalido"][caso]["claudeNaoRodou"] is True, caso
        assert out["nomeInvalido"][caso]["reservaRodou"] is True, caso
        assert out["nomeInvalido"][caso]["erroFinal"] is False, caso


def test_4c_nome_valido_personalizado_vira_as_ferramentas_com_o_mesmo_formato(out):
    assert out["nomeValido"]["allowed"] is True


def test_4b_regex_dos_nomes_aceita_a_lista_e_recusa_espaco_asterisco_parenteses(out):
    assert out["regex"]["aceita"] is True
    assert out["regex"]["recusa"] is True


def test_5_so_true_literal_liga_a_edicao(out):
    assert out["edita"]["valores"] == [True, False, False, False, False, False]
    assert out["edita"]["soTrueLiga"] is True


def test_6_opencode_nao_muda_com_edita(out):
    assert out["outrosCli"]["opencodeIgual"] is True
    assert out["outrosCli"]["opencodeSemFlag"] is True


def test_6b_codex_sem_edita_read_only_e_com_edita_workspace_write(out):
    # decisão do dono: sem edita o codex é read-only; com edita, workspace-write (substitui o item 6 original)
    sem = out["outrosCli"]["codexSemEdita"]
    com = out["outrosCli"]["codexComEdita"]
    assert "-s read-only" in sem, sem
    assert "-s workspace-write" in com, com
    assert "workspace-write" not in sem and "read-only" not in com


def test_7_description_nao_cita_nome_de_agente():
    fonte = SERVER.read_text(encoding="utf-8")
    m = re.search(r'description: "(Entrega uma tarefa ao Pink[^"]*)"', fonte)
    assert m, "description de pink_tarefa não achada"
    texto = m.group(1).lower()
    achados = [p for p in PERSONAS if re.search(rf"(?<![\w-]){re.escape(p)}(?![\w-])", texto)]
    assert achados == [], f"description cita persona: {achados}"


def test_7b_description_nao_diz_que_o_codex_grava_sem_edita():
    # defeito de texto: a description diz "o codex já grava na pasta de trabalho", mas sem edita o código usa -s read-only
    fonte = SERVER.read_text(encoding="utf-8")
    m = re.search(r'description: "(Entrega uma tarefa ao Pink[^"]*)"', fonte)
    assert m and "o codex já grava na pasta de trabalho" not in m.group(1), "description afirma gravação do codex sem edita"


def test_9_pink_nativo_nao_leva_tools_com_nem_sem_edita(out):
    # decisão do Cloud (após o Argus): --tools tirava memória, subagentes e MCPs; o Pink nativo não leva a flag
    assert out["nativo"]["semTools"] is True
    assert out["nativo"]["comTools"] is True


def test_9b_pink_nativo_traz_a_ressalva_com_ou_sem_edita_e_na_reserva(out):
    assert out["nativo"]["ressalvaSem"] is True
    assert out["nativo"]["ressalvaCom"] is True
    assert out["nativo"]["ressalvaReserva"] is True


def test_10_opencode_traz_a_ressalva_em_todo_caso_e_na_reserva(out):
    assert out["ressalvaOpencode"] == {"semEdita": True, "comEdita": True, "reserva": True}


def test_7c_description_diz_quem_impoe_edita():
    fonte = SERVER.read_text(encoding="utf-8")
    m = re.search(r'description: "(Entrega uma tarefa ao Pink[^"]*)"', fonte)
    assert m
    texto = m.group(1)
    # decisão do Cloud: edita é imposto só no claude e no codex; no Pink nativo e no opencode não é imposto
    for trecho in ("imposto só no claude (permissão de edição) e no codex", "no Pink nativo e no opencode não é imposto"):
        assert trecho in texto, trecho


def test_7d_description_diz_onde_as_skills_valem():
    # pedido do coordenador (2026-12-12): skills valem no Pink nativo; nos modelos externos não são aplicadas e a resposta avisa
    fonte = SERVER.read_text(encoding="utf-8")
    m = re.search(r'description: "(Entrega uma tarefa ao Pink[^"]*)"', fonte)
    assert m
    texto = m.group(1)
    for trecho in (
        "as skills valem no Pink nativo",
        "nos modelos externos (claude, codex, opencode) elas não são aplicadas e a resposta avisa",
    ):
        assert trecho in texto, trecho


def test_8_reserva_repassa_edita_em_todas_as_tentativas(out):
    assert out["reserva"]["tentativas"] == ["claude.exe", "claude.exe", "codex.exe"]
    assert out["reserva"]["comEditaEmTodas"] is True
    assert out["reserva"]["semEditaEmTodas"] is True
    assert out["reserva"]["terminou"] is True
