"""Isolamento da suíte: a pasta do Pink (PINK_CODING_AGENT_DIR) é temporária em todos os testes.

O /agente grava o último agente usado (agente-ultimo.json); sem isto, um teste com agente falso deixava o Pink real
abrindo nesse agente. Os subprocessos herdam o ambiente; quem precisa de outra pasta passa a sua explicitamente.
"""

from __future__ import annotations

import os

import pytest


@pytest.fixture(scope="session", autouse=True)
def _pink_agent_dir_isolated(tmp_path_factory: pytest.TempPathFactory):
    old = os.environ.get("PINK_CODING_AGENT_DIR")
    os.environ["PINK_CODING_AGENT_DIR"] = str(tmp_path_factory.mktemp("pink-agent-dir"))
    yield
    if old is None:
        os.environ.pop("PINK_CODING_AGENT_DIR", None)
    else:
        os.environ["PINK_CODING_AGENT_DIR"] = old
