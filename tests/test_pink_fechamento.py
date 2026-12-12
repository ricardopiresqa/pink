"""Rodada de fechamento (1.0.99): nome exato antes de mesmoAgente, porPersona (sem réplica à toa), plano B da cópia da réplica,
varredura dos patches do rebrand.json (sem nome de persona nem "general"), controles no LICOES.md e pacote reconstruído.

Drivers: tests/rodada_fechamento_driver.mjs (decisão do patch, lida do rebrand.json) e tests/rodada_fechamento_copia.mjs (plano B).
Só lê o pacote; tudo que é gravado fica em pasta temporária.
"""
import importlib.util
import json
import os
import re
import subprocess
import tarfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "tests"
TGZ = ROOT / "out" / "thothdev-pink-1.0.99.tgz"
SUBAGENT = ROOT / "out" / "work" / "package" / "examples" / "extensions" / "subagent" / "index.ts"
ANCORA_ANTIGA = "\tconst agent = agents.find((a) => a.name === agentName);"


def _env() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_MCP_TIMEOUT_MS", "PINK_CODING_AGENT_DIR")}
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    return env


def _json_da_ultima_linha(texto: str) -> dict:
    return json.loads([linha for linha in texto.splitlines() if linha.startswith("{")][-1])


def _personas() -> list[str]:
    # a lista de nomes de persona é a mesma do teste da ponte (um lugar só)
    spec = importlib.util.spec_from_file_location("mod_mcp_agente", TESTS / "test_pink_mcp_agente.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return list(mod.PERSONAS)


def _todos_os_patches(no: object) -> list[dict]:
    if isinstance(no, dict):
        achados = [no] if "replace" in no and "find" in no else []
        for filho in no.values():
            achados += _todos_os_patches(filho)
        return achados
    if isinstance(no, list):
        return [p for filho in no for p in _todos_os_patches(filho)]
    return []


@pytest.fixture(scope="module")
def obs(tmp_path_factory: pytest.TempPathFactory) -> dict:
    scratch = tmp_path_factory.mktemp("fechamento")
    run = subprocess.run(["node", "--no-deprecation", str(TESTS / "rodada_fechamento_driver.mjs"), str(ROOT), str(scratch)], capture_output=True, text=True, encoding="utf-8", timeout=300, check=False, env=_env(), cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return _json_da_ultima_linha(run.stdout)


def _copia(tmp_path_factory: pytest.TempPathFactory, modo: str) -> dict:
    pasta = tmp_path_factory.mktemp(f"copia-{modo}") / "agents"
    pasta.mkdir()
    run = subprocess.run(["node", "--no-deprecation", str(TESTS / "rodada_fechamento_copia.mjs"), str(ROOT), str(pasta), modo], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=_env(), cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return _json_da_ultima_linha(run.stdout)


# ---------------------------------------------------------------- 2) escolha do agente e réplica
def test_a_nome_exato_vence_o_arquivo_de_outro_agente_que_casa_por_mesmo_agente(obs: dict) -> None:
    assert obs["exatoVenceAlfabetica"] == "revisor"
    assert obs["exatoVenceInvertida"] == "revisor"  # a ordem do snapshot não muda o resultado
    assert obs["mesmoAgenteSozinhoErra"] == "Outro"  # controle: sem a regra do nome exato, o outro ganharia


def test_b_pedido_a_b_com_persona_a_b_e_agente_de_projeto_no_snapshot_nao_cria_replica(obs: dict) -> None:
    r = obs["espacoVsHifenComAgente"]
    assert r["agente"] == "a-b" and r["fonte"] == "thoth"
    assert r["replicasPedidas"] == [] and r["arquivos"] == []


def test_b_controle_sem_agente_no_snapshot_a_mesma_chamada_pede_a_replica(obs: dict) -> None:
    assert obs["espacoVsHifenControle"]["replicasPedidas"] == ["a-b"]


# ---------------------------------------------------------------- 2) plano B da cópia
def test_c_copia_normal_com_hard_link_negado_cria_a_replica(tmp_path_factory: pytest.TempPathFactory) -> None:
    r = _copia(tmp_path_factory, "normal")
    assert r["linkSyncChamado"] is True and r["criada"] is True and r["existe"] is True


def test_d_copia_com_erro_diferente_de_EEXIST_apaga_o_destino_parcial(tmp_path_factory: pytest.TempPathFactory) -> None:
    r = _copia(tmp_path_factory, "erro")
    assert r["criada"] is False and "falha de disco" in r["motivo"]
    assert r["existe"] is False and r["arquivos"] == []  # o destino parcial (escrito antes do erro) sumiu; o tmp também


def test_e_copia_com_tamanho_divergente_apaga_o_destino_e_a_replica_nao_nasce(tmp_path_factory: pytest.TempPathFactory) -> None:
    r = _copia(tmp_path_factory, "tamanho")
    assert r["criada"] is False and r["motivo"] == "a cópia da réplica saiu incompleta"
    assert r["existe"] is False and r["arquivos"] == []


def test_f_EEXIST_na_copia_nunca_apaga_o_arquivo_de_outro_processo(tmp_path_factory: pytest.TempPathFactory) -> None:
    r = _copia(tmp_path_factory, "eexist")
    assert r["criada"] is False and r["motivo"] == "a réplica já existe"
    assert r["existe"] is True and r["conteudo"] == "de outro processo"


def test_f_EEXIST_no_hard_link_nunca_apaga_o_arquivo_de_outro_processo(tmp_path_factory: pytest.TempPathFactory) -> None:
    r = _copia(tmp_path_factory, "linkeexist")
    assert r["criada"] is False and r["motivo"] == "a réplica já existe"
    assert r["existe"] is True and r["conteudo"] == "de outro processo"


# ---------------------------------------------------------------- 1) varredura dos patches (nomes de persona e "general")
def test_g_patches_do_rebrand_sem_nome_de_persona_nem_general() -> None:
    rebrand = json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))
    patches = _todos_os_patches(rebrand)
    assert len(patches) > 10  # a varredura pegou os patches de verdade
    nomes = _personas()
    achados = []
    for p in patches:
        texto = p["replace"]
        for nome in nomes:
            if re.search(r"\b" + re.escape(nome) + r"\b", texto, re.IGNORECASE):
                achados.append(f'{p.get("id")}: persona {nome}')
        # o agente embutido "general" (commit cab08d4, subagentes nativos) é anterior e fora do roteamento: decisão do Cid, não entra aqui
        if p.get("id") != "subagent-general-agent" and re.search(r"\bgeneral\b", texto, re.IGNORECASE):
            achados.append(f'{p.get("id")}: general')
    assert achados == []


def test_h_patch_subagent_aplicado_uma_vez_e_ancora_antiga_sumiu() -> None:
    texto = SUBAGENT.read_text(encoding="utf-8")
    assert texto.count("const direto = ") == 1
    assert texto.count("const porPersona = ") == 1
    assert texto.count(ANCORA_ANTIGA) == 0
    assert texto.count("resolveSubagent(") == 1


# ---------------------------------------------------------------- 3) LICOES.md sem controle
def test_i_licoes_sem_caractere_de_controle() -> None:
    arquivo = ROOT / "lessons" / "LICOES.md"
    assert arquivo.exists(), f"falta {arquivo}"
    dados = arquivo.read_bytes()
    controles = sorted({b for b in dados if (b < 0x20 and b not in (0x09, 0x0A, 0x0D)) or b == 0x7F})
    assert controles == [], f"controles no arquivo: {controles}"


# ---------------------------------------------------------------- 4) pacote reconstruído (leitura)
def test_j_tgz_1_0_99_com_os_arquivos_novos_e_o_patch_uma_vez() -> None:
    with tarfile.open(TGZ, "r:gz") as tgz:
        nomes = set(tgz.getnames())
        assert "package/extensions/pink-roteamento.mjs" in nomes
        assert "package/examples/extensions/subagent/pink-roteamento.mjs" in nomes
        pacote = json.loads(tgz.extractfile("package/package.json").read().decode("utf-8"))
        assert pacote["version"] == "1.0.99"
        subagente = tgz.extractfile("package/examples/extensions/subagent/index.ts").read().decode("utf-8")
        assert subagente.count("const porPersona = ") == 1
        assert subagente.count(ANCORA_ANTIGA) == 0
        assert "general" not in subagente[subagente.index("const direto"):subagente.index("const agent: AgentConfig")]
