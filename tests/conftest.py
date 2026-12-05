"""Isolamento da suíte: a pasta do Pink (PINK_CODING_AGENT_DIR) é temporária em todos os testes.

O /agente grava o último agente usado (agente-ultimo.json); sem isto, um teste com agente falso deixava o Pink real
abrindo nesse agente. Os subprocessos herdam o ambiente; quem precisa de outra pasta passa a sua explicitamente.
PINK_LOCAL_AI=0: o LM Studio ou o Ollama da máquina não entram nos testes (viravam o modelo padrão da tela); quem testa a
detecção liga de novo.
"""

from __future__ import annotations

import os

import pytest


@pytest.fixture(scope="session", autouse=True)
def _pink_agent_dir_isolated(tmp_path_factory: pytest.TempPathFactory):
    old = os.environ.get("PINK_CODING_AGENT_DIR")
    old_local = os.environ.get("PINK_LOCAL_AI")
    os.environ["PINK_CODING_AGENT_DIR"] = str(tmp_path_factory.mktemp("pink-agent-dir"))
    os.environ["PINK_LOCAL_AI"] = "0"
    yield
    if old_local is None:
        os.environ.pop("PINK_LOCAL_AI", None)
    else:
        os.environ["PINK_LOCAL_AI"] = old_local
    if old is None:
        os.environ.pop("PINK_CODING_AGENT_DIR", None)
    else:
        os.environ["PINK_CODING_AGENT_DIR"] = old
