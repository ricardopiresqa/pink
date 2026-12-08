"""/automacao e /automation (extensions/pink-automacao.ts): prompt que roda sozinho num horário ou intervalo, com o Pink
aberto na pasta em que foi criado. Registro em rebrand.json. Premissas conferidas no pacote do host (pi-coding-agent 1.4.0).

Cenários (Gherkin):

Funcionalidade: quando roda

  Cenário: intervalo mínimo de 5 min e máximo de 24 h
    Quando a pessoa informa 4m, 5m, 30s, 2h, 24h ou 25h
    Então 4m, 30s e 25h são recusados; 5m, 2h e 24h passam

  Cenário: horário HH:MM validado (todo dia e dias úteis)
    Quando a pessoa informa 09:00, 9:05, 23:59, 25:00, 09:60 ou nada
    Então só os horários válidos passam, nos dois tipos

  Cenário: dias úteis pula o fim de semana
    Dado uma sexta às 17:00
    Quando calcula o próximo horário de dias úteis 09:00
    Então é a segunda seguinte às 09:00

Funcionalidade: gerência da lista

  Cenário: 21ª automação é recusada
    Dado 20 automações
    Quando a pessoa tenta criar mais uma
    Então a lista continua com 20 e aparece o aviso de limite

  Cenário: o assistente cria com a agenda e a pasta de quem criou
  Cenário: intervalo fora da faixa no assistente é recusado
  Cenário: listar mostra id e nome
  Cenário: pausar grava; retomar recalcula a partir de agora (não dispara o atrasado)
  Cenário: remover pede confirmação; "não" mantém
  Cenário: rodar enfileira, não manda na hora, dispara no próximo tique e não mexe no próximo horário
  Cenário: pausar e remover funcionam durante a execução

Funcionalidade: quando dispara

  Cenário: outra pasta não dispara; a mesma pasta dispara mesmo com maiúsculas (Windows)
  Cenário: tique de 10 s ligado no start e desligado no shutdown
  Cenário: só dispara com o agente ocioso e sem mensagem pendente
  Cenário: uma execução por vez: a segunda espera o agent_settled
  Cenário: watchdog de 10 s marca falha se a execução não começa
  Cenário: nextRun é gravado antes do envio
  Cenário: reabrir o Pink não repete a execução já marcada
  Cenário: Pink fechado por N execuções roda uma vez e avisa (perdeu 3 execuções / perdeu 1 execução)
  Cenário: envio por sendUserMessage; sem ele, sendMessage com triggerTurn
  Cenário (bug): prompt que começa com "/" tem de rodar como comando; hoje vai ao modelo como texto

Funcionalidade: arquivo

  Cenário: JSON corrompido vai para automacoes.json.corrompido-<ts>.json com aviso e lista vazia
  Cenário (bug): se não der para mover o corrompido, o aviso não pode dizer que foi guardado
  Cenário (bug): item inválido no arquivo não some em silêncio

Funcionalidade: premissas do host (pi-coding-agent 1.4.0)

  Cenário: ui.input(title, placeholder), ui.confirm(title, message) e ui.select(title, options) existem
  Cenário: ctx.cwd existe no session_start (createContext do modo TUI)
  Cenário: agent_settled existe; isIdle e hasUI existem no ctx
  Cenário: hasPendingMessages existe no runtime do ctx (não está declarado em types.d.ts)
  Cenário (bug): sendUserMessage sem expandPromptTemplates não executa "/comando"

Fatos de tests/automacao_driver.mjs (node): relógio e timers falsos, pink falso, arquivo em pasta temporária.
Não roda agente de verdade e não grava no projeto.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "automacao_driver.mjs"
HOST_DIST = Path(os.environ.get("PINK_HOST_DIST", r"C:\Users\rixar\AppData\Local\Temp\claude\s\672395504180\scratchpad\pi-host-check\package\dist"))


@pytest.fixture(scope="module")
def facts(tmp_path_factory) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    base = tmp_path_factory.mktemp("automacao")
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8", timeout=300,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def _rebrand() -> dict:
    return json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))


# ---------- quando roda ----------
def test_intervalo_minimo_5_min_e_maximo_24h(facts: dict) -> None:
    ok = {row["v"]: row["ok"] for row in facts["a1_intervalo"]}
    assert ok == {"4m": False, "5m": True, "30s": False, "2h": True, "24h": True, "25h": False, "xx": False}


def test_horario_hhmm_validado_nos_dois_tipos(facts: dict) -> None:
    rows = {row["v"]: row for row in facts["a2_horario"]}
    assert rows["09:00"] == {"v": "09:00", "daily": True, "weekdays": True}
    assert rows["9:05"]["daily"] is True and rows["23:59"]["weekdays"] is True
    assert rows["25:00"]["daily"] is False and rows["09:60"]["weekdays"] is False


def test_dias_uteis_pula_fim_de_semana(facts: dict) -> None:
    assert facts["a3_diasUteis"] == {"day": 14, "dow": 1, "hh": 9}  # segunda 14/12 09:00


# ---------- gerência ----------
def test_21a_automacao_recusada(facts: dict) -> None:
    assert facts["a4_limite21"] == {"count": 20, "refused": True, "sent": 0}


def test_assistente_cria_com_agenda_e_pasta(facts: dict) -> None:
    a5 = facts["a5_cria"]
    assert a5["count"] == 1 and a5["every"] == 1800 and a5["nextOk"] is True and a5["cwdOk"] is True and a5["name"] == "Build"


def test_intervalo_fora_da_faixa_no_assistente_e_recusado(facts: dict) -> None:
    assert facts["a6_minimo"] == {"count": 0, "warned": True}


def test_listar_mostra_id_e_nome(facts: dict) -> None:
    assert facts["a7_listar"] == {"showsId": True, "showsName": True}


def test_pausar_grava_e_retomar_recalcula_a_partir_de_agora(facts: dict) -> None:
    assert facts["a7_pausar"] == {"disk": False}
    assert facts["a7_retomar"] == {"recomputedFromNow": True, "notFromPastSlot": True}


def test_remover_pede_confirmacao(facts: dict) -> None:
    assert facts["a8_remover"] == {"keptAfterNo": 1, "goneAfterYes": 0}


def test_rodar_enfileira_e_dispara_no_tique(facts: dict) -> None:
    assert facts["a9_rodar"] == {"beforeTick": 0, "afterTick": 1, "nextUnchanged": True, "text": "resuma"}


def test_pausar_e_remover_funcionam_durante_a_execucao(facts: dict) -> None:
    assert facts["a20_duranteExecucao"] == {"pausedWhileRunning": True, "sentAfterPause": 1, "removedOk": True}


# ---------- quando dispara ----------
def test_outra_pasta_nao_dispara_e_mesma_pasta_com_maiusculas_dispara(facts: dict) -> None:
    assert facts["a10_pasta"] == {"otherFolderSent": 0, "sameFolderCaseInsensitiveSent": 1}


def test_tique_liga_no_start_e_desliga_no_shutdown(facts: dict) -> None:
    assert facts["a11_tique"] == {"onStart": 1, "afterOneTick": 1, "afterShutdown": 0}


def test_so_dispara_com_ocioso_e_sem_pendencia(facts: dict) -> None:
    assert facts["a12_ocioso"] == {"busySent": 0, "pendingSent": 0, "freeSent": 1}


def test_uma_execucao_por_vez_ate_o_agent_settled(facts: dict) -> None:
    assert facts["a13_umaPorVez"] == {"firstOnly": 1, "stillWaiting": 1, "afterSettled": 2}


def test_watchdog_marca_falha_se_nao_comecou(facts: dict) -> None:
    assert facts["a14_watchdog"] == {"lastErrorSet": True, "warned": True}


def test_next_run_gravado_antes_do_envio(facts: dict) -> None:
    assert facts["a15_gravaAntes"]["advanced"] is True


def test_reabrir_nao_repete(facts: dict) -> None:
    assert facts["a16_naoRepete"] == {"firstRun": 1, "afterReopen": 0}


def test_pink_fechado_roda_uma_vez_e_avisa_plural(facts: dict) -> None:
    assert facts["a17_perdeuPlural"]["sent"] == 1
    assert "perdeu 3 execuções" in facts["a17_perdeuPlural"]["text"]


def test_pink_fechado_roda_uma_vez_e_avisa_singular(facts: dict) -> None:
    assert facts["a17_perdeuSingular"]["sent"] == 1
    assert "perdeu 1 execução enquanto" in facts["a17_perdeuSingular"]["text"]


def test_envio_por_send_user_message_e_fallback_send_message(facts: dict) -> None:
    assert facts["a18_envioUser"] == {"kind": "user", "text": "resuma"}
    assert facts["a18_fallbackMsg"] == {"kind": "msg", "triggerTurn": True}


def test_prompt_com_barra_roda_como_comando(facts: dict) -> None:
    # sendUserMessage com {expandPromptTemplates: prompt.startsWith("/")}: o host só roda comando de extensão com essa flag
    assert facts["a19_barra"]["expandFlag"] is True


# ---------- arquivo ----------
def test_corrompido_vai_para_o_lado_com_aviso_e_lista_vazia(facts: dict) -> None:
    assert facts["a21_corrompido"] == {"asideCount": 1, "keepsContent": True, "warned": True, "listEmpty": True}


def test_aviso_de_corrompido_nao_mente_se_mover_falhou(facts: dict) -> None:
    # rename falho: devolve "blocked" e o aviso não diz "guardada"; o arquivo original não é sobrescrito
    assert facts["a22_moverFalha"]["claimsSaved"] is False


def test_item_invalido_nao_some_em_silencio(facts: dict) -> None:
    # itens inválidos ficam em "invalid" e voltam no salvar; o aviso cita o descarte
    a23 = facts["a23_invalidoSomeSemAviso"]
    assert a23["diskCountAfterSave"] == 2
    assert a23["warned"] is True


def test_registro_de_eventos_e_comandos(facts: dict) -> None:
    assert facts["a24_registro"] == {"events": ["agent_settled", "session_shutdown", "session_start"], "commands": ["automacao", "automation"]}


# ---------- premissas do host ----------
def _host_files() -> list[Path]:
    return [p for p in HOST_DIST.rglob("*") if p.suffix in (".js", ".ts")] if HOST_DIST.exists() else []


def _has(pattern: str) -> bool:
    rx = re.compile(pattern)
    return any(rx.search(p.read_text(encoding="utf-8", errors="ignore")) for p in _host_files())


@pytest.mark.skipif(not HOST_DIST.exists(), reason="pacote do host (pi-coding-agent 1.4.0) nao extraido")
def test_premissa_ui_input_confirm_select() -> None:
    assert _has(r"input: \(title, placeholder, opts\) =>")
    assert _has(r"confirm: \(title, message, opts\) =>")
    assert _has(r"select: \(title, options, opts\) =>")


@pytest.mark.skipif(not HOST_DIST.exists(), reason="pacote do host nao extraido")
def test_premissa_ctx_cwd_no_session_start() -> None:
    assert _has(r"cwd:this\.sessionManager\.getCwd\(\)")


@pytest.mark.skipif(not HOST_DIST.exists(), reason="pacote do host nao extraido")
def test_premissa_agent_settled_isidle_hasui() -> None:
    assert _has(r'type:"agent_settled"')
    assert _has(r"isIdle: \(\) => this\.session\.isIdle") or _has(r"isIdle: \(\) =>")
    assert _has(r"hasUI:!0")


@pytest.mark.skipif(not HOST_DIST.exists(), reason="pacote do host nao extraido")
def test_premissa_has_pending_messages_no_runtime() -> None:
    assert _has(r"hasPendingMessages:\(\)=>this\.pendingMessageCount>0")


@pytest.mark.skipif(not HOST_DIST.exists(), reason="pacote do host nao extraido")
def test_premissa_send_user_message_nao_roda_barra_sem_flag() -> None:
    # sendUserMessage chama prompt com expandPromptTemplates = options?.expandPromptTemplates ?? false
    assert _has(r"expandPromptTemplates:options\?\.expandPromptTemplates\?\?!1")
    assert _has(r"expandPromptTemplates&&text\.startsWith\(\"/\"\)&&await this\._tryExecuteExtensionCommand")


# ---------- rebrand ----------
def test_rebrand_json_valido_com_par_from_to_do_automacao() -> None:
    pairs = {(item["from"], item["to"]) for item in _rebrand()["add_files"]}
    assert ("extensions/pink-automacao.ts", "extensions/pink-automacao.ts") in pairs


def test_automacao_entra_na_lista_antes_do_pink_notify() -> None:
    entry = next(item for item in _rebrand()["replacements"] if "resolvedExtensionPaths" in item["replace"])
    text = entry["replace"]
    assert text.index("pink-automacao.ts") < text.index("pink-notify.ts")
