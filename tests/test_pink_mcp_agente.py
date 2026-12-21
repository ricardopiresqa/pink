"""pink_tarefa com `agente` (extensions/pink-mcp-server.mjs + pink-roteamento.mjs, 1.0.98, decisão do dono 2026-12-11).

Regra única (igual à ferramenta subagent): MEUS AGENTES -> persona do Thoth (só com o Thoth ligado) -> subagente comum.
Nome que não existe NÃO é erro: vira subagente comum, sem ler nem gravar caminho fora da pasta.
Sem PTY e sem Pink real: tests/mcp_agente_driver.mjs injeta Thoth, persona, réplica e o processo (start falso).
"""
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "mcp_agente_driver.mjs"
SERVER = ROOT / "extensions" / "pink-mcp-server.mjs"
ROTEAMENTO = ROOT / "extensions" / "pink-roteamento.mjs"
# nomes de persona que não podem aparecer no código da ponte nem do roteamento (o agente escolhe pelo nome, nunca por nome fixo)
PERSONAS = ["cloud", "tifa", "cid", "argus", "sephiroth", "yuffie", "renoir", "maelle", "esquie", "luccia", "nikki",
            "cenobia", "quadratus", "glenn", "monoco", "dirge", "valus", "kuromori", "celosia", "avion", "pelagia",
            "hydrus", "phaedra", "aerith", "basaran", "gaius", "malus", "vincent", "red-xiii"]


def _run(scratch: Path, env_extra: dict | None = None, mode: str | None = None) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_MCP_DEPTH", "PINK_MCP_TIMEOUT_MS")}
    env.update(env_extra or {})
    env["PINK_DEPS_DIR"] = env.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    args = ["node", str(DRIVER), str(ROOT), str(scratch)] + ([mode] if mode else [])
    run = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    line = [item for item in run.stdout.splitlines() if item.startswith("{")]
    assert line, run.stderr[-1500:]
    return json.loads(line[-1])


@pytest.fixture(scope="module")
def obs(tmp_path_factory: pytest.TempPathFactory) -> dict:
    return _run(tmp_path_factory.mktemp("mcp_agente"))


# ---------------------------------------------------------------- roteamento (as situações do dono)
def test_caixa_e_acento_diferentes_resolvem_para_o_agente_do_pink(obs: dict) -> None:
    assert obs["acento"] == {"chamados": ["revisao", "revisao"]}


def test_sem_thoth_e_sem_agente_com_o_nome_vai_para_o_comum_sem_erro(obs: dict) -> None:
    assert obs["semThothSemAgente"]["isError"] is False
    assert obs["semThothSemAgente"]["chamados"] == ["fantasma"]  # o subagente comum, com o nome pedido
    assert obs["semThothSemAgente"]["modelo"] == "anthropic/claude-sonnet"  # modelo padrão de MEUS AGENTES


def test_sem_thoth_com_agente_em_meus_agentes_vai_para_ele(obs: dict) -> None:
    assert obs["semThothComAgente"] == {"isError": False, "nota": False, "texto": "ok", "chamados": ["revisao"], "modelo": "anthropic/claude-sonnet"}


def test_com_thoth_e_agente_de_mesmo_nome_vai_para_o_do_pink_sem_consultar_persona(obs: dict) -> None:
    assert obs["comThothMesmoNome"]["chamados"] == ["revisao"]
    assert obs["comThothMesmoNome"]["personaConsultada"] == 0
    assert obs["comThothMesmoNome"]["replicas"] == 0


def test_com_thoth_sem_agente_e_com_persona_usa_a_persona_e_cria_a_replica(obs: dict) -> None:
    p = obs["personaComThoth"]
    assert p["isError"] is False and p["chamados"] == ["arquiteto"]
    assert p["replicas"] == 1 and p["replicaExiste"] is True
    assert p["replicaModelo"] == "anthropic/claude-sonnet"  # a réplica usa o modelo remoto de MEUS AGENTES
    assert p["corpoPersona"] > 0  # a persona entrou como instrução


def test_replica_nunca_sobrescreve_arquivo_existente(obs: dict) -> None:
    assert obs["naoSobrescreve"] == {"criada": False, "motivo": "a réplica já existe", "conteudo": "MARCADOR"}


def test_replica_so_com_modelo_remoto_sem_modelo_remoto_nao_cria_e_recusa(obs: dict) -> None:
    assert obs["replicaSoRemoto"] == {"isError": True, "criouArquivo": False, "chamados": 0}


def test_thoth_que_cai_no_meio_vira_aviso_e_comum(obs: dict) -> None:
    assert obs["thothCai"]["isError"] is False
    assert obs["thothCai"]["nota"] is True  # o aviso vem na resposta
    assert obs["thothCai"]["chamados"] == ["fantasma"]


def test_thoth_desligado_com_persona_disponivel_segue_comum_sem_replica(obs: dict) -> None:
    assert obs["thothDesligadoComPersona"]["chamados"] == ["arquiteto"]
    assert obs["thothDesligadoComPersona"]["replicas"] == 0
    assert obs["thothDesligadoComPersona"]["isError"] is False


def test_caminhos_com_barra_ou_pontos_viram_comum_sem_ler_nem_gravar_fora(obs: dict) -> None:
    c = obs["caminhos"]
    assert c["chamados"] == ["../x", "sub/arquiteto", "..\\arquiteto", "../../arquiteto"]  # todos como comum, com o nome pedido
    assert c["replicas"] == 0  # nada gravado
    assert c["corposPersona"] == [0, 0, 0, 0]  # nenhuma persona lida


def test_nome_renomeado_o_antigo_vira_comum_e_o_novo_vai_para_o_agente(obs: dict) -> None:
    assert obs["renomeado"]["chamados"] == ["Revisão Final", "revisao"]


def test_agente_novo_antes_e_comum_e_depois_do_agente(obs: dict) -> None:
    assert obs["novo"]["chamados"] == ["novo", "novo"]  # 1ª: comum; 2ª: o arquivo novo
    # o 2º item tem de ser o agente do Pink: a resposta sai pelo id do agente (slug)
    assert obs["novo"]["chamados"][1] == "novo"


def test_sem_agente_e_sem_modelo_remoto_recusa_sem_spawn(obs: dict) -> None:
    assert obs["semPadrao"] == {"isError": True, "chamados": 0}


def test_comum_sem_nenhum_modelo_remoto_em_meus_agentes_recusa_com_mensagem(obs: dict) -> None:
    # rodada de 2026-12-11 (coordenação): o comum sem modelo recusa com mensagem clara, sem spawn (antes: "sem erro" na decisão do dono)
    assert obs["comumSemModelo"]["isError"] is True
    assert "modelo remoto" in obs["comumSemModelo"]["texto"]


# ---------------------------------------------------------------- CLI externo e reserva (start falso)
def test_claude_roda_pelo_cli_com_a_tarefa_pela_entrada_padrao(obs: dict) -> None:
    c = obs["claudeCli"]
    assert c["error"] is False and c["command"] == "claude.exe"
    assert c["args"][:4] == ["-p", "--model", "sonnet", "--output-format"] and "--append-system-prompt" in c["args"]
    assert c["stdin"] == "faz algo"  # a tarefa vai pela entrada padrão, sem argumento posicional


def test_codex_roda_exec_com_o_corpo_e_a_tarefa_pela_entrada_padrao(obs: dict) -> None:
    c = obs["codexCli"]
    assert c["error"] is False and c["command"] == "codex.exe"
    # desde 1.0.100: sem edita o codex roda read-only; so com edita: true vira workspace-write (pink-mcp-server.mjs:134)
    assert c["args"] == ["exec", "-m", "gpt-5", "-s", "read-only", "--skip-git-repo-check", "-"]
    assert c["stdin"] == "Corpo X\n\nfaz algo"


def test_codex_com_edita_grava_na_pasta_workspace_write(obs: dict) -> None:
    c = obs["codexEditaCli"]
    assert c["error"] is False and c["command"] == "codex.exe"
    assert c["args"] == ["exec", "-m", "gpt-5", "-s", "workspace-write", "--skip-git-repo-check", "-"]
    assert c["stdin"] == "Corpo X\n\nfaz algo"


def test_opencode_roda_run_pelo_cmd_com_o_modelo_completo(obs: dict) -> None:
    c = obs["opencodeCli"]
    assert c["error"] is False and c["command"] == "opencode.cmd" and c["shell"] is True
    assert c["args"][:3] == ["run", "-m", "opencode/anthropic/claude-x"]


def test_cli_ausente_passa_para_a_reserva_nativa(obs: dict) -> None:
    assert obs["cliAusente"] == {"error": False, "spawns": 1, "modelos": ["anthropic/b"], "comandoNativo": True}


def test_reserva_local_e_descartada(obs: dict) -> None:
    assert obs["reservaLocalDescartada"] == {"error": False, "modelos": ["anthropic/a", "openai/b"]}  # ollama/x nunca roda


def test_modelo_nativo_continua_como_antes(obs: dict) -> None:
    assert obs["nativo"] == {"error": False, "comandoNativo": True, "modelos": ["anthropic/a"], "temPFlag": True}


# ---------------------------------------------------------------- profundidade, caminhos e código
def test_profundidade_1_recusa_sem_spawn(tmp_path: Path) -> None:
    out = _run(tmp_path, {"PINK_MCP_DEPTH": "1"}, mode="depth")["depth"]
    assert out["error"] is True and out["spawned"] == 0
    assert "não roda em cadeia" in out["text"]


def test_codigo_da_ponte_e_do_roteamento_nao_tem_nome_de_persona() -> None:
    achados = []
    for path in (SERVER, ROTEAMENTO):
        code = path.read_text(encoding="utf-8").lower()
        achados += [f"{path.name}:{nome}" for nome in PERSONAS if re.search(rf"(?<![a-z-]){re.escape(nome)}(?![a-z-])", code)]
    assert achados == []
