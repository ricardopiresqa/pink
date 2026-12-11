# ruff: noqa: E501
"""AskUserQuestion do agente pela janela do Pink (1.0.82; extensions/pink-agente.ts: askQuestions, permission;
examples/extensions/subagent/external.ts: claudeLaunch e codexConn, item/tool/requestUserInput).
Roda contra o pacote construído (out/work/package, mesma build do tgz 1.0.82).

Gherkin:
  Funcionalidade: a pergunta do agente (AskUserQuestion) aparece clicável na janela do Pink
    Cenário: select escolhe uma opção e a resposta volta no formato do claude
      Quando a pessoa escolhe "Azul"
      Então devolve {behavior: "allow", updatedInput: {...input, answers: {"Qual cor?": "Azul"}}}
    Cenário: "Outra resposta (escrever)" usa o texto digitado
      Então answers = {"Qual cor?": "Roxo"}
    Cenário: multiSelect: escolhe duas opções e "Concluir" junta com vírgula
      Então answers = {"Quais cores?": "Azul, Verde"} e a opção escolhida sai da lista
    Cenário: pergunta sem opções usa o texto digitado
    Cenário: janela fechada devolve deny dizendo que a pessoa fechou
    Cenário: sem janela, ou janela sem select, devolve deny explicando "Sem janela do Pink"
    Cenário: Codex item/tool/requestUserInput: a resposta vai pelo id da pergunta; sem janela, {answers: {}}
    Cenário: claude haiku real pede AskUserQuestion pelo pipe; a janela escolhe e a resposta chega ao modelo
    Cenário: depois do closeKept não sobra claude nem codex desta rodada

Drivers: tests/pergunta_permissao_driver.mjs (falso) e tests/pergunta_real_driver.mjs (real, haiku).
Sem PINK_SUBAGENT nem PINK_MUX_CHILD no ambiente.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACOTE = ROOT / "out" / "work" / "package"
FALSO = ROOT / "tests" / "pergunta_permissao_driver.mjs"
REAL = ROOT / "tests" / "pergunta_real_driver.mjs"
PIDS: list[int] = []


def _env() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    return env


def _roda(script: Path, timeout: int = 600) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    if not (PACOTE / "extensions" / "pink-agente.ts").exists():
        pytest.skip("pacote construído não encontrado (out/work/package)")
    done = subprocess.run([node, str(script), str(PACOTE)], capture_output=True, text=True, encoding="utf-8",
                          timeout=timeout, check=False, stdin=subprocess.DEVNULL, env=_env(), cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def falso() -> dict:
    return _roda(FALSO)


# 1) permission() com AskUserQuestion
def test_select_escolhe_opcao_e_devolve_answers(falso: dict) -> None:
    assert falso["select"]["behavior"] == "allow"
    assert falso["select"]["updatedInput"]["answers"] == {"Qual cor?": "Azul"}
    assert falso["select"]["updatedInput"]["questions"][0]["question"] == "Qual cor?"
    assert falso["selectMostrou"] == ["Azul", "Verde", "Outra resposta (escrever)"]


def test_outra_resposta_usa_o_texto_digitado(falso: dict) -> None:
    assert falso["outra"]["behavior"] == "allow"
    assert falso["outra"]["updatedInput"]["answers"] == {"Qual cor?": "Roxo"}
    assert falso["outraLista"] == ["Azul", "Outra resposta (escrever)"]


def test_multiselect_concluir_junta_com_virgula(falso: dict) -> None:
    assert falso["multi"]["updatedInput"]["answers"] == {"Quais cores?": "Azul, Verde"}
    # depois da primeira escolha, a opção já escolhida sai e "Concluir" aparece
    assert falso["multiListaDepois"] == ["Verde", "Branco", "Outra resposta (escrever)", "Concluir"]


def test_pergunta_sem_opcoes_usa_o_texto(falso: dict) -> None:
    assert falso["semOpcoes"]["behavior"] == "allow"
    assert falso["semOpcoes"]["updatedInput"]["answers"] == {"Quanto tempo?": "pouco"}


def test_janela_fechada_devolve_deny(falso: dict) -> None:
    assert falso["fechada"]["behavior"] == "deny" and "fechou a pergunta" in falso["fechada"]["message"]


def test_sem_janela_ou_sem_select_nega_explicando(falso: dict) -> None:
    assert falso["semJanela"] == {"behavior": "deny", "message": "Sem janela do Pink para a pessoa responder: faça a pergunta em texto, com as opções numeradas."}
    assert falso["semSelect"]["behavior"] == "deny" and falso["semSelect"]["message"].startswith("Sem janela do Pink")


# 3) Codex requestUserInput
def test_codex_mapeia_a_resposta_pelo_id(falso: dict) -> None:
    assert falso["codexMapeado"]["resposta"] == {"answers": {"cor": {"answers": ["Verde"]}, "tempo": {"answers": ["pouco"]}}}
    assert falso["codexMapeado"]["stop"] == "stop"


def test_codex_sem_janela_devolve_answers_vazio(falso: dict) -> None:
    assert falso["codexSemJanela"]["resposta"] == {"answers": {}}


def test_codex_sem_funcao_devolve_answers_vazio(falso: dict) -> None:
    assert falso["codexSemFuncao"]["resposta"] == {"answers": {}}


# 2) claude haiku real pelo pipe
requer_claude = pytest.mark.skipif(not Path(os.environ.get("USERPROFILE", ""), ".local", "bin", "claude.exe").exists(), reason="claude.exe não encontrado")


@requer_claude
def test_real_haiku_pergunta_e_a_resposta_chega_ao_modelo() -> None:
    real = _roda(REAL, timeout=400)
    PIDS.extend(real["pids"])
    assert real["stop"] == "stop", real
    # a janela mostrou as opções da pergunta do modelo e escolheu "Verde" (padrão do driver)
    assert real["janela"] and real["janela"][0]["lista"][0] == "Azul" and real["janela"][0]["lista"][1] == "Verde", real
    assert "verde" in real["resposta"].lower(), real


def test_sem_orfaos_depois_do_closeKept() -> None:
    if not PIDS:
        pytest.skip("nenhum processo real foi aberto nesta rodada")
    vivos = []
    for pid in PIDS:
        done = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=False)
        if str(pid) in done.stdout:
            vivos.append(pid)
    assert vivos == [], f"processos desta rodada ainda vivos: {vivos}"
