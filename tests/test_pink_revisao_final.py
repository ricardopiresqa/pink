"""Revisão final do Pink (1.0.97): correções dos achados da segunda revisão (argus) e da revalidação (tifa).

Driver: tests/revisao_final_driver.mjs (processos falsos, SQLite temporário de verdade, /goal e lateral do mux).

Funcionalidade: fim da rodada dos processos e subagentes

  Cenário: o processo do Claude, do Codex e do ACP que fecha dispara o fim dos subagentes em segundo plano (late.end)
  Cenário: rodada ok com subagente em segundo plano não marca falha; rodada abortada marca
  Cenário: histórico do OpenCode: linha grande vem com "…", content como texto, JOIN só de texto, desempate por id
  Cenário: alinhamento do último pedido gravado
  Cenário: prova do /goal: placeholder com pontuação ou espaços antes do corte não conta
  Cenário: lateral do mux: erro ou bloqueio já visto não sobe de novo, e o estado continua visível
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("revisao_final_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory: pytest.TempPathFactory) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("revisao")
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=240, check=False, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    line = [item for item in done.stdout.splitlines() if item.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-1500:]}"
    return json.loads(line[-1])


def test_fechar_o_claude_encerra_os_subagentes_e_marca_o_processo_morto(obs: dict) -> None:
    # ends >= 1: o fim do processo e o closeKept chamam o late.end; a segunda chamada é no-op (endPending zera as listas)
    assert obs["claudeClose"]["ends"] >= 1 and obs["claudeClose"]["dead"] is True and obs["claudeClose"]["live"] is True


def test_fechar_o_codex_encerra_os_subagentes_e_marca_o_processo_morto(obs: dict) -> None:
    assert obs["codexClose"]["finished"] is True
    assert obs["codexClose"]["ends"] >= 1 and obs["codexClose"]["dead"] is True


def test_fechar_o_acp_encerra_os_subagentes_e_marca_o_processo_morto(obs: dict) -> None:
    # ends >= 1: o processo que sai já encerra a lateral (exited) e o closeKept (A2) encerra de novo; endPending é idempotente
    assert obs["acpClose"]["dead"] is True and obs["acpClose"]["ends"] >= 1


def test_rodada_ok_nao_marca_subagente_como_falha(obs: dict) -> None:
    assert obs["subagentOk"] == "done"  # antes: "failed" mesmo com a rodada certa


def test_rodada_abortada_marca_o_subagente_como_falha(obs: dict) -> None:
    assert obs["subagentAborted"]["state"] == "failed"
    assert obs["subagentAborted"]["threw"] == "Subagent was aborted"


def test_opencode_2x_linha_grande_vira_texto_marcado_e_o_par_fica(obs: dict) -> None:
    turns = obs["ocV2"]
    assert obs["ocV2Count"] == 2  # a linha de 250 KB não some: a resposta dela continua no par
    assert turns[0] == {"askLen": 10, "askEnd": "1", "askStart": "pergunta 1", "answer": "resposta 1"}
    assert turns[1]["askLen"] == 4000 and turns[1]["askEnd"] == "…" and turns[1]["askStart"] == "AAAAAAAAAAAA"
    assert turns[1]["answer"] == "resposta de texto puro"  # content como texto puro


def test_opencode_1x_so_partes_de_texto_e_ordem_por_id(obs: dict) -> None:
    assert obs["ocV1"] == [{"ask": "pergunta L", "answer": "primeiro\n\nsegundo"}]  # ferramenta e sintético fora; a->b pelo id
    # JOIN: p1 e p3 (texto de m1), a1 e b2 (texto de m2) e o m3 sem texto (linha nula): ferramenta p2 fica de fora
    assert obs["ocJoinRows"] == [5]


def test_alinhamento_do_ultimo_pedido_gravado(obs: dict) -> None:
    assert obs["lastFound"] is True
    assert obs["lastNotFound"] is False  # o último gravado não aparece no agente: quem chama avisa
    assert obs["lastNothingRecorded"] is True


def test_placeholder_com_pontuacao_nao_e_prova(obs: dict) -> None:
    goal = obs["goal"]
    assert goal["dot"] is False and goal["placeholderEvidence"] == "sem evidência"
    assert goal["ticks"] is False
    assert goal["parens"] is False
    assert goal["dots"] is False
    assert goal["notMet"] is False


def test_prova_real_continua_valendo_e_espacos_antes_do_corte_nao_zeram(obs: dict) -> None:
    goal = obs["goal"]
    assert goal["realProof"] is True and goal["realEvidence"] == "npm test passou (exit 0)"
    assert goal["spacesBefore"] is True  # 600 espaços antes da META não zeram o veredito
    assert goal["spacesPlaceholder"] is False


def test_prazo_da_meta_aborta_o_agente_mesmo_se_o_ctx_lancar(obs: dict) -> None:
    assert obs["goalDeadline"] == {"found": True, "abortCalls": 1, "stopped": True}


def test_erro_ou_bloqueio_visto_perde_o_destaque_mas_mantem_a_posicao_e_o_estado(obs: dict) -> None:
    # faixa de abas: a ordem é fixa (o erro não sobe a aba); ver tira só o destaque; o estado continua visível
    assert obs["muxOrdemFixaComErro"] is True  # criterio 4: a aba não muda de lugar com erro
    assert obs["muxBefore"] is True  # erro novo: a aba pede atenção
    assert obs["muxSeen"] is False  # visto: o destaque saiu
    assert obs["muxAttentionSeen"] is False
    assert obs["muxIcon"] == "!"  # o estado continua na aba
    assert obs["muxNewBlock"] is True  # bloqueio novo volta a esperar por você
    assert obs["muxBlockedSeenWaits"] is True  # bloqueado segue mostrando a pergunta pendente
    assert obs["muxBlockedSeen"] is True  # ordem fixa mesmo com bloqueio
    assert obs["muxBell"] is True  # sino novo volta a destacar
