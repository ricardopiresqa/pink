# ruff: noqa: E501
"""pink_pergunta (card 1dfwh7kkhrk, owner 2026-12-11: "era pra vc ter colocado as respostas clicáveis"): o /agente com
claude -p não tem o AskUserQuestion; a pergunta com opções vai pelo MCP "pink" até a janela do Pink.

Gherkin:
  Funcionalidade: a pergunta do agente aparece como opções clicáveis na janela do Pink
    Cenário: escolher uma opção devolve a escolha como texto
      Dado a janela do Pink com as opções "Commit e push agora", "Só commit", "Eu faço"
      Quando a pessoa escolhe "Só commit"
      Então o texto volta "A pessoa escolheu: Só commit"
    Cenário: "Outra resposta" com texto devolve o texto
      Quando a pessoa escolhe "Outra resposta (escrever)" e digita "espera a revisão"
      Então o texto volta "A pessoa respondeu: espera a revisão"
    Cenário: "Outra resposta" sem texto ou fechar sem escolher não é aceite
      Quando a pessoa escolhe "Outra resposta (escrever)" e digita só espaços, ou fecha a janela
      Então o texto diz que a pessoa fechou sem responder, sem isError
    Cenário: sem pergunta ou sem opções devolve erro
      Quando a chamada vem sem "pergunta", ou com opções vazias ou que não são lista
      Então isError é verdadeiro
    Cenário: sem UI (pink -p) devolve erro pedindo a pergunta em texto
      Quando o Pink não tem janela (hasUI falso, ou sem select)
      Então isError é verdadeiro e o texto manda perguntar em texto
    Cenário: mais de 6 opções são cortadas em 6 (mais a outra resposta)
      Quando a chamada traz 8 opções
      Então a janela recebe as 6 primeiras e "Outra resposta (escrever)"
    Cenário: ponta a ponta pelo pipe
      Dado o telaBridge do pink-agente.ts com a janela falsa
      E o telaBridge do pink-mcp-server.mjs apontando para o mesmo pipe
      Quando o MCP lista as ferramentas
      Então vem pink_pergunta, e a ferramenta sem --tela não traz pink_pergunta
      Quando o MCP chama pink_pergunta
      Então a escolha volta como texto
      Quando o MCP chama com a chave errada
      Então é recusado com "Chave errada."
    Cenário: instruções e permissões
      Dado o agente com --tela
      Então as instruções mencionam pink_pergunta, e sem --tela não mencionam
      E o --allowedTools do claude inclui mcp__pink__pink_pergunta

Roda tests/pergunta_driver.mjs contra o pacote construído (out/work/package), que tem o código novo.
Sem PINK_SUBAGENT nem PINK_MUX_CHILD no ambiente (elas vazam quando o teste roda dentro do Pink).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACOTE = ROOT / "out" / "work" / "package"
DRIVER = ROOT / "tests" / "pergunta_driver.mjs"


@pytest.fixture(scope="module")
def pergunta() -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    if not (PACOTE / "extensions" / "pink-agente.ts").exists():
        pytest.skip("pacote construído não encontrado (out/work/package)")
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(PACOTE)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_escolher_uma_opcao_devolve_a_escolha(pergunta: dict) -> None:
    assert pergunta["escolheu"] == {"text": "A pessoa escolheu: Só commit", "isError": False}


def test_lista_mostrada_tem_a_outra_resposta_no_fim(pergunta: dict) -> None:
    assert pergunta["listaVista"] == ["Commit e push agora", "Só commit", "Eu faço", "Outra resposta (escrever)"]


def test_outra_resposta_com_texto(pergunta: dict) -> None:
    assert pergunta["outra"] == {"text": "A pessoa respondeu: espera a revisão", "isError": False}


def test_outra_resposta_so_com_espacos_nao_e_aceite(pergunta: dict) -> None:
    assert pergunta["outraVazia"]["isError"] is False
    assert pergunta["outraVazia"]["text"].startswith("A pessoa fechou a pergunta sem responder")


def test_fechar_sem_escolher_nao_e_aceite(pergunta: dict) -> None:
    assert pergunta["fechou"]["isError"] is False
    assert "Não siga como se ela tivesse aceitado" in pergunta["fechou"]["text"]


@pytest.mark.parametrize("caso", ["semPergunta", "semOpcoes", "opcoesNaoLista"])
def test_sem_pergunta_ou_opcoes_devolve_erro(pergunta: dict, caso: str) -> None:
    assert pergunta[caso]["isError"] is True
    assert pergunta[caso]["text"] == "Informe a pergunta e as opções."


@pytest.mark.parametrize("caso", ["semUi", "semSelect"])
def test_sem_ui_devolve_erro_pedindo_texto(pergunta: dict, caso: str) -> None:
    assert pergunta[caso]["isError"] is True
    assert "faça a pergunta em texto" in pergunta[caso]["text"]


def test_mais_de_seis_opcoes_sao_cortadas(pergunta: dict) -> None:
    assert pergunta["cortadas"] == ["1", "2", "3", "4", "5", "6", "Outra resposta (escrever)"]


def test_ponta_a_ponta_lista_pink_pergunta(pergunta: dict) -> None:
    assert pergunta["tools"] == ["pink_tarefa", "pink_tela", "pink_pergunta", "pink_permissao"]


def test_ponta_a_ponta_devolve_a_escolha_pelo_pipe(pergunta: dict) -> None:
    assert pergunta["ponta"] == {"content": [{"type": "text", "text": "A pessoa escolheu: Eu faço"}], "isError": False}


def test_ponta_a_ponta_recusa_chave_errada(pergunta: dict) -> None:
    assert pergunta["chaveErrada"] == {"content": [{"type": "text", "text": "Chave errada."}], "isError": True}


def test_sem_tela_nao_lista_pink_pergunta(pergunta: dict) -> None:
    assert pergunta["semTela"] == ["pink_tarefa"]


def test_instrucoes_so_com_tela(pergunta: dict) -> None:
    assert pergunta["instrComTela"] is True
    assert pergunta["instrSemTela"] is False
    assert pergunta["instrComTelaTambemTela"] is True


def test_allowed_tools_do_claude_inclui_pink_pergunta() -> None:
    texto = (PACOTE / "examples" / "extensions" / "subagent" / "external.ts").read_text(encoding="utf-8")
    assert '"--allowedTools", "mcp__pink__pink_tarefa,mcp__pink__pink_tela,mcp__pink__pink_pergunta,mcp__pink__pink_permissao"' in texto
