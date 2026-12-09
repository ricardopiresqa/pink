"""/automacao com arquivo ilegível e duas janelas do Pink na mesma pasta (extensions/pink-automacao.ts, owner 2026-12-08).
Driver: tests/aut_leitura_driver.mjs (relógio e timers falsos; arquivo em pasta temporária).

Cenários (Gherkin):

Funcionalidade: leitura da lista

  Cenário: arquivo que não existe é lista vazia, sem bloqueio
  Cenário: arquivo que não se consegue ler (aqui, um diretório no lugar) bloqueia; não vira lista vazia
  Cenário: com a lista bloqueada, a instância avisa que nada é gravado e o arquivo continua no lugar

Funcionalidade: duas janelas na mesma pasta

  Cenário: a janela que dispara grava o próximo horário; a outra relê o arquivo antes de disparar e não repete a execução
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("aut_leitura_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("autler")
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


def test_arquivo_inexistente_e_lista_vazia_sem_bloqueio(obs):
    assert obs["r1_missing"] == {"items": 0, "blocked": None}


def test_arquivo_ilegivel_bloqueia_a_leitura(obs):
    assert obs["r2_blocked"]
    assert obs["r2_blocked"].endswith("e-um-diretorio.json")
    assert obs["r2_dir_still_dir"] is True


def test_lista_bloqueada_avisa_e_nao_grava(obs):
    assert "nada é gravado" in obs["r3_notes"]
    assert obs["r3_dir_still_dir"] is True


def test_segunda_janela_relê_e_nao_repete(obs):
    assert obs["r4_a_sent"] == 1
    assert obs["r4_disk_next_moved"] is True
    assert obs["r4_b_sent"] == 0
