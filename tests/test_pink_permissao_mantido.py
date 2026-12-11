# ruff: noqa: E501
"""Aprovação delegada e claude/codex mantidos (1.0.80; extensions/pink-agente.ts: permission; pink-external-agents.ts: claudeLaunch, setKeptModel;
pink-mcp-server.mjs: pink_permissao). Roda contra o pacote construído (out/work/package).

Gherkin:
  Funcionalidade: a aprovação das ferramentas do claude aparece na janela do Pink
    Cenário: permissão aprovada devolve allow com o mesmo input
      Dado a janela do Pink aprova
      Quando o claude pede Bash com o comando "ls -la"
      Então devolve {behavior: "allow", updatedInput: {command: "ls -la"}} e a janela mostra "ls -la"
    Cenário: permissão negada devolve deny com mensagem; sem janela também nega, explicando
      Quando a janela nega, ou não existe
      Então devolve {behavior: "deny", message} (sem janela: "Sem janela do Pink...")
    Cenário: o corpo mostrado é o comando, o caminho, a url ou o JSON
      Então Bash mostra o comando, Edit o caminho, WebFetch a url e a ferramenta sem campo conhecido o JSON
    Cenário: --permission-prompt-tool só com --tela, também no "permitir tudo" (1.0.82)
      Dado o agente com o MCP pink com --tela
      Então leva --permission-prompt-tool mcp__pink__pink_permissao e a ferramenta no --allowedTools
      Quando o modo é "all" (com --tela)
      Então leva a flag e também --permission-prompt-tool, com bypassPermissions
      Quando não há --tela
      Então não leva a flag
    Cenário: pink_permissao pelo pipe
      Quando o MCP lista as ferramentas
      Então vem pink_permissao; tools/call devolve o JSON da decisão
      Quando a chave está errada
      Então é recusado com "Chave errada." e isError verdadeiro (o que o claude precisa ver como erro)
    Cenário: claude mantido com duas mensagens usa um processo; trocar o modelo reabre com --resume
    Cenário: troca ao vivo: setKeptModel é true com claude, codex e ACP abertos; false sem processo ou com processo morto
    Cenário: ponta a ponta real e barato com claude haiku
      Quando o Write é pedido e a janela aprova, o arquivo é criado
      Quando a janela nega, o arquivo não é criado e o turno termina sem travar
      Quando há Bash em segundo plano que termina depois da resposta
      Então a resposta do turno sai e a conclusão chega pelo late
    Cenário: ponta a ponta real com codex luna e depois terra no mesmo pid
    Cenário: depois do closeKept não sobra claude, codex nem o pink-mcp-server desta rodada

Drivers: tests/permissao_mantido_driver.mjs (falso) e tests/permissao_real_driver.mjs (real).
Sem PINK_SUBAGENT nem PINK_MUX_CHILD no ambiente.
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
FALSO = ROOT / "tests" / "permissao_mantido_driver.mjs"
REAL = ROOT / "tests" / "permissao_real_driver.mjs"
PIDS: list[int] = []  # pids que os testes reais abriram (o teste de órfãos confere depois)


def _env() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    return env


def _roda(script: Path, *args: str, timeout: int = 600) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    if not (PACOTE / "extensions" / "pink-agente.ts").exists():
        pytest.skip("pacote construído não encontrado (out/work/package)")
    done = subprocess.run([node, str(script), str(PACOTE), *args], capture_output=True, text=True, encoding="utf-8",
                          timeout=timeout, check=False, stdin=subprocess.DEVNULL, env=_env(), cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def falso() -> dict:
    return _roda(FALSO)


# 1) permission()
def test_aprovada_devolve_allow_com_o_mesmo_input(falso: dict) -> None:
    assert falso["aprova"] == {"behavior": "allow", "updatedInput": {"command": "ls -la"}}
    assert falso["aprovaCorpo"] == "ls -la"


def test_negada_devolve_deny_com_mensagem(falso: dict) -> None:
    assert falso["nega"]["behavior"] == "deny" and "negou esta ação" in falso["nega"]["message"]


def test_sem_janela_nega_explicando(falso: dict) -> None:
    assert falso["semJanela"]["behavior"] == "deny" and falso["semJanela"]["message"].startswith("Sem janela do Pink")


def test_corpo_mostra_comando_caminho_url_ou_json(falso: dict) -> None:
    assert falso["corpoUrl"] == "https://exemplo.test/p"
    assert falso["corpoPath"] == "src/a.ts"
    assert falso["corpoJson"] == '{"foo":1}'


def test_entrada_sem_objeto_vira_objeto_vazio(falso: dict) -> None:
    assert falso["entradaSemObjeto"] == {"behavior": "allow", "updatedInput": {}}


# 2) claudeLaunch
def test_com_tela_leva_a_flag_e_a_ferramenta_liberada(falso: dict) -> None:
    assert falso["flagComTela"] is True
    assert falso["allowedComTela"] is True


def test_sem_tela_nao_leva_a_flag(falso: dict) -> None:
    assert falso["flagSemTela"] is False


def test_permitir_tudo_leva_a_flag_e_usa_bypass(falso: dict) -> None:
    # 1.0.82: no "permitir tudo" a flag também vai, porque o AskUserQuestion sempre passa pelo pink_permissao
    assert falso["flagModoAll"] is True
    assert falso["bypassModoAll"] is True


# 3) pink_permissao pelo pipe
def test_pink_permissao_aparece_na_lista(falso: dict) -> None:
    assert "pink_permissao" in falso["tools"]


def test_pink_permissao_devolve_a_decisao(falso: dict) -> None:
    assert falso["decisaoPipe"] == {"behavior": "allow", "updatedInput": {"command": "echo oi"}}


def test_chave_errada_do_pipe_da_erro(falso: dict) -> None:
    # chave errada nunca aprova: vira negação (decisão deny com o motivo) e o erro vem marcado
    saida = falso["chaveErrada"]
    assert saida["isError"] is True
    assert json.loads(saida["content"][0]["text"]) == {"behavior": "deny", "message": "Chave errada."}


def test_chave_errada_e_recusada(falso: dict) -> None:
    assert json.loads(falso["chaveErrada"]["content"][0]["text"])["behavior"] == "deny"


# 4) claude mantido e 5) troca ao vivo
def test_claude_mantido_uma_vez_duas_mensagens(falso: dict) -> None:
    assert falso["mantido"] == {"spawns": 1, "mensagens": 2}


def test_trocar_modelo_reabre_com_resume(falso: dict) -> None:
    assert falso["trocaModelo"] == {"spawns": 2, "antigoFechado": True, "resume": True}


def test_troca_ao_vivo_true_com_claude_codex_acp(falso: dict) -> None:
    assert falso["claudeVivo"] is True and falso["codexVivo"] is True and falso["acpVivo"] is True


def test_troca_ao_vivo_false_sem_processo_ou_morto(falso: dict) -> None:
    assert falso["semProcesso"] is False and falso["processoMorto"] is False


# 7) ponta a ponta real (barato, haiku/luna/terra, sem janela)
requer_claude = pytest.mark.skipif(shutil.which("claude") is None and not Path(os.environ.get("USERPROFILE", ""), ".local", "bin", "claude.exe").exists(), reason="claude não encontrado")
requer_codex = pytest.mark.skipif(not Path(os.environ.get("APPDATA", ""), "npm", "codex.cmd").exists(), reason="codex.cmd não encontrado")


@requer_claude
def test_real_aprovada_o_write_cria_o_arquivo() -> None:
    real = _roda(REAL, "aprova")
    PIDS.extend(real["pids"])
    assert real["stop"] == "stop", real
    assert real["arquivoCriado"] is True
    assert real["pergunta"]["titulo"] == "O agente quer usar Write"


@requer_claude
def test_real_negada_o_arquivo_nao_e_criado_e_nao_trava() -> None:
    real = _roda(REAL, "nega")
    PIDS.extend(real["pids"])
    assert real["arquivoCriado"] is False
    assert real["stop"] == "stop" and real["segundos"] < 120


@requer_claude
def test_real_segundo_plano_chega_pelo_late() -> None:
    real = _roda(REAL, "segundoplano")
    PIDS.extend(real["pids"])
    assert real["turnoStop"] == "stop" and "lancei" in real["turnoTexto"].lower()
    assert real["vivoDepoisDoTurno"] is True
    # o modelo resume a conclusão ("concluído (exit 0)" ou "terminou"); às vezes repete a saída "fimbg": basta a conclusão chegar
    texto = (real["lateTexto"] or "").lower()
    assert real["lateEntregue"] is True and any(k in texto for k in ("concluído", "terminou", "fimbg", "exit 0"))


@requer_codex
def test_real_codex_luna_e_terra_no_mesmo_pid() -> None:
    real = _roda(REAL, "codex")
    PIDS.extend(real["pids"])
    assert real["luna"]["stop"] == "stop" and real["terra"]["stop"] == "stop", real
    assert real["mesmoPid"] is True


def test_sem_orfaos_depois_do_closeKept() -> None:
    if not PIDS:
        pytest.skip("nenhum processo real foi aberto nesta rodada")
    vivos = []
    for pid in PIDS:
        done = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=False)
        if str(pid) in done.stdout:
            vivos.append(pid)
    assert vivos == [], f"processos desta rodada ainda vivos: {vivos}"
