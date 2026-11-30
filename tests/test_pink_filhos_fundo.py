"""Subagentes em segundo plano do opencode (Pink, card 1dfwh7kh4bu): o pai (agente parado) recebe um pedido quando um filho
termina, morre (ocupado e sem mensagem há mais de 10 min) ou falha. Cobre a primeira olhada (só o morto conta), running ->
done, espera enquanto outro filho segue rodando, morto uma vez só, falhou, e o texto em PT com os nomes.

Fatos de tests/fundo_driver.mjs (node): node:sqlite falso em pasta temporária (XDG_DATA_HOME), relógio controlado e os
ticks reais do watchChildren. PINK_CODING_AGENT_DIR isolado. Não roda agente de verdade.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "fundo_driver.mjs"


@pytest.fixture(scope="module")
def fundo() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "XDG_DATA_HOME", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# consulta: filhos diretos, última mensagem, sem banco ou sem raiz
def test_consulta_so_traz_filhos_diretos_do_pai(fundo: dict) -> None:
    assert fundo["bgQuery"]["ids"] == ["c1"]  # o filho de outro pai não entra


def test_consulta_traz_a_ultima_mensagem(fundo: dict) -> None:
    assert fundo["bgQuery"]["lastOfC1"] is True


def test_sem_raiz_ou_sem_banco_nao_ha_filhos(fundo: dict) -> None:
    assert fundo["bgQuery"]["missingRoot"] == 0 and fundo["bgQuery"]["noFile"] == 0


# primeira olhada: o que terminou antes de o Pink abrir não é entregue
def test_primeira_olhada_com_filho_pronto_antigo_nao_entrega_nada(fundo: dict) -> None:
    assert fundo["firstGlance"] == {"finished": 0, "dead": 0, "state": "done"}


# estados
def test_running_para_done_entra_como_terminado(fundo: dict) -> None:
    assert fundo["runToDone"] == {"finished": ["done"], "dead": 0}


def test_morto_sai_uma_vez_so_e_o_estado_repetido_nao_se_repete(fundo: dict) -> None:
    assert fundo["deadOnce"] == {"first": 1, "repeated": 0, "finishedRepeated": 0}


def test_outcome_failed_vira_falhou_no_texto(fundo: dict) -> None:
    assert fundo["failed"]["states"] == ["failed"]
    assert "x: w (falhou)" in fundo["failed"]["text"]


def test_texto_em_pt_com_os_nomes(fundo: dict) -> None:
    assert fundo["ptNames"].startswith("Subagentes em segundo plano terminaram: tradutor: traduzir (pronto).")
    assert "Leia o resultado deles e continue de onde parou." in fundo["ptNames"]
    assert "parados há mais de 10 min sem nenhuma mensagem" in fundo["deadText"]
    assert "revisor: revisar tudo" in fundo["deadText"]


# relay pelo watchChildren, com o agente parado
def test_primeira_olhada_pelo_relay_nao_manda_nada(fundo: dict) -> None:
    assert fundo["relay"]["firstGlance"] == 0


def test_filho_rodando_nao_manda_pedido(fundo: dict) -> None:
    assert fundo["relay"]["running"] == 0


def test_um_pronto_com_outro_rodando_espera(fundo: dict) -> None:
    assert fundo["relay"]["waitsForRunning"] == 0


def test_quando_nenhum_segue_rodando_sai_um_pedido_so_com_os_prontos(fundo: dict) -> None:
    both = fundo["relay"]["bothDone"]
    assert len(both) == 1
    assert "tradutor: traduzir (pronto); revisor: sumarizar (pronto)" in both[0]


def test_morto_pelo_relay_sai_uma_vez_so(fundo: dict) -> None:
    assert fundo["relay"]["deadRuns"] == 2  # o lote de prontos e o morto
    assert fundo["relay"]["deadRepeated"] == 2  # a olhada seguinte não manda o morto de novo


def test_falha_pelo_relay_chega_com_falhou(fundo: dict) -> None:
    last = fundo["relay"]["failedRuns"][-1]
    assert "tradutor: traduzir o readme (falhou)" in last


def test_cada_envio_avisa_uma_vez(fundo: dict) -> None:
    assert fundo["notesCount"] == 3


# isolamento: a pasta do Pink é a temporária do teste
def test_o_teste_usa_pasta_temporaria_e_nao_a_real(fundo: dict) -> None:
    pasta = os.path.normcase(os.path.abspath(fundo["envDir"]))
    real = os.path.normcase(os.path.abspath(os.path.join(os.path.expanduser("~"), ".pink")))
    assert not pasta.startswith(real)
