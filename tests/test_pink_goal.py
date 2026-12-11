"""/goal (extensions/pink-goal.ts, 1.0.66): o agente segue turno a turno até a condição valer, com evidência.
Driver: tests/goal_driver.mjs (relógio e timers falsos, pink falso, runCheck real em 3 casos).

Cenários (Gherkin):

Funcionalidade: quando a meta termina

  Cenário: goal_report com met=true sem evidência não conta
    Dado uma meta sem --check
    Quando o agente chama goal_report com met=true e evidence vazio
    Então a chamada volta com erro e a meta continua

  Cenário: met=true com evidência encerra a meta ao fim da rodada
  Cenário: --check com código 0 encerra; código 1 segue para a próxima rodada com a cauda do comando como evidência
  Cenário: Esc pausa a meta sem chamar abort; nova mensagem sua para a meta e aborta a rodada em andamento; mensagem de extensão e comando não param
  Cenário: a corrida (cancelar durante a verificação e iniciar outra) não deixa o resultado antigo encerrar a meta nova

Funcionalidade: limites

  Cenário: --turns 2 para depois da 2ª rodada, com aviso
  Cenário: --minutes 1 para ao fim da rodada que passou do tempo
  Cenário: opções inválidas (turns 0, 201, minutes 1441, texto) são recusadas
  Cenário (risco, observado): rodada que nunca termina não é cortada pelo teto de tempo enquanto roda

Funcionalidade: concorrência e espera

  Cenário: segunda meta com uma ativa é recusada
  Cenário: rodada que não começa (sem agent_settled, agente livre) é encerrada pelo watchdog em 10 s
  Cenário: agente ocupado ou com mensagem na fila: espera, não empilha
  Cenário (bug): cancelar durante a verificação e iniciar outra meta; o resultado antigo não pode encerrar a nova

Funcionalidade: comando de verificação

  Cenário: runCheck devolve o código de saída e a cauda; comando inexistente não lança
  Cenário: shutdown cancela os timers da meta
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("goal_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("goal")
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


# parse das opções
def test_parse_com_todas_as_opcoes(obs):
    assert obs["parse_full"] == {"condition": "testes verdes", "check": "npm test", "maxTurns": 30, "maxMinutes": 90}


def test_parse_padroes(obs):
    assert obs["parse_plain"] == {"condition": "build passa", "maxTurns": 20, "maxMinutes": 60}


@pytest.mark.parametrize("key", ["parse_err_turns0", "parse_err_turns201", "parse_err_minutes", "parse_err_nan", "parse_err_empty"])
def test_opcoes_invalidas_sao_recusadas(obs, key):
    assert obs[key], f"{key} deveria trazer erro"


def test_aspas_simples_no_check(obs):
    assert obs["parse_single_quote"] == "npm test"


# evidência e fim da meta sem --check
def test_met_sem_evidencia_nao_conta(obs):
    assert obs["g2_refused_is_error"] is True
    assert obs["g2_pending_last"] == "pending"
    assert obs["g2_sent_after_start"] == 1


def test_met_com_evidencia_encerra_na_fim_da_rodada(obs):
    assert obs["g2_accept_is_error"] is False
    assert obs["g2_met_state_cleared"] is True
    assert "condição atingida" in obs["g2_met_note"]


# --check
def test_check_codigo_zero_encerra(obs):
    assert obs["g3_check_calls"] == ["npm test"]
    assert obs["g3_met_state_cleared"] is True


def test_check_codigo_um_continua_com_cauda_como_evidencia(obs):
    assert obs["g4_running_after_fail"] is False
    assert obs["g4_last_verdict"] == "pending"
    assert "(exit 1)" in obs["g4_last_evidence"] and "FAIL x" in obs["g4_last_evidence"]
    assert obs["g4_sent_next_round"] == 2


# limites
def test_teto_de_turnos_para_com_aviso(obs):
    assert obs["g5_state_cleared"] is True
    assert obs["g5_sent_total"] == 2
    assert obs["g5_note_level"] == "warning"
    assert "limite de 2 turnos" in obs["g5_note_text"]


def test_teto_de_tempo_para_ao_fim_da_rodada(obs):
    assert obs["g6_state_cleared"] is True
    assert "limite de 1 min" in obs["g6_note_text"]


def test_rodada_travada_para_no_prazo(obs):
    # corrigido: o deadline de send() para a meta no prazo mesmo sem agent_settled (antes ficava rodando)
    assert obs["g7_running_after_3h_no_settle"] is False


def test_deadline_no_meio_da_rodada_aborta_e_avisa(obs):
    assert obs["g22_abort_calls"] == 1
    assert obs["g22_state_cleared"] is True
    assert obs["g22_note_level"] == "warning"
    assert "limite de 1 min no meio da rodada" in obs["g22_note"]


def test_deadline_cancelado_quando_a_rodada_termina_antes(obs):
    assert obs["g23_abort_after_done"] == 0
    assert obs["g23_timers_left"] == 0
    assert obs["g23_state_cleared"] is True


# parada e pausa
def test_esc_pausa_a_meta(obs):
    assert obs["g9_esc_cleared"] is True
    assert "Esc: meta pausada" in obs["g9_esc_note"]


def test_extensao_e_comando_nao_param_a_meta(obs):
    assert obs["g10_extension_keeps"] is True
    assert obs["g10_command_keeps"] is True


def test_mensagem_sua_para_a_meta(obs):
    assert obs["g10_user_stops"] is True


# concorrência e espera
def test_segunda_meta_e_recusada(obs):
    assert obs["g11_condition_kept"] == "a"
    assert obs["g11_note_level"] == "warning"


def test_watchdog_encerra_rodada_que_nao_comeca(obs):
    assert obs["g12_watchdog_cleared"] is True
    assert "a rodada não começou" in obs["g12_note_text"]


def test_agente_ocupado_ou_com_fila_espera_sem_empilhar(obs):
    assert obs["g13_sent_while_busy"] == 0
    assert obs["g13_sent_with_pending_msg"] == 0
    assert obs["g13_sent_when_free"] == 1


def test_resultado_antigo_nao_encerra_meta_nova(obs):
    # corrigido: finish() compara a referência do objeto goal, não só o número da rodada
    assert obs["g8_new_goal_still_active"] is True
    assert obs["g8_state_condition"] == "b"


def test_mensagem_sua_durante_rodada_chama_abort(obs):
    assert obs["g19_abort_calls_running"] == 1
    assert obs["g19_state_cleared"] is True


def test_mensagem_sua_com_meta_esperando_nao_aborta(obs):
    assert obs["g20_abort_calls_waiting"] == 0
    assert obs["g20_state_cleared"] is True


def test_esc_nao_chama_abort(obs):
    # o host já aborta o turno no Esc; a meta só pausa
    assert obs["g21_abort_calls_on_esc"] == 0


# comando de verificação e desligamento
def test_runcheck_devolve_codigo_e_cauda(obs):
    assert obs["runcheck_zero"] == 0
    assert obs["runcheck_three"] == 3
    assert obs["runcheck_tail_has_output"] is True


def test_runcheck_comando_inexistente_nao_lanca(obs):
    assert "runcheck_missing_threw" not in obs
    assert obs["runcheck_missing_code"] != 0


def test_shutdown_cancela_timers(obs):
    # watchdog da rodada + deadline do limite de tempo
    assert obs["g18_timers_before_shutdown"] == 2
    assert obs["g18_timers_after_shutdown"] == 0
    assert obs["g18_state_after_shutdown"] is True


# risco: prova é a palavra do modelo
def test_risco_evidencia_vaga_do_modelo_conta(obs):
    # documenta o comportamento: goal_report aceita qualquer texto não vazio como evidência (sem verificação)
    assert obs["g17_vague_evidence_accepted"] is True

def test_com_agente_externo_a_rodada_vai_para_o_agente_e_fecha_pela_linha_meta(obs):
    # /goal com /agente ligado (Claude, Codex, opencode, cline): nada vai para o modelo do Pink
    assert obs["ext_sent_to_agent"] == 1
    assert obs["ext_sent_to_pink"] == 0
    assert obs["ext_asks_meta_line"] is True
    assert obs["ext_met_ends_goal"] is True
    assert obs["ext_no_evidence_keeps_going"] is True


# /agente (owner 2026-12-11): veredito pela última linha, placeholder não é prova, erro do agente para a meta, ocupado reagenda
def test_agente_nao_atingida_com_espacos_continua_e_vira_evidencia(obs):
    assert obs["ag_nao_round"] == 1
    assert obs["ag_nao_last"] == "pending"
    assert obs["ag_nao_evidence"] == "falta o teste"


def test_agente_placeholder_do_prompt_nao_conta_como_prova(obs):
    assert obs["ag_placeholder_last"] == "pending"
    assert obs["ag_placeholder_evidence"] == "sem evidência"


def test_agente_prova_na_ultima_linha_encerra_com_markup(obs):
    assert obs["ag_met_state"] is None
    assert "condição atingida" in obs["ag_met_note"]


def test_agente_so_a_ultima_linha_nao_vazia_vale(obs):
    assert obs["ag_last_only_round"] == 1
    assert obs["ag_last_only_verdict"] == "pending"


def test_agente_linha_gigante_e_rapida(obs):
    assert obs["ag_giant_ms"] < 1000
    assert obs["ag_giant_state"] is None  # a prova (cortada) conta: a meta encerra


def test_agente_com_erro_para_a_meta_com_aviso_do_erro(obs):
    assert obs["ag_error_state"] is None
    assert "o agente falhou: modelo fora do ar (429)" in obs["ag_error_note"]
    assert obs["ag_error_level"] == "warning"
    assert obs["ag_error_extra_sends"] == 0  # não repete a rodada até o limite


def test_agente_ocupado_reagenda_sem_contar_rodada_nem_usar_o_pink(obs):
    assert obs["ag_busy_round"] == 0
    assert obs["ag_busy_sent_to_pink"] == 0
    assert obs["ag_busy_round_after_retry"] == 1
    assert obs["ag_busy_sent_after_retry"] == 1
    assert obs["ag_busy_sent_to_pink_after_retry"] == 0