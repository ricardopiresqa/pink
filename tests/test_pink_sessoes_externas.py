# ruff: noqa: E501
"""Card 1dfwh7kj6m5 (Pink 1.0.51): sessões de outros agentes no /resume da mesma pasta.

Dois drivers de node: o primeiro lê extensions/pink-sessoes-externas.ts direto do repo; o segundo roda o Pink construído
(pink-agente e o runExternal do pacote) com um pi falso. Tudo é sintético numa pasta temporária: a casa do processo e a
lixeira apontam para ela, e o banco do OpenCode é falso. Nenhum agente de verdade, nada do ~/.claude/.codex/.cline/.gemini
real. Quando um critério falha, o teste diz o que faltou; o produto não é corrigido aqui.
"""

from __future__ import annotations

import filecmp
import json
import subprocess
import sys
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, package_dir  # noqa: E402, F401 - fixtures do pacote construido

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "pink_sessoes_externas_driver.mjs"
BUILT_DRIVER = ROOT / "tests" / "pink_sessoes_externas_built_driver.mjs"


def _run(script: Path, *args: str, timeout: int = 180) -> dict:
    done = subprocess.run(["node", str(script), *args], capture_output=True, timeout=timeout, check=False, stdin=subprocess.DEVNULL)
    stderr = done.stderr.decode("utf-8", "replace")
    assert done.returncode == 0, stderr[-1200:]
    return json.loads(done.stdout.decode("utf-8").strip().splitlines()[-1])


@pytest.fixture(scope="module")
def fontes(tmp_path_factory: pytest.TempPathFactory) -> dict:
    return _run(DRIVER, str(ROOT), str(tmp_path_factory.mktemp("sessoes-fontes")))


