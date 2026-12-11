# ruff: noqa: E501
"""Agentes de MEUS AGENTES com modelo claude/<modelo> ou codex/<modelo> rodam pelo programa instalado (extensions/pink-external-agents.ts: viaAgent, asOpencode).

Gherkin:
  Funcionalidade: agente com modelo claude/ ou codex/ usa o programa instalado, com o login e a cota dele
    Cenário: claude/sonnet com claude no PATH vira o programa claude com o modelo sonnet
      Dado o PATH com claude e codex
      Quando o Pink lê o agente com modelo "claude/sonnet"
      Então external é "claude", o modelo é "sonnet" e os args são os do SPECS
    Cenário: codex/gpt-6.1-terra vira o programa codex com o modelo gpt-6.1-terra
      Quando o Pink lê o agente com modelo "codex/gpt-6.1-terra"
      Então external é "codex" e o modelo é "gpt-6.1-terra"
    Cenário: sem o programa no PATH o agente segue o caminho normal
      Dado o PATH sem claude nem codex
      Quando o Pink lê o agente com modelo "claude/sonnet" ou "codex/gpt-6.1-terra"
      Então devolve undefined
    Cenário: reserva fica só no mesmo programa
      Dado o agente codex com reserva "codex/gpt-6-luna, opencode/x, cline/y"
      Então a reserva é ["gpt-6-luna"]
      Dado o agente claude com reserva "codex/gpt-6-luna, claude/haiku"
      Então a reserva é ["haiku"]
      Dado o agente opencode/x com reserva "codex/gpt-6-luna, opencode/y, cline/z"
      Então a reserva é o comportamento antigo: ["codex/gpt-6-luna", "opencode/y", "cline/z"]
    Cenário: modelos do próprio Pink continuam fora
      Quando o modelo é "anthropic/...", "openai-codex/..." ou "cline/y"
      Então devolve undefined e viaAgent("openai-codex/gpt-5") é undefined
    Cenário: ponta a ponta com o pink -p, uma vez com Aerith (claude/haiku) e uma com Red XIII (codex/gpt-6-luna)
      Então NÃO é automatizado aqui: foi rodado à mão e o resultado está no relatório (o pink -p depende do modelo principal e do login do Pink, que falharam na última rodada)

Driver: tests/meus_agentes_cli_driver.mjs (importa os .ts direto, PATH falso com claude, codex e opencode).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "meus_agentes_cli_driver.mjs"


@pytest.fixture(scope="module")
def cli_agente() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_claude_sonnet_vai_pelo_claude(cli_agente: dict) -> None:
    a = cli_agente["claudeSonnet"]
    assert a["external"] == "claude"
    assert a["model"] == "sonnet"
    assert a["args"] == ["-p", "--output-format", "stream-json", "--verbose"]


def test_codex_terra_vai_pelo_codex(cli_agente: dict) -> None:
    a = cli_agente["codexTerra"]
    assert a["external"] == "codex"
    assert a["model"] == "gpt-6.1-terra"
    assert a["args"] == ["app-server", "--listen", "stdio://"]


def test_sem_programa_no_path_devolve_undefined(cli_agente: dict) -> None:
    assert cli_agente["semClaude"] is None
    assert cli_agente["semCodex"] is None


def test_reserva_codex_so_do_mesmo_programa(cli_agente: dict) -> None:
    assert cli_agente["reservaCodex"] == ["gpt-6-luna"]


def test_reserva_claude_nao_mistura_codex(cli_agente: dict) -> None:
    assert cli_agente["reservaClaudeNaoMisturaCodex"] == ["haiku"]


def test_reserva_opencode_mantem_o_comportamento_antigo(cli_agente: dict) -> None:
    assert cli_agente["reservaOpencode"] == ["codex/gpt-6-luna", "opencode/y", "cline/z"]


def test_modelos_do_pink_ficam_fora(cli_agente: dict) -> None:
    assert cli_agente["anthropic"] is None
    assert cli_agente["openaiCodex"] is None
    assert cli_agente["cline"] is None


def test_via_agent_separa_prefixos(cli_agente: dict) -> None:
    assert cli_agente["viaClaude"] == {"bin": "claude", "model": "haiku"}
    assert cli_agente["viaCodex"] == {"bin": "codex", "model": "gpt-6-luna"}
    assert cli_agente["viaOpenai"] is None
