"""Toast do Pink não quebra com cor fora do tema (card 1dfwh7kh4bu, defeito em produção: "Unknown theme color: info",
saída com código 70 ao compactar depois de uma queda).

Gherkin:
  Funcionalidade: aviso curto (toast) renderiza com qualquer tom
    Cenário: tom "info" (não existe no tema) renderiza sem lançar
      Dado um tema que lança erro em cor desconhecida
      Quando toast(ui, "Compactando", "info") e o widget renderiza
      Então o render não lança e o texto aparece
    Cenário: tom inventado renderiza sem lançar
      Quando toast(ui, "Compactando", "inventado") e o widget renderiza
      Então o render não lança e o texto aparece
    Cenário: tons que existem continuam renderizando
      Quando toast com "warning" e "error"
      Então o render não lança
  Funcionalidade: todo theme.fg do Pink usa cor do tema
    Cenário: varredura de extensions/*.ts
      Dado a lista de cores do dark.json (chave "colors")
      Quando procuro theme.fg("<nome>" literal em extensions/*.ts
      Então todo nome está na lista (senão o teste aponta arquivo:linha)
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "toast_driver.mjs"
DARK = ROOT / "out" / "work" / "package" / "dist" / "modes" / "interactive" / "theme" / "dark.json"


@pytest.fixture(scope="module")
def toast() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=dict(os.environ), cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_tom_info_renderiza_sem_lancar(toast: dict) -> None:
    assert toast["info"]["ok"] is True, toast["info"].get("erro")
    assert toast["info"]["texto"] is True


def test_tom_inventado_renderiza_sem_lancar(toast: dict) -> None:
    assert toast["inventado"]["ok"] is True, toast["inventado"].get("erro")
    assert toast["inventado"]["texto"] is True


def test_tons_que_existem_continuam_renderizando(toast: dict) -> None:
    assert toast["warning"]["ok"] is True and toast["error"]["ok"] is True


def test_todo_theme_fg_de_extensions_usa_cor_do_tema() -> None:
    assert DARK.exists(), f"tema não encontrado: {DARK}"
    colors = set(json.loads(DARK.read_text(encoding="utf-8"))["colors"])
    pattern = re.compile(r'theme\.fg\(\s*"([^"]+)"')
    achados = []
    for arq in sorted((ROOT / "extensions").glob("*.ts")):
        for n, linha in enumerate(arq.read_text(encoding="utf-8").splitlines(), 1):
            for cor in pattern.findall(linha):
                if cor not in colors:
                    achados.append(f"{arq.relative_to(ROOT).as_posix()}:{n} theme.fg(\"{cor}\")")
    assert not achados, "cores fora do tema dark.json:\n" + "\n".join(achados)
