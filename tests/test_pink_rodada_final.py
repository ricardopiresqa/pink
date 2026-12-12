"""Rodada final (1.0.99, 2026-12-11): os cenários do cloud (roteamento, réplica, CLI .cmd com shell, @, closeKept) e a
validação do pacote construído (out\\work\\package e o tgz). Só lê o pacote; nada é apagado nem gravado fora de pasta temporária.

Drivers: tests/rodada_final_driver.mjs (cenários 1-8, 10, 11) e tests/rodada_final_sem_link.mjs (cenário 9, com hook).
"""
import json
import os
import subprocess
import tarfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "tests"
PACOTE = ROOT / "out" / "work" / "package"
TGZ = ROOT / "out" / "thothdev-pink-1.0.99.tgz"
SUBAGENT = PACOTE / "examples" / "extensions" / "subagent" / "index.ts"
ANCORA_ANTIGA = "\tconst agent = agents.find((a) => a.name === agentName);"


def _env() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_MCP_TIMEOUT_MS", "PINK_CODING_AGENT_DIR")}
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    return env


def _acha_patch(no: object, id_: str) -> dict | None:
    # o rebrand.json guarda os patches em uma lista qualquer; procura o objeto com esse id em qualquer nível
    if isinstance(no, dict):
        if no.get("id") == id_:
            return no
        filhos = list(no.values())
    elif isinstance(no, list):
        filhos = no
    else:
        return None
    for filho in filhos:
        achado = _acha_patch(filho, id_)
        if achado is not None:
            return achado
    return None


def _ultima_linha_json(texto: str) -> dict:
    return json.loads([linha for linha in texto.splitlines() if linha.startswith("{")][-1])