@pytest.fixture(scope="module")
def embutido(package_dir: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    return _run(BUILT_DRIVER, str(package_dir), str(tmp_path_factory.mktemp("sessoes-pacote")))


# ---- criterio 1: sessões da pasta com a etiqueta do agente, título e data ----------------------------------------------
def test_criterio_1_etiqueta_titulo_e_data(fontes: dict) -> None:
    assert fontes["claudeFolder"] == "C--Projetos-Pink"  # cwd com não-alfanumérico trocado por "-"
    info = fontes["infos"]
    assert info["claude:a1"] == {"path": "pink-externa:claude:a1", "name": "[Claude] Relatório de vendas", "created": "2026-11-20T10:00:00.000Z", "messageCount": 1}
    assert info["claude:a2"]["name"] == "[Claude] Gerar planilha"  # título do fim de arquivo maior que o trecho lido
    assert info["claude:a3"]["name"] == "[Claude] revisar o login"  # sem título: o 1º pedido, sem o cabeçalho do Pink
    assert info["codex:cx-1"]["name"] == "[Codex] ajustar o build" and info["codex:cx-1"]["created"] == "2026-12-01T09:00:00.000Z"
    assert info["cline:cl-1"]["name"] == "[Cline] listar tarefas" and info["cline:cl-1"]["created"] == "2026-11-30T08:00:00.000Z"
    assert info["gemini:gm-1"]["name"] == "[Gemini] explicar o módulo" and info["gemini:gm-1"]["created"] == "2026-11-29T12:00:00.000Z"
    assert info["opencode:oc-1"]["name"] == "[OpenCode] Refatorar rotas"
    assert fontes["codex"] is not None  # o bloco de exclusão do Codex usa a mesma listagem


def test_criterio_1_asked_tira_o_cabecalho_do_pink_e_limita(fontes: dict) -> None:
    assert fontes["asked"] == ["fazer X", "", "", "texto com espaços", "de lista", 200]


def test_criterio_1_cache_relê_quando_o_arquivo_muda(fontes: dict) -> None:
    assert fontes["cache"] == {"firstTitle": "antes", "secondTitle": "depois"}


def test_criterio_1_a_etiqueta_de_sessao_em_uso_aparece_na_lista(fontes: dict) -> None:
    ids = {(item["agent"], item["id"]) for item in fontes["items"]}
    assert ("claude", "a7") in ids and ("claude", "a10") in ids


# ---- criterio 2: outras pastas e subagentes ficam de fora -----------------------------------------------------------------
def test_criterio_2_outras_pastas_e_subagentes_nao_aparecem(fontes: dict) -> None:
    titles = fontes["titles"]
    for proibido in ["de outra pasta", "SUB claude", "SUB a8", "SUB codex", "codex de outra pasta", "SUB gemini", "gemini de outra pasta", "cline de outra pasta"]:
        assert proibido not in titles, proibido
    ids = {item["id"] for item in fontes["items"]}
    for proibido in ["cx-2", "cx-3", "gm-2", "gm-3", "cl-2", "pasta", "bad"]:
        assert proibido not in ids, proibido


def test_criterio_2_codex_aceita_caixa_diferente_no_cwd(fontes: dict) -> None:
    assert "codex maiusculo" in fontes["titles"]


# ---- criterio 3: escolher abre sessão nova já no agente e a próxima mensagem retoma pelo id -------------------------
def test_criterio_3_escolha_abre_no_agente_e_retoma_pelo_id(embutido: dict) -> None:
    assert ["pink-externa:claude:s-antiga", "[Claude] pedido antigo"] in embutido["list"]
    assert embutido["isExternal"] == [True, False]
    assert embutido["open"] is True
    assert embutido["s3"] == [["s-antiga", None], ["s-antiga", None]]  # 1ª e 2ª mensagem com o mesmo id
    assert embutido["pendingCleared"] is True


def test_criterio_3_escolha_velha_e_ignorada_e_limpa(embutido: dict) -> None:
    assert embutido["stale"] == {"cleared": True, "runs": 0}


def test_criterio_3_nova_instancia_da_extensao_ve_a_escolha(embutido: dict) -> None:
    assert embutido["newInstance"] == [["s-antiga", None]]


# ---- criterio 4: sessão do Claude em uso (< 2 min) vai com --fork-session -------------------------------------------------
def test_criterio_4_mexida_depois_da_lista_liga_o_fork(embutido: dict) -> None:
    assert embutido["forkOpen"] is True and embutido["forkPending"] is True and embutido["forkAuto"] is False  # em uso: só marca; a pergunta decide
    assert embutido["fork"] == [["s-apos-lista", True]]


def test_criterio_4_runexternal_manda_fork_na_1a_e_retoma_sem_ele_depois(embutido: dict) -> None:
    first = embutido["forkFirst"]
    assert first["args"][-3:] == ["--resume", "s-em-uso", "--fork-session"]
    assert first["id"] == "claude-sess" and first["fork"] is False  # o init trocou o id e apagou o fork
    second = embutido["forkSecond"]
    assert second["args"][-2:] == ["--resume", "claude-sess"] and "--fork-session" not in second["args"]


def test_criterio_4_inuse_pela_data_atual(fontes: dict) -> None:
    assert fontes["inUse"] == {"a7": True, "a1": False}


# ---- criterio 5: excluir move para a lixeira; OpenCode exporta antes; em uso não sai -------------------------------------
def test_criterio_5_sessao_em_uso_nao_sai(fontes: dict) -> None:
    for key in ["busy", "staleList"]:
        assert fontes[key]["ok"] is False and "em uso" in fontes[key]["error"], key
        assert fontes[key]["stillThere"] is True, key


def test_criterio_5_claude_vai_para_lixeira_com_subpasta(fontes: dict) -> None:
    claude = fontes["claude"]
    assert claude["ok"] is True and claude["method"] == "trash" and claude["fileGone"] and claude["folderGone"]
    assert any(name.endswith("-a1.jsonl") for name in claude["trashed"])
    assert any(name.endswith("a1/subagents/agent-x.jsonl") for name in claude["trashed"])


def test_criterio_5_falha_no_arquivo_principal_devolve_a_subpasta(fontes: dict) -> None:
    rollback = fontes["sidecarRollback"]
    assert rollback["ok"] is False and rollback["folderBack"] is True and rollback["fileBack"] is True
    assert rollback["trashHasA8"] is False  # nunca metade na lixeira


def test_criterio_5_outro_disco_copia_e_depois_tira_o_original(fontes: dict) -> None:
    assert fontes["exdev"] == {"ok": True, "error": None, "originalGone": True, "copied": True}


def test_criterio_5_codex_vai_para_lixeira(fontes: dict) -> None:
    assert fontes["codex"]["ok"] is True and fontes["codex"]["fileGone"] is True


def test_criterio_5_cline_vai_para_lixeira_quando_idle(fontes: dict) -> None:
    # sessão Cline parada há dias (o json tem data antiga) deve sair; o diretório da sessão foi criado agora
    cline = fontes["cline"]
    assert cline["ok"] is True, cline.get("error")
    assert cline["folderGone"] is True


def test_criterio_5_opencode_exporta_antes_e_so_entao_apaga(fontes: dict) -> None:
    ok = fontes["opencodeOk"]
    assert ok["ok"] is True and ok["calls"] == ["opencode session export oc-1", "opencode session delete oc-1"]
    assert "Refatorar rotas" in ok["exported"]


def test_criterio_5_opencode_sem_export_nao_apaga(fontes: dict) -> None:
    no = fontes["opencodeNoExport"]
    assert no["ok"] is False and no["calls"] == ["opencode session export oc-1"]


def test_criterio_5_opencode_falha_no_delete_mantem_a_exportacao(fontes: dict) -> None:
    no = fontes["opencodeNoDelete"]
    assert no["ok"] is False and no["calls"] == ["opencode session export oc-1", "opencode session delete oc-1"] and no["exportKept"] is True


def test_criterio_5_desconhecida_e_nao_externa_nao_mexem_em_nada(fontes: dict) -> None:
    assert fontes["unknown"] == {"ok": False, "error": "sessão não encontrada"}
    assert fontes["notExternal"] == {"ok": False, "untouched": True}


def test_criterio_5_excluir_pelo_gancho_manda_para_a_lixeira_do_pink(embutido: dict) -> None:
    assert embutido["del"] == {"ok": True, "method": "trash", "gone": True, "inTrash": 1}


# ---- criterio 6: arquivo ou banco quebrado não quebra o /resume ----------------------------------------------------------
def test_criterio_6_arquivo_quebrado_nao_derruba_a_lista(fontes: dict) -> None:
    assert "pedido misto apesar do lixo" in fontes["titles"]  # linha ruim no começo não impede o resto
    assert fontes["onlyBrokenAgents"] == 0


def test_criterio_6_banco_quebrado_ou_ausente_vira_lista_vazia(fontes: dict) -> None:
    assert fontes["brokenDb"] == 0 and fontes["throwingDb"] == 0 and fontes["missingDb"] == 0


def test_criterio_6_opencode_legado_e_junta_as_duas_tabelas_sem_repetir(fontes: dict) -> None:
    assert fontes["legacyDb"] == 1  # 1.x: só a tabela "session"
    assert fontes["bothDb"] == ["oc-1", "oc-2", "oc-3"]  # 2.x: oc-1 nas duas tabelas sai uma vez


# ---- historico na tela (1.0.52): últimas conversas, só texto, do fim do arquivo --------------------------------------------
def test_historico_claude_pula_tool_result_sidechain_meta_e_comando(fontes: dict) -> None:
    assert fontes["hClaude"] == [{"ask": "pedido 1", "answer": "resposta 1a\n\nresposta 1b"}, {"ask": "pedido 2", "answer": "resposta 2"}]
    dump = json.dumps(fontes["hClaude"], ensure_ascii=False)
    for proibido in ["SAIDA-LONGA", "SIDE", "META", "/clear"]:
        assert proibido not in dump, proibido


def test_historico_arquivo_maior_que_a_janela_le_so_o_fim(fontes: dict) -> None:
    turns = fontes["hBig"]  # arquivo de 33 MB: a janela é de 32 MB
    assert len(turns) == 15  # limite padrão
    assert turns[0]["ask"] == "fim 6" and turns[-1]["ask"] == "fim 20"
    assert turns[-1]["answer"] == "resposta 20"
    assert "PRIMEIRA-CORTADA" not in json.dumps(turns, ensure_ascii=False)  # começa antes da janela


def test_historico_resposta_longa_guarda_o_fim_do_texto(fontes: dict) -> None:
    # comportamento medido: a resposta fica com os últimos 4000 caracteres (o começo some); o pedido fica com os 4000 primeiros
    turn = fontes["hLong"][0]
    assert len(turn["answer"]) == 4000 and turn["answer"].endswith("FIM")
    assert len(turn["ask"]) == 4000


def test_historico_dos_outros_agentes(fontes: dict) -> None:
    assert fontes["hCodex"] == [{"ask": "ajuste o build", "answer": "feito"}]
    assert fontes["hGemini"] == [{"ask": "explica", "answer": "explicação"}, {"ask": "segunda", "answer": "resposta modelo"}]
    assert fontes["hCline"] == [{"ask": "listar tarefas", "answer": "ok"}]


def test_historico_opencode_fica_vazio_e_ilegivel_vira_lista_vazia(fontes: dict) -> None:
    assert fontes["hOpencode"] == []
    assert fontes["hMissing"] == {"claude": [], "cline": []}
    assert fontes["hBroken"] == []


def test_pink_agente_mostra_pedido_e_resposta_na_ordem_e_liga_com_o_id(embutido: dict) -> None:
    # ordem: pedido, resposta (com details.session do id escolhido), ... e só depois o agente liga
    assert embutido["histOrder"] == [
        ["pink-agente-pedido", True, None, "› claude: primeira pergunta"],
        ["pink-agente", True, "s-hist", "primeira resposta"],
        ["pink-agente-pedido", True, None, "› claude: segunda pergunta"],
        ["pink-agente", True, "s-hist", "segunda resposta"],
    ]
    assert any("últimas 2 conversas" in note for note in embutido["histNotes"])
    assert embutido["histNext"] == [["s-hist", None]]  # a próxima mensagem retoma pelo id


# ---- criterio 7: build 1.0.52 e os 8 patches no pacote -------------------------------------------------------------------
def test_criterio_7_build_gera_o_pacote(built: dict) -> None:
    assert built["package_dir"] and Path(built["package_dir"]).is_dir()


def test_criterio_7_oito_patches_sessoes_externas_estao_no_pacote_gerado() -> None:
    spec = json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))
    version = spec["package_json"]["set"]["version"]  # não fixa a versão: o rebrand.json é a fonte e sobe a cada release
    package = ROOT / "out" / "work" / "package"
    assert package.is_dir(), "rode python -X utf8 build_pink.py antes"
    ext = [item for item in spec["replacements"] if item["id"].startswith("sessoes-externas-")]
    assert len(ext) == 8
    for item in ext:
        text = (package / item["file"]).read_text(encoding="utf-8")
        assert text.count(item["replace"]) == item["count"], item["id"]
    assert json.loads((package / "package.json").read_text(encoding="utf-8"))["version"] == version, "pacote com outra versão: rebuild"
    assert filecmp.cmp(package / "extensions" / "pink-sessoes-externas.ts", ROOT / "extensions" / "pink-sessoes-externas.ts", shallow=False), "pacote desatualizado: rebuild"


