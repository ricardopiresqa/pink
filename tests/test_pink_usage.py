"""/usage (extensions/pink-usage.ts, 1.0.66): quanto cada agente próprio, skill e servidor MCP gasta na sessão e o peso no contexto.
Driver: tests/usage_driver.mjs (entries falsos; sem chamada de modelo).

Cenários (Gherkin):

Funcionalidade: /usage

  Cenário: sessão vazia não lança e mostra "sem dados" em todas as seções
    Dado uma sessão sem mensagens
    Quando a pessoa roda /usage
    Então sai uma notificação de informação, sem exceção

  Cenário: /usage sem sessionManager e sem getCommands também não lança
  Cenário: argumento inesperado é recusado com aviso
  Cenário: tokens somam entrada e saída; custo aceita número ou { total }
  Cenário: servidor MCP é atribuído pelo nome mcp__<servidor>__<ferramenta>
  Cenário: agente próprio chamado pela principal tem o uso lido do resultado do subagente
  Cenário: entradas malformadas (nulas, sem role, tokens que não são número) não derrubam o relatório
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("usage_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("usage")
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


def test_sessao_vazia_nao_lanca(obs):
    assert "u1_threw" not in obs
    assert obs["u1_text"].startswith("Sessão: 0 tokens")
    assert obs["u1_text"].count("sem dados") == 4


def test_comando_com_sessao_vazia_notifica_uma_vez(obs):
    assert "u2_threw" not in obs and "u2b_threw" not in obs
    assert obs["u2_notes"] == 1 and obs["u2_level"] == "info"
    assert obs["u2b_notes"] == 1


def test_argumento_inesperado_e_recusado(obs):
    assert obs["u3_level"] == "warning"


def test_tokens_e_custo_da_sessao(obs):
    assert obs["u4_first_line"] == "Sessão: 153 tokens (entrada e saída) · custo $0.750"


def test_servidor_mcp_atribuido(obs):
    section = obs["u5_mcp_section"]
    assert "github" in section
    row = [l for l in section.splitlines() if l.startswith("github")][0]
    assert row.split()[1] == "1"  # uma chamada


def test_agente_proprio_com_uso_do_resultado_do_subagente(obs):
    row = obs["u6_agent_line"]
    assert row is not None
    cols = row.split()
    assert cols[1] == "1" and cols[2] == "15" and cols[3] == "$0.020"


def test_entradas_malformadas_nao_derrubam(obs):
    assert "u7_threw" not in obs
    assert obs["u7_text_head"].startswith("Sessão:")
