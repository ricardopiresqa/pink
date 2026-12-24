"""Regressao das correcoes da lista de sessoes e do sinal de sair (1.0.124).

Cada teste falha se a regra correspondente for removida de mux/pink.mjs.
Usa o node para importar o mux, como os outros testes do mux.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

PINK = Path(__file__).resolve().parent.parent
MUX = (PINK / "mux" / "pink.mjs").as_uri()
NODE = shutil.which("node")


def roda(js: str) -> object:
    assert NODE, "node nao encontrado"
    script = f'const m = await import("{MUX}");\n' + js
    r = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, encoding="utf-8",
                       timeout=60, check=False)
    assert r.returncode == 0, r.stderr[-600:]
    return json.loads(r.stdout.strip().splitlines()[-1])


@pytest.fixture
def lista(tmp_path: Path):
    def escreve(texto: str) -> str:
        arq = tmp_path / "abertas.json"
        arq.write_text(texto, encoding="utf-8")
        return str(arq).replace("\\", "/")
    return escreve


def test_lista_vazia_nao_bloqueia(lista):
    arq = lista("")
    assert roda(f'console.log(JSON.stringify(m.readOpenList("{arq}", () => true, () => true)));') == {"sessions": [], "busy": False}


def test_pid_invalido_nao_bloqueia_mesmo_com_tudo_vivo(lista):
    # pid que nao e inteiro nao tem dono vivo: a lista e lida (mutacao: tirar Number.isInteger -> busy True)
    arq = lista(json.dumps({"pid": "abc", "sessions": [{"file": "C:/x/s.jsonl", "cwd": "C:/x"}]}))
    res = roda(f'console.log(JSON.stringify(m.readOpenList("{arq}", () => true, () => true)));')
    assert res["busy"] is False
    assert len(res["sessions"]) == 1


def test_pid_de_outro_processo_vivo_bloqueia(lista):
    arq = lista(json.dumps({"pid": 4242, "sessions": [{"dir": "C:/x", "title": "t"}]}))
    res = roda(f'console.log(JSON.stringify(m.readOpenList("{arq}", () => true, (p) => p === 4242)));')
    assert res == {"sessions": [], "busy": True}


SINAL = [
    ("pink-quit-all", True),
    ("\u009d9;pink-quit-all", False),   # U+009D solto nao vira o sinal de sair
    ("pink-quit-all ", False),
    ("ação ✱ 📦 ┌─┐ pink", False),          # acentos, emoji e caixas passam sem efeito
    ("", False),
]


@pytest.mark.parametrize("texto,esperado", SINAL)
def test_sinal_de_sair_so_casa_o_texto_exato(texto, esperado):
    js = f"console.log(JSON.stringify(m.quitSignal({json.dumps(texto)})));"
    assert roda(js) is esperado
