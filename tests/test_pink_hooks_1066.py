"""Hooks do Pink nos eventos de 1.0.66 (extensions/pink-hooks.ts): UserPromptSubmit, PreCompact, Notification, SubagentStop,
fail-open e timeout. Driver: tests/hooks_1066_driver.mjs (hooks são scripts node reais; pink e ctx falsos).
Premissa conferida no pacote do host (pi-coding-agent 1.4.0): emitInput trata "handled" como curto-circuito.

Cenários (Gherkin):

Funcionalidade: UserPromptSubmit (mensagem de quem digita)

  Cenário: exit 2 bloqueia a mensagem, com o payload { prompt, session_id, cwd }
  Cenário: stdout {"decision":"block"} com saída 0 também bloqueia
  Cenário: saída comum (texto "block" com saída 0) e falha (saída 1) não bloqueiam; a falha avisa
  Cenário: comando "/..." e mensagem de extensão não passam pelo hook; texto comum passa
  Cenário: o hook que passa de 1 s é parado, não bloqueia e avisa
  Cenário: a primeira barreira que bloqueia encerra a cadeia

Funcionalidade: PreCompact (não bloqueia)

  Cenário: payload com trigger manual e instruções; exit 2 vira aviso e a compactação segue; matcher "auto" não roda para manual

Funcionalidade: Notification e SubagentStop

  Cenário: Notification dispara sem esperar o hook (retorno imediato) com message e notification_type
  Cenário: SubagentStop do subagente síncrono, com matcher pelo nome do agente
  Cenário: tool_result de outra ferramenta não dispara SubagentStop
  Cenário: SubagentStop de segundo plano (subagent-result) com is_error

Funcionalidade: fail-open e escopo

  Cenário: runner quebra; Pink segue sem bloquear e avisa
  Cenário: subagente filho registra só tool_call e tool_result
  Cenário: PreToolUse com exit 2 bloqueia só a ferramenta do matcher
  Cenário: hooks.json inválido ou matcher inválido avisam, não derrubam
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("hooks_1066_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("hooks")
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


def test_eventos_novos_registrados(obs):
    assert obs["h1_events"] == ["PreToolUse", "PostToolUse", "SessionStart", "Stop", "UserPromptSubmit", "PreCompact", "Notification", "SubagentStop"]


# UserPromptSubmit
def test_exit_2_bloqueia_mensagem_com_payload(obs):
    assert obs["h2_result"] == "handled"
    assert obs["h2_note"] is True
    payload = obs["h2_payload"]
    assert payload["hook_event_name"] == "UserPromptSubmit"
    assert payload["prompt"] == "oi, tudo bem?"
    assert payload["session_id"] == "sess-123"
    assert payload["cwd"].endswith("proj")


def test_decision_block_no_stdout_bloqueia(obs):
    assert obs["h3_result"] == "handled"


def test_saida_comum_e_falha_nao_bloqueiam(obs):
    assert obs["h4_plaintext_result"] is None
    assert obs["h4_fail_result"] is None
    assert obs["h4_fail_note"] is True


def test_comando_e_mensagem_de_extensao_nao_passam_pelo_hook(obs):
    assert obs["h5_calls_for_command_and_extension"] == 0
    assert obs["h5_calls_for_plain_text"] == 1


def test_timeout_para_o_hook_e_nao_bloqueia(obs):
    assert obs["h6_result"] is None
    assert obs["h6_note"] is True
    # hook dorme 6 s com timeout 1 s: o Pink não pode esperar a conta toda
    assert obs["h6_elapsed_ms"] < 4000


def test_primeira_barreira_encerra_a_cadeia(obs):
    assert obs["h16_second_hook_calls"] == 0


# PreCompact
def test_precompact_nao_bloqueia_e_avisa(obs):
    assert obs["h7_result"] is None
    assert obs["h7_note"] is True


def test_precompact_payload(obs):
    payload = obs["h7_payload"]
    assert payload["hook_event_name"] == "PreCompact"
    assert payload["trigger"] == "manual"
    assert payload["custom_instructions"] == "foque no teste"


def test_precompact_matcher_auto_nao_roda_para_manual(obs):
    assert obs["h7_auto_hook_called_for_manual"] == 0


# Notification
def test_notification_nao_espera_o_hook(obs):
    assert obs["h8_returns_sync"] is None


def test_notification_payload(obs):
    payload = obs["h8_payload"]
    assert payload["hook_event_name"] == "Notification"
    assert payload["message"] == "Permitir bash?"
    assert payload["notification_type"] == "confirm"


# SubagentStop
def test_subagentstop_sincrono_com_matcher(obs):
    payload = obs["h9_payload"]
    assert payload["hook_event_name"] == "SubagentStop"
    assert payload["agent_type"] == "revisor"
    assert payload["is_error"] is False
    assert obs["h9_other_matcher_calls"] == 0


def test_tool_result_de_outra_ferramenta_nao_dispara(obs):
    assert obs["h11_bash_result_calls"] == 1  # só o da chamada de subagent (1), o do bash não soma


def test_subagentstop_segundo_plano_com_falha(obs):
    payload = obs["h10_payload"]
    assert payload["agent_type"] == "revisor"
    assert payload["is_error"] is True


# fail-open e escopo
def test_runner_quebrado_nao_bloqueia_e_avisa(obs):
    assert obs["h12_pre_tool_result"] is None
    assert obs["h12_input_result"] is None
    assert obs["h12_note"] is True


def test_subagente_registra_so_ferramenta(obs):
    assert obs["h13_subagent_events"] == ["tool_call", "tool_result"]


def test_prettooluse_bloqueia_so_o_matcher(obs):
    assert obs["h14_other_tool"] is None
    assert obs["h14_bash"] == {"block": True, "reason": "Bloqueado por hook: motivo-exit2"}


def test_hooks_json_invalido_avisa_sem_derrubar(obs):
    assert obs["h17_input_result"] is None
    assert obs["h17_note"] is True


def test_matcher_invalido_avisa_sem_derrubar(obs):
    assert obs["h18_tool_result"] is None
    assert obs["h18_note"] is True
