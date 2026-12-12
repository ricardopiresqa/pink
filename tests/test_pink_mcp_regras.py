"""Regras do pink_tarefa e do roteamento (rodada de 2026-12-11, coordenação): réplica, nomes, referência de modelo, EINVAL,
`--`, reserva, frontmatter de ida e volta, padrão do settings.json e --disallowedTools.

Driver: tests/mcp_regras_driver.mjs (tudo em pasta temporária; PINK_CODING_AGENT_DIR aponta para ela; processo falso).
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "mcp_regras_driver.mjs"


@pytest.fixture(scope="module")
def obs(tmp_path_factory: pytest.TempPathFactory) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_MCP_TIMEOUT_MS", "PINK_CODING_AGENT_DIR")}
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    scratch = tmp_path_factory.mktemp("regras")
    run = subprocess.run(["node", "--no-deprecation", str(DRIVER), str(ROOT), str(scratch)], capture_output=True, text=True, encoding="utf-8", timeout=300, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads([item for item in run.stdout.splitlines() if item.startswith("{")][-1])


def test_01_thoth_ligado_persona_sem_agente_cria_a_replica_e_usa_na_primeira_chamada(obs: dict) -> None:
    r = obs["r1"]
    assert r["isError"] is False
    assert r["replicaNaHora"] is True  # a réplica já existia quando o agente rodou
    assert r["replicaModelo"] == "anthropic/claude-sonnet"  # modelo remoto de MEUS AGENTES
    assert r["corpoUsado"] == r["corpoPersona"]  # a persona entrou como instrução na 1ª chamada


def test_02_pedido_argus_ARGUS_slug_resolvem_para_o_agente(obs: dict) -> None:
    assert obs["r2"]["ids"] == ["argus", "argus", "argus", "argus"]  # "Argus", "ARGUS", "argus" e "Árgus"
    assert obs["r2"]["modelos"] == ["anthropic/claude-sonnet"]


def test_03_agente_do_pink_com_persona_de_mesmo_nome_nao_gera_replica(obs: dict) -> None:
    assert obs["r3"]["chamadas"] == 0 and obs["r3"]["arquivoReplica"] is False
    assert obs["r3"]["usouCorpoDoPink"] is True


def test_04_cmd_com_EINVAL_cai_na_reserva(obs: dict) -> None:
    r = obs["r4"]
    assert r["error"] is False
    assert r["tentativas"][0] == {"command": "opencode.cmd", "native": False}  # o .cmd falhou ao abrir
    assert r["tentativas"][1]["native"] is True  # a reserva nativa rodou


def test_05_modelo_com_calc_e_recusado_antes_do_spawn(obs: dict) -> None:
    assert obs["r5"]["soRecusado"] == {"error": True, "spawns": 0, "texto": True}
    assert obs["r5"]["naReserva"] == {"modelos": ["anthropic/a", "openai/b"], "error": False}  # "x&calc" pulado sem spawn


def test_06_tarefa_com_inicio_hifen_hifen_vem_depois_do_separador(obs: dict) -> None:
    assert obs["r6"]["nativo"] == ["--", "--x"]
    assert obs["r6"]["opencode"] == ["--", "--x"]


def test_07_replica_nunca_sobrescreve_e_so_uma_das_chamadas_simultaneas_cria(obs: dict) -> None:
    r = obs["r7"]
    assert r["criadas"] == 1  # três processos ao mesmo tempo: uma só cria
    assert r["motivos"] == ["a réplica já existe", "a réplica já existe"]
    assert r["depoisMotivo"] == "a réplica já existe"
    assert r["conteudoPreservado"] is True


def test_08_frontmatter_vai_e_volta_com_aspas_barra_e_quebra_de_linha(obs: dict) -> None:
    r = obs["r8"]
    assert r["criada"] is True and r["descricaoIgual"] is True and r["corpoIgual"] is True and r["fallbackIgual"] is True
    assert r["parseDireto"] == {"name": 'a "b" c', "description": "x\\y"}


def test_09_persona_acima_de_8KB_nao_e_criada_e_slug_con_e_recusado(obs: dict) -> None:
    r = obs["r9"]
    assert r["grandeCriada"] is False and r["grandeMotivo"] is True and r["grandeArquivo"] is False
    assert r["limiteCriada"] is True  # exatamente 8 KB ainda cabe
    assert r["conCriada"] is False and r["conMotivo"] == "nome inválido ou reservado pelo Windows" and r["conArquivo"] is False
    assert r["lptCriada"] is False


def test_10_sem_agente_remoto_usa_o_padrao_remoto_do_settings_e_so_local_mostra_a_mensagem(obs: dict) -> None:
    r = obs["r10"]
    assert r["remotoUsado"] == "anthropic/claude-x" and r["remotoErro"] is False
    assert r["soLocalErro"] is True and r["soLocalMensagem"] is True


def test_11_erro_429_so_no_stderr_com_stdout_vazio_vai_para_a_reserva_e_com_saida_nao_repete(obs: dict) -> None:
    r = obs["r11"]
    assert r["soStderrModelos"] == ["anthropic/a", "openai/b"] and r["soStderrErro"] is False
    assert r["comSaidaModelos"] == ["anthropic/a"] and r["comSaidaErro"] is True  # saída no stdout: não repete


def test_12_args_do_claude_trazem_disallowedTools_do_pink_tarefa(obs: dict) -> None:
    assert obs["r12"] == {"temFlag": True, "valor": "mcp__pink__pink_tarefa"}


def test_comum_sem_modelo_remoto_recusa_com_mensagem(obs: dict) -> None:
    assert obs["comumSemModelo"]["isError"] is True


def test_13_sem_agente_o_padrao_de_meus_agentes_mantem_corpo_skills_e_reserva(obs: dict) -> None:
    # PRODUTO: a chamada sem `agente` passa por resolveSubagent("") e perde o corpo e as skills do agente padrão
    r = obs["r13"]
    assert r["body"] == "Corpo padrao."
    assert r["skills"] == ["revisar"]
    assert r["fallback"] == ["openai/y"]
