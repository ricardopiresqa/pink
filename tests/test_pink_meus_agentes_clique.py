"""Clique em MEUS AGENTES (Pink, card 1dfwh7kh4bu): um agente meu rodando agora (live, sem marca ou "●") com o mesmo nome
(sem diferença de maiúsculas) abre /acompanhar <id> <index>; parado, concluído, outro nome ou sem live segue em
/meus-agentes abrir <slug>; sub:i continua como antes.

Fatos de tests/clique_meu_driver.mjs (node), que roda extensions/pink-ui.ts com um editor falso e PINK_CODING_AGENT_DIR
numa pasta temporária. Não roda agente de verdade.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "clique_meu_driver.mjs"
UI_SRC = (ROOT / "extensions" / "pink-ui.ts").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def clique() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_fonte_so_muda_o_clique_de_own_e_mantem_o_sub(clique: dict) -> None:
    # o hit own:i procura o rodando pelo nome em minúsculas; sub:i segue com o próprio live
    assert "const working = mine ? PINK.rightAgents?.find((item) => item.live && (!item.mark || item.mark === \"●\") && String(item.agent ?? \"\").toLowerCase() === mine) : undefined;" in UI_SRC
    assert "const live = working?.live ?? (sub ? PINK.rightAgents?.[Number(sub.slice(4))]?.live : undefined);" in UI_SRC


def test_positivo_agente_meu_rodando_abre_o_acompanhamento(clique: dict) -> None:
    assert clique["positivo"] == {"handled": True, "typed": ["/acompanhar ag1 2"]}


def test_marca_bolinha_tambem_conta_como_rodando(clique: dict) -> None:
    assert clique["marcaBolinha"]["typed"] == ["/acompanhar ag2 4"]


def test_maiusculas_e_minusculas_nao_importam_dos_dois_lados(clique: dict) -> None:
    assert clique["caixaMeuMaiusc"]["typed"] == ["/acompanhar ag1 2"]
    assert clique["caixaAgenteMaiusc"]["typed"] == ["/acompanhar ag1 2"]


def test_parado_segue_abrindo_a_conversa(clique: dict) -> None:
    assert clique["parado"]["typed"] == ["/meus-agentes abrir revisor"]


def test_concluido_com_check_ou_x_segue_abrindo_a_conversa(clique: dict) -> None:
    assert clique["concluidoOk"]["typed"] == ["/meus-agentes abrir revisor"]
    assert clique["concluidoErro"]["typed"] == ["/meus-agentes abrir revisor"]


def test_outro_nome_segue_abrindo_a_conversa_do_meu_agente(clique: dict) -> None:
    assert clique["outroNome"]["typed"] == ["/meus-agentes abrir tradutor"]


def test_sem_live_nao_abre_sessao_vazia(clique: dict) -> None:
    # 1.0.62: trabalhando em segundo plano (sem passos ao vivo) só avisa; abrir a conversa mostrava uma sessão nova vazia
    assert clique["semLive"]["typed"] == []


def test_clique_em_sub_continua_como_antes(clique: dict) -> None:
    assert clique["sub"]["typed"] == ["/acompanhar sub1 7"]