@pytest.fixture(scope="module")
def obs(tmp_path_factory: pytest.TempPathFactory) -> dict:
    scratch = tmp_path_factory.mktemp("rodada")
    run = subprocess.run(["node", "--no-deprecation", str(TESTS / "rodada_final_driver.mjs"), str(ROOT), str(scratch)], capture_output=True, text=True, encoding="utf-8", timeout=300, check=False, env=_env(), cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return _ultima_linha_json(run.stdout)


@pytest.fixture(scope="module")
def sem_link(tmp_path_factory: pytest.TempPathFactory) -> dict:
    pasta = tmp_path_factory.mktemp("replica-sem-link") / "agents"
    pasta.mkdir()
    run = subprocess.run(["node", "--no-deprecation", str(TESTS / "rodada_final_sem_link.mjs"), str(ROOT), str(pasta)], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=_env(), cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return _ultima_linha_json(run.stdout)


# ---------------------------------------------------------------- cenários
def test_01_sem_agente_usa_o_padrao_inteiro(obs: dict) -> None:
    assert obs["s1"] == {"isError": False, "body": "Corpo padrao.", "skills": ["revisar"], "fallback": ["openai/y"], "model": "anthropic/x"}


def test_02_nome_inexistente_vira_subagente_comum(obs: dict) -> None:
    assert obs["s2"] == {"isError": False, "name": "fantasma", "body": "", "model": "anthropic/x"}


def test_03_thoth_ligado_com_agente_de_projeto_no_snapshot_nao_cria_replica(obs: dict) -> None:
    assert obs["s3"] == {"chamadas": 0, "body": "Corpo embutido.", "arquivo": False}


def test_04_persona_sem_agente_cria_replica_e_usa_na_primeira_chamada(obs: dict) -> None:
    assert obs["s4"]["existiaNaPrimeira"] is True
    assert obs["s4"]["corpoUsado"] == obs["s4"]["corpoPersona"]


def test_05a_claude_cmd_com_aspas_nas_instrucoes_e_recusado_e_a_reserva_roda(obs: dict) -> None:
    assert obs["s5a"] == {"error": False, "claudeSpawns": 0, "modelosReserva": ["anthropic/b"]}


def test_05b_claude_cmd_com_instrucoes_limpas_roda_com_shell_e_tarefa_pela_entrada(obs: dict) -> None:
    r = obs["s5b"]
    assert r["error"] is False and r["id"] == "claude.cmd" and r["shell"] is True
    assert r["temPrompt"] is True  # instruções no --append-system-prompt
    assert r["input"] == "tarefa limpa"  # a tarefa vai pela entrada padrão
    assert r["tarefaNosArgs"] is False


def test_06_codex_com_e_comercial_no_caminho_e_recusado_antes_do_spawn(obs: dict) -> None:
    assert obs["s6"] == {"error": False, "codexSpawns": 0, "modelosReserva": ["anthropic/b"]}


def test_07_opencode_cmd_com_quebras_vira_espaco_e_barra_final_e_recusada(obs: dict) -> None:
    r = obs["s7"]
    assert r["shell"] is True and r["separador"] is True
    assert r["mensagemLimpa"] is True  # \r e \n viraram espaço
    assert r["barraOcSpawns"] == 0 and r["barraModelosReserva"] == ["anthropic/b"] and r["barraErro"] is False


def test_08_tarefa_com_arroba_no_pink_p_ganha_espaco_depois_do_separador(obs: dict) -> None:
    assert obs["s8"] == {"separadorAntes": True, "mensagem": " @arquivo.md resuma"}


def test_09_replica_sem_hard_link_sai_pela_copia_e_nao_sobrescreve(sem_link: dict) -> None:
    assert sem_link["linkSyncChamado"] is True  # o hook pegou: o linkSync de pink-roteamento.mjs falhou de verdade
    assert sem_link["primeiraCriada"] is True  # então a criação só deu certo pela cópia COPYFILE_EXCL
    assert sem_link["segundaMotivo"] == "a réplica já existe"
    assert sem_link["arquivos"] == ["sem-link.md"]  # o tmp foi removido
    assert sem_link["conteudoPreservado"] is True


def test_10_descricao_com_u2028_e_u2029_vira_quebra_na_gravacao(obs: dict) -> None:
    assert obs["s10"] == {"criada": True, "semSeparadoresBrutos": True, "descricaoLida": "a\nb\nc"}


def test_11_closeKept_sem_conexao_viva_encerra_o_pendente_sem_erro(obs: dict) -> None:
    r = obs["s11"]
    assert r["erro"] is False and r["liveZero"] is True
    assert r["ends"] == 2  # uma chamada por closeKept; o end de endPending é idempotente (depois do primeiro, não há o que encerrar)


# ---------------------------------------------------------------- validação do pacote (leitura)
def test_12_patch_aplicado_uma_vez_sem_general_nem_nome_fixo() -> None:
    texto = SUBAGENT.read_text(encoding="utf-8")
    assert texto.count("resolveSubagent(") == 1  # só a chamada nova
    assert texto.count("const roteado = ") == 1
    assert texto.count(ANCORA_ANTIGA) == 0  # a âncora foi trocada, não duplicada
    assert "general" not in texto[texto.index("const direto"):texto.index("const agent: AgentConfig")]
    patch = _acha_patch(json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8")), "subagent-roteamento-lookup")
    assert patch is not None and patch["count"] == 1 and patch["find"] == ANCORA_ANTIGA
    for nome in ('"general"', '"argus"', '"cloud"', '"tifa"', '"cid"', '"sephiroth"'):
        assert nome not in patch["replace"]


def test_13_tgz_contem_os_arquivos_novos_e_versao_1_0_99() -> None:
    with tarfile.open(TGZ, "r:gz") as tgz:
        nomes = set(tgz.getnames())
        assert "package/extensions/pink-roteamento.mjs" in nomes
        assert "package/examples/extensions/subagent/pink-roteamento.mjs" in nomes
        assert "package/extensions/pink-mcp-server.mjs" in nomes
        pacote = json.loads(tgz.extractfile("package/package.json").read().decode("utf-8"))
        assert pacote["version"] == "1.0.99"
        subagente = tgz.extractfile("package/examples/extensions/subagent/index.ts").read().decode("utf-8")
        assert subagente.count("resolveSubagent(") == 1