def test_criterio_7_extensao_do_pacote_carrega_no_pink_construido(embutido: dict) -> None:
    assert embutido["open"] is True  # o pink-agente importou o módulo do pacote e rodou o gancho


# ---- nenhum teste toca a casa real -------------------------------------------------------------------------------------
def test_os_drivers_usam_a_casa_falsa() -> None:
    for script in (DRIVER, BUILT_DRIVER):
        text = script.read_text(encoding="utf-8")
        assert "process.env.USERPROFILE = home" in text and "process.env.HOME = home" in text

def test_reabrir_traz_so_o_que_foi_dito_no_agente_depois_do_ultimo_pedido_gravado(fontes: dict) -> None:
    assert fontes["syncNovos"] == ["pergunta 3", "pergunta 4"]
    assert fontes["syncNada"] == []
    # sem pedido em comum não há como alinhar: não copia nada (evita duplicar a conversa)
    assert fontes["syncSemReferencia"] == []
    assert fontes["syncSemGravado"] == []

def test_historico_do_opencode_vem_do_banco_nos_dois_formatos(fontes: dict) -> None:
    esperado = [{"ask": "pergunta A", "answer": "resposta A"}, {"ask": "pergunta B", "answer": "resposta B"}]
    assert fontes["ocV2"] == esperado
    assert fontes["ocV1"] == [{"ask": "pergunta L", "answer": "resposta L"}]
    assert fontes["ocC"] == [{"ask": "pergunta C", "answer": "resposta C"}]  # content em texto puro e linha quebrada não derrubam
    assert fontes["ocLimite"] is False  # sem corte por tamanho na consulta: a linha grande fica com "…" (test_pink_revisao_final)


def test_sincronizar_repetidos_alinha_pela_sequencia(fontes: dict) -> None:
    assert fontes["syncRepetidos"] == ["pergunta X"]  # o 2º "continue" é o gravado; o X é o que falta
    assert fontes["syncRepetidosUmGravado"] == ["pergunta Y", "continue"]  # o "continue" direto no agente volta
    assert fontes["syncIgualAoUltimo"] == []
    assert fontes["ocBroken"] == [] and fontes["ocSemArquivo"] == []
