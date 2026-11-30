"""O mux repassa as opções do node à sessão (mux/pink.mjs: pty.spawn com [...process.execArgv, CLI, ...args]).

Gherkin:
  Funcionalidade: opções do node valem também na sessão do mux
    Cenário: mux aberto com --no-maglev faz o filho receber --no-maglev
      Dado o mux aberto com "node --no-maglev mux/pink.mjs" e um filho falso (PINK_MUX_CLI)
      Quando o mux abre a sessão
      Então o filho recebe execArgv contendo "--no-maglev"
    Cenário: mux aberto com --max-old-space-size=4096 faz o filho receber a mesma opção
      Quando o mux abre a sessão com "--max-old-space-size=4096"
      Então o filho recebe execArgv contendo "--max-old-space-size=4096"

Roda com ConPTY (pywinpty) no Windows, como os testes de ponta a ponta do mux. Diretório temporário isolado.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"
FAKE = ROOT / "tests" / "pink_mux_argv_child.mjs"


def _sessao_com_opcao(tmp_path: Path, opcao: str) -> list[dict]:
    winpty = pytest.importorskip("winpty")
    node = shutil.which("node")
    assert node, "node not found"
    sessions = tmp_path / "sessoes"
    sessions.mkdir(exist_ok=True)
    log = tmp_path / "filho.log"
    work = tmp_path / "work"
    work.mkdir(exist_ok=True)
    keep = {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.update({
        "HOME": str(tmp_path), "USERPROFILE": str(tmp_path), "TERM": "xterm-256color", "COLORTERM": "truecolor",
        "PINK_CODING_AGENT_SESSION_DIR": str(sessions), "PINK_MUX_CLI": str(FAKE), "PINK_FAKE_LOG": str(log),
    })
    argv = [node, *([opcao] if opcao else []), str(MUX)]
    proc = winpty.PtyProcess.spawn(argv, cwd=str(work), env=env, dimensions=(30, 120))
    try:
        deadline = time.time() + 20
        while time.time() < deadline and not (log.exists() and log.read_text(encoding="utf-8").strip()):
            time.sleep(0.25)
    finally:
        try:
            proc.terminate(force=True)
        except Exception:
            pass
    return [json.loads(linha) for linha in log.read_text(encoding="utf-8").splitlines()] if log.exists() else []


@pytest.mark.skipif(sys.platform != "win32", reason="o teste de sessão usa ConPTY (pywinpty)")
def test_mux_com_no_maglev_passa_a_opcao_ao_filho(tmp_path: Path) -> None:
    filhos = _sessao_com_opcao(tmp_path, "--no-maglev")
    assert filhos, "o filho falso não foi aberto"
    assert "--no-maglev" in filhos[0]["execArgv"], filhos


@pytest.mark.skipif(sys.platform != "win32", reason="o teste de sessão usa ConPTY (pywinpty)")
def test_mux_com_max_old_space_passa_a_opcao_ao_filho(tmp_path: Path) -> None:
    filhos = _sessao_com_opcao(tmp_path, "--max-old-space-size=4096")
    assert filhos, "o filho falso não foi aberto"
    assert "--max-old-space-size=4096" in filhos[0]["execArgv"], filhos
