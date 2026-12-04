"""Conversa com agente vira sessão ao lado (Pink 1.0.42, card 1dfwh7kh4bu): sinal OSC pink-open-agent, lateral com o
grupo SESSÕES DE AGENTES, lista salva (saveOpen, restauração, queda) e o pink-equipe que pede a sessão ao mux.
Fatos de tests/mux_agentes_driver.mjs (node). Ambiente isolado em pasta temporária. O que é de fluxo do mux (abrir a
sessão ao lado sem trocar a ativa, a escolha da pasta, a queda) é checado no fonte.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "mux_agentes_driver.mjs"
MUX_SRC = (ROOT / "mux" / "pink.mjs").read_text(encoding="utf-8")
AGENTE_SRC = (ROOT / "extensions" / "pink-agente.ts").read_text(encoding="utf-8")
UI_SRC = (ROOT / "extensions" / "pink-ui.ts").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# 1. openAgentSignal
def test_sinal_aceita_slug_e_equipe(facts: dict) -> None:
    assert facts["sig"]["ok"] == "revisor"
    assert facts["sig"]["team"] == "equipe:time-a"


@pytest.mark.parametrize("case", ["dots", "upper", "empty", "other", "noPrefix"])
def test_sinal_recusa_caminho_maiusculas_vazio_e_espaco(facts: dict, case: str) -> None:
    assert facts["sig"][case] is None


# 2. lateral: grupo de agentes depois das normais
def test_agentes_ficam_depois_das_sessoes_normais_num_grupo_proprio(facts: dict) -> None:
    assert facts["normalFirst"] is True
    assert facts["agentAfterNormal"] is True


def test_hits_de_select_e_close_continuam_com_o_indice_original(facts: dict) -> None:
    assert facts["hitsAgentSelect"] is True and facts["hitsAgentClose"] is True


def test_sem_agentes_nao_ha_titulo_do_grupo(facts: dict) -> None:
    assert facts["noAgentsTitle"] is False


def test_compacto_mostra_ag(facts: dict) -> None:
    assert facts["compactAg"] is True


# 3. lista salva
def test_restauracao_devolve_o_agente(facts: dict) -> None:
    assert facts["restoreAgent"] == ["revisor"]
    assert facts["restoreRevalidate"] == "revisor"


def test_agente_invalido_na_lista_sai_pelo_mesmo_regex(facts: dict) -> None:
    assert facts["badAgentDropped"] is None


def test_salvar_grava_o_agente_e_a_dona_pelo_arquivo() -> None:
    # a dona vai pelo arquivo dela (não pelo índice): ao reabrir, a ligação se refaz pelo caminho
    assert "(agent ? { file, cwd, agent, ...(owner?.file ? { owner: owner.file } : {}) } : { file, cwd })" in MUX_SRC


def test_reabertura_por_queda_mantem_o_agente_e_a_dona() -> None:
    assert "Object.assign(fresh, { crashes, title: session.title, attention: true, agent: session.agent, owner: session.owner });" in MUX_SRC
    assert "for (const other of sessions) if (other.owner === session) other.owner = fresh;" in MUX_SRC


def test_restauracao_liga_a_dona_depois_de_reabrir_todas() -> None:
    assert "for (const session of sessions) if (session.ownerFile) session.owner = sessions.find((other) => other.file && samePath(other.file, session.ownerFile));" in MUX_SRC


def test_pasta_atual_nao_escolhe_sessao_de_agente() -> None:
    assert "const here = sessions.findIndex((session) => !session.agent && samePath(session.cwd, process.cwd()));" in MUX_SRC


# 4. sinal abre a sessão ao lado, sem trocar a ativa (checagem de fonte)
def test_sinal_abre_sessao_nova_sem_select() -> None:
    # a seleção só vale para a sessão já existente do mesmo agente com a mesma dona; a nova não troca a ativa
    assert "const agent = openAgentSignal(data);" in MUX_SRC
    assert "open(laterArgs(argv), session.cwd, undefined, { PINK_OPEN_AGENT: agent, ...(from ? { PINK_OPEN_OWNER: from } : {}) });" in MUX_SRC
    block = MUX_SRC[MUX_SRC.index("open(laterArgs(argv), session.cwd, undefined, { PINK_OPEN_AGENT: agent,"):]
    block = block[: block.index("const background = backgroundSignal(data);")]
    assert "select(" not in block
    assert "const existing = sessions.findIndex((item) => item.agent === agent && item.owner === owner && !item.exited);" in MUX_SRC
    assert "if (existing >= 0) return select(existing), true;" in MUX_SRC


# 4b. dona das sessões de agente (driver owner_driver.mjs, pasta temporária)
@pytest.fixture(scope="module")
def owner() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(ROOT / "tests" / "owner_driver.mjs"), str(ROOT)], capture_output=True, text=True,
                          encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_lateral_com_a_principal_ativa_mostra_as_agentes_dela(owner: dict) -> None:
    assert owner["activeMain"]["agenteM"] is True
    assert owner["activeMain"]["agenteN"] is False


def test_sessao_sem_dona_na_lista_aparece_sempre(owner: dict) -> None:
    assert owner["activeMain"]["orfa"] is True


def test_agente_ativo_mostra_as_irmas_da_mesma_dona(owner: dict) -> None:
    assert owner["activeAgentOfM"] == {"agenteM": True, "agenteN": False}


def test_irma_ativa_mostra_as_agentes_da_dona_comum(owner: dict) -> None:
    assert owner["activeIrma"] is True


def test_hits_de_select_seguem_o_indice_original(owner: dict) -> None:
    assert owner["hitsOriginalIndex"] is True


def test_lista_salva_restaura_dona_e_agente(owner: dict) -> None:
    assert owner["restoreOwnerField"] is True
    assert owner["restoreAgent"] == "revisor"


# 6. opencode: turno visto pelo banco (node:sqlite falso, pasta temporária)
def test_turno_parado_sem_nada_rodando(owner: dict) -> None:
    assert owner["turnBase"] == {"compacting": False, "compactions": 1, "inFlight": False, "quiet": 999300}


def test_compactacoes_contam_so_depois_de_since(owner: dict) -> None:
    assert owner["turnSinceCount"] == 0


def test_compactando_agora_vem_do_time_compacting(owner: dict) -> None:
    assert owner["turnCompacting"] is True


def test_ferramenta_rodando_ou_subagente_ocupado_conta_como_trabalho(owner: dict) -> None:
    assert owner["turnRunning"] is True
    assert owner["turnChildBusy"] is True


def test_sessao_ou_banco_ausente_nao_vigia(owner: dict) -> None:
    assert owner["turnUnknown"] is None and owner["turnNoFile"] is None


def test_limite_de_parada_e_3_min_e_retomada_leva_o_pedido(owner: dict) -> None:
    assert owner["stallMs"] == 180000
    assert owner["resumeMentionsText"] is True


# 6b. send: vigia só no opencode, aviso de compactação, parada presa e uma retomada (checagem de fonte)
def test_vigia_de_15s_so_para_opencode() -> None:
    assert "const watch = isOpencode(current.agent)" in AGENTE_SRC
    assert "}, 15000)" in AGENTE_SRC


def test_parada_presa_cancela_uma_vez_e_retoma_com_resumeText() -> None:
    assert "const stuck = !asking && !state.inFlight && !state.compacting && (state.quietMs ?? 0) > STALL_MS && Date.now() - seen > STALL_MS;" in AGENTE_SRC
    assert "if (resumeAfter && active === current) return void send(resumeText(text), ctx, true);" in AGENTE_SRC
    assert "if (!auto) {" in AGENTE_SRC and "} else if (!warned) {" in AGENTE_SRC


def test_pergunta_aberta_marca_asking_e_nao_conta_como_parada() -> None:
    assert "asking = true;" in AGENTE_SRC and "const stuck = !asking" in AGENTE_SRC


# 5. pink-equipe
def test_dentro_do_mux_o_open_escreve_o_sinal_e_nao_abre(facts: dict) -> None:
    assert facts["insideOsc"] is True
    assert facts["insideNoNewSession"] == facts["outsideNewSession"] == 1  # só a chamada de fora abriu


def test_fora_do_mux_segue_o_newsession(facts: dict) -> None:
    assert facts["outsideNewSession"] == 1


def test_session_start_grava_agente_nome_e_modelo(facts: dict) -> None:
    assert facts["startEntry"] == {"type": "pink-meu-agente", "data": {"slug": "revisor"}}
    assert facts["startName"] == "Revisor"
    assert facts["startModel"] == "p/x"


def test_variavel_vale_uma_vez(facts: dict) -> None:
    assert facts["startVarGone"] is True
    assert facts["startSecondNoop"] is True


def test_equipe_grava_lider_e_equipe_com_o_nome_da_equipe(facts: dict) -> None:
    assert facts["startTeamEntry"] == {"type": "pink-meu-agente", "data": {"slug": "revisor", "team": "time-a"}}
    assert facts["startTeamName"] == "Equipe Time A"


def test_slug_inexistente_avisa_e_nao_grava(facts: dict) -> None:
    assert facts["startUnknownWarns"] is True and facts["startUnknownNoEntry"] is True


# 7. compactação (pink-ui): status fixo enquanto compacta, aviso ao terminar ou falhar (checagem de fonte)
def test_compactando_liga_o_status_e_avisa() -> None:
    assert 'pink.on("session_before_compact"' in UI_SRC
    assert 'ctx?.ui?.setStatus?.("pink-compactando", t("⟳ compactando a conversa…"' in UI_SRC
    assert "Compactando a conversa para caber no contexto…" in UI_SRC


def test_compactou_limpa_o_status_e_diz_o_que_segue() -> None:
    block = UI_SRC[UI_SRC.index('pink.on("session_compact", async'):]
    block = block[: block.index("pink.on(\"session_compact_failed\"")]
    assert 'setStatus?.("pink-compactando", undefined)' in block
    assert "event?.willRetry || event?.reason === \"overflow\"" in block
    assert "retomando o pedido" in block and "seguindo de onde parou" in block


def test_falha_limpa_o_status_e_so_avisa_sem_aborto() -> None:
    block = UI_SRC[UI_SRC.index('pink.on("session_compact_failed", async'):]
    block = block[: block.index('pink.on("turn_start"')]
    assert 'setStatus?.("pink-compactando", undefined)' in block
    assert "if (!event?.aborted) toast(" in block
    assert "Use /compact para tentar de novo." in block
