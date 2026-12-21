"""Card 1dfwh7kn5kw (tarefa pink-bash-timeout-padrao): o bash do modelo, no PACOTE CONSTRUIDO, tem limite padrao de 120 s.

Cenarios (Gherkin):
  Cenario: timeout informado pelo modelo vale, inclusive acima de 120
    Dado um comando que termina em 3 s
    Quando o modelo pede timeout 130
    Entao o timer pedido e de 130 s, o timer padrao de 120 s nao e armado, e a saida chega
  Cenario: timeout informado menor corta no valor pedido
    Dado um comando que dura 30 s
    Quando o modelo pede timeout 2
    Entao a ferramenta devolve "Command timed out after 2 seconds"
  Cenario: sem timeout, para no padrao com a saida parcial
    Dado um comando que imprime "parcial" e dura 300 s
    Quando o modelo nao informa timeout
    Entao o timer pedido e de 120 s e o modelo recebe "Command timed out after 120 seconds" com "parcial"
  Cenario: sem timeout, a espera real de 120 s acontece
    Quando o modelo nao informa timeout e o comando dura 300 s
    Entao a ferramenta devolve o erro depois de cerca de 120 s medidos
  Cenario: o processo do comando morre depois do limite
    Dado um comando que escreveria um arquivo 4 s depois e dura 300 s
    Quando o limite de 2 s dispara
    Entao o arquivo nao aparece depois da morte do processo
  Cenario: a descricao e o schema dizem o padrao e como pedir mais
    Entao a descricao e o parametro timeout citam "default 120" e "pass a larger"
  Cenario: versao, CHANGELOG e build conferem
    Entao rebrand.json, package.json construido e o topo do CHANGELOG dizem a mesma versao, e a entrada 1.0.118 cita 120 segundos

Os testes executam a ferramenta do pacote construido da arvore (fixture package_dir de test_f50; tests/bash_timeout_driver.mjs
chama createBashTool do chunk do pacote). PINK_PACOTE troca o pacote só para outra build. O cenario de 120 s "sem timeout"
sem atalho roda uma vez de verdade; os outros usam o atalho descrito no driver.
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]
from test_f50 import built, package_dir  # noqa: E402,F401 - fixtures: pacote construido da arvore

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("bash_timeout_driver.mjs")
# o chunk onde o replacement bash-timeout-default do rebrand.json aterrissa (o mesmo que o bundle do cli carrega)
CHUNK_REL = next(item["file"] for item in json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))["replacements"] if item["id"] == "bash-timeout-default")


def pacote(package_dir: Path) -> Path:
    # troca opcional (PINK_PACOTE) so para outra build; o padrao e o pacote construido da arvore
    return Path(os.environ["PINK_PACOTE"]) if os.environ.get("PINK_PACOTE") else package_dir


def run_bash(package_dir: Path, cwd: Path, spec: dict) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    chunk = pacote(package_dir) / CHUNK_REL
    cwd.mkdir(parents=True, exist_ok=True)
    payload = base64.b64encode(json.dumps(spec).encode("utf-8")).decode("ascii")
    done = subprocess.run([node, str(DRIVER), str(chunk), str(cwd), "b64:" + payload], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=400, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-800:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_timeout_informado_vale_e_nao_e_cortado_em_120(package_dir: Path, tmp_path: Path) -> None:
    # atalho: o timer de 120 s e encurtado para 1 s. Se o modelo pediu 130 e o codigo ainda armasse 120, "sleep 3" morreria.
    r = run_bash(package_dir, tmp_path / "w1", {"command": "sleep 3; echo fim", "timeout": 130, "fastMs": 120000, "fastTo": 1000})
    assert r["erro"] is None, r
    assert "fim" in r["texto"], r
    assert 130000 in r["pedidos"] and 120000 not in r["pedidos"], r["pedidos"]


def test_timeout_informado_menor_corta_no_valor_pedido(package_dir: Path, tmp_path: Path) -> None:
    r = run_bash(package_dir, tmp_path / "w2", {"command": "sleep 30", "timeout": 2})
    assert r["erro"] == "Command timed out after 2 seconds", r
    assert r["decorridoMs"] < 15000, r["decorridoMs"]


def test_sem_timeout_para_no_padrao_com_saida_parcial(package_dir: Path, tmp_path: Path) -> None:
    r = run_bash(package_dir, tmp_path / "w3", {"command": "echo parcial; sleep 300", "fastMs": 120000, "fastTo": 2000})
    assert r["erro"] is not None and "Command timed out after 120 seconds" in r["erro"], r
    assert "parcial" in r["erro"], r["erro"]
    assert 120000 in r["pedidos"], r["pedidos"]
    assert r["decorridoMs"] < 30000, r["decorridoMs"]


def test_sem_timeout_espera_120_s_de_verdade(package_dir: Path, tmp_path: Path) -> None:
    # sem atalho: o tempo medido e a prova do limite padrao (cerca de 2 minutos)
    r = run_bash(package_dir, tmp_path / "w4", {"command": "echo parcial; sleep 300"})
    assert r["erro"] is not None and "Command timed out after 120 seconds" in r["erro"], r
    assert 115000 <= r["decorridoMs"] <= 150000, r["decorridoMs"]


def test_processo_do_comando_morre_depois_do_limite(package_dir: Path, tmp_path: Path) -> None:
    work = tmp_path / "w5"
    r = run_bash(package_dir, work, {"command": "sleep 4; echo sobreviveu > flag.txt; sleep 300", "timeout": 2})
    assert r["erro"] == "Command timed out after 2 seconds", r
    time.sleep(7)  # o comando teria escrito o arquivo em 4 s se estivesse vivo
    assert not (work / "flag.txt").exists(), "o processo do comando sobreviveu ao limite"


def test_descricao_e_schema_dizem_o_padrao_e_como_pedir_mais(package_dir: Path, tmp_path: Path) -> None:
    r = run_bash(package_dir, tmp_path / "w6", {"command": "echo ok"})
    assert "default 120" in r["descricao"] and "pass a larger timeout" in r["descricao"], r["descricao"]
    schema = json.loads(r["schema"])
    assert "default 120" in schema["properties"]["timeout"]["description"], schema
    assert "pass a larger value" in schema["properties"]["timeout"]["description"], schema


def test_versao_changelog_e_build_conferem(package_dir: Path) -> None:
    version = json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))["package_json"]["set"]["version"]
    assert json.loads((pacote(package_dir) / "package.json").read_text(encoding="utf-8"))["version"] == version
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    top = re.search(r"^## \[([^\]]+)\]", changelog, re.MULTILINE)
    assert top and top.group(1) == version, (top.group(1) if top else None, version)
    # o limite de 120 s nasceu em 1.0.118: a conferencia fica nessa entrada, nao na versao atual
    secao_118 = changelog.split("## [1.0.118]", 1)[1].split("\n## [", 1)[0]
    assert "120 segundos" in secao_118, secao_118


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
