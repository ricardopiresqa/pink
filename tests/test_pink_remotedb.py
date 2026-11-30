"""remoteDb: leitura do opencode.db fora do processo do Pink (card 1dfwh7kh4bu, 1.0.42, queda nativa 0xC0000005).

Gherkin dos cenários (cada teste abaixo é um deles):

  Funcionalidade: consulta ao banco do opencode num filho separado
    Cenário: all devolve todas as linhas
      Dado um banco sqlite temporário com a tabela t (a=1, b=2)
      Quando faço prepare("select id, n from t order by n").all()
      Então recebo [{id:a,n:1},{id:b,n:2}]
    Cenário: get sem linha devolve undefined
      Quando faço get de um id que não existe
      Então o resultado é undefined
    Cenário: get com linha devolve a linha
      Quando faço get de "b"
      Então recebo {n:2}
    Cenário: erro de SQL rejeita a promessa
      Quando faço all de uma tabela que não existe
      Então a promessa rejeita com "no such table"
    Cenário: leitor morto no meio
      Dado uma consulta longa pendente
      Quando o filho do leitor é morto
      Então a consulta pendente rejeita com "leitor do banco saiu"
      E a próxima consulta abre outro leitor e responde
    Cenário: consulta que não termina estoura o timeout
      Quando faço uma consulta que não termina
      Então a promessa rejeita com "não respondeu" em cerca de 8 s
    Cenário: depois do timeout a próxima consulta responde (ainda não: o leitor preso não é trocado)
    Cenário: sem timer ativo a consulta conclui (ainda não: o filho é unref)
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "remotedb_driver.mjs"
EXT = (ROOT / "extensions" / "pink-external-agents.ts").as_posix()


@pytest.fixture(scope="module")
def rdb() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = dict(os.environ)
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_all_devolve_todas_as_linhas(rdb: dict) -> None:
    assert json.loads(rdb["all"]) == [{"id": "a", "n": 1}, {"id": "b", "n": 2}]


def test_get_sem_linha_devolve_undefined(rdb: dict) -> None:
    assert rdb["getSemLinha"] is True


def test_get_com_linha_devolve_a_linha(rdb: dict) -> None:
    assert json.loads(rdb["getComLinha"]) == {"n": 2}


def test_erro_de_sql_rejeita(rdb: dict) -> None:
    assert "no such table" in rdb["erroSql"]


def test_leitor_morto_rejeita_as_pendentes(rdb: dict) -> None:
    assert rdb["pidsAntes"] == 1, "a consulta longa devia estar com um leitor vivo"
    assert rdb["morto"] == "leitor do banco saiu"


def test_proxima_consulta_reabre_o_leitor(rdb: dict) -> None:
    assert json.loads(rdb["depoisDeMorto"]) == {"n": 2}
    assert rdb["pidsDepois"] == 1


def test_timeout_rejeita_em_8_segundos(rdb: dict) -> None:
    assert rdb["timeout"] == "leitor do banco não respondeu"
    assert 7000 <= rdb["timeoutMs"] <= 9500


def test_depois_do_timeout_a_proxima_consulta_responde(rdb: dict) -> None:
    assert rdb["depoisTimeout"] == "resolveu"


def test_sem_timer_ativo_a_consulta_conclui(tmp_path: Path) -> None:
    node = shutil.which("node")
    assert node, "node not found"
    db = tmp_path / "t.db"
    code = (
        "const { DatabaseSync } = await import('node:sqlite');"
        f"const d = new DatabaseSync({json.dumps(str(db))}); d.exec('create table t (n int); insert into t values (7);'); d.close();"
        f"const { '{' } remoteDb {'}'} = await import({json.dumps('file:///' + EXT)});"
        f"const row = await remoteDb({json.dumps(str(db))}).prepare('select n from t').get();"
        "console.log('RESOLVED ' + JSON.stringify(row));"
    )
    env = dict(os.environ)
    env["PINK_CODING_AGENT_DIR"] = str(tmp_path / "agent")
    done = subprocess.run([node, "--input-type=module", "-e", code], capture_output=True, text=True, encoding="utf-8", timeout=60,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert "RESOLVED" in done.stdout, done.stderr[-400:] or "a consulta não concluiu e o processo saiu em silêncio"
