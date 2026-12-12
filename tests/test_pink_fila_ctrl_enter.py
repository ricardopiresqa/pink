"""Fila com ctrl+enter (pink-ui handleInput + pink-agente __pinkAgentSendNow), sem PTY e sem claude real.

Usa o matchesKey real do pi-tui, o install real do pink-ui.ts (editor base falso), o default export real do
pink-agente.ts (pink, agentes e run falsos; o run fica pendente até o teste liberar). Ver fila_ctrl_enter_driver.mjs.

Cenários (pedido do coordenador, 2026-12-12):
  a) agente ocupado + texto + \\x1b[13;5u => vai à fila, caixa limpa, requestRender chamado
  b) agente livre => cai no Enter e envia
  c) \\n legado => mesmo resultado do Enter, nos dois estados
  d) caixa vazia ocupada => nada na fila
  e) \\x1b[27;5;13~ => igual ao (a)
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "fila_ctrl_enter_driver.mjs"
FLUSH_TEXTO = "segunda\n\nnbusy\n\neq"


@pytest.fixture(scope="module")
def obs(tmp_path_factory) -> dict:
    scratch = tmp_path_factory.mktemp("fila-ctrl-enter")
    env = dict(os.environ)
    env.pop("PINK_SUBAGENT", None)
    env.pop("PINK_MUX_CHILD", None)
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    run = subprocess.run(
        ["node", str(DRIVER), str(ROOT), str(scratch)],
        capture_output=True,
        text=True,
        timeout=120,
        env=env,
    )
    assert run.returncode == 0, run.stderr[-800:]
    return json.loads(run.stdout.strip().splitlines()[-1])


def test_a_ocupado_ctrl_enter_vai_a_fila_limpa_caixa_e_renderiza(obs: dict) -> None:
    a = obs["ocupadoCtrlEnter"]
    assert obs["ocupadoPrimeira"]["rodou"] is True  # o agente ficou ocupado de verdade antes do teste
    assert a["naoRodouAgora"] is True  # não interrompe: nada rodou na hora
    assert a["caixaLimpa"] is True
    assert a["renderChamado"] is True


def test_b_livre_ctrl_enter_envia_pelo_enter(obs: dict) -> None:
    b = obs["livreCtrlEnter"]
    assert b["enviou"] is True
    assert b["caixaLimpa"] is True


def test_c_lf_legado_igual_ao_enter_nos_dois_estados(obs: dict) -> None:
    assert obs["livreLegadoLF"] == {"enviou": True, "caixaLimpa": True}
    assert obs["livreCR"] == {"enviou": True, "caixaLimpa": True}
    lf = obs["ocupadoLegadoLF"]
    assert lf["naoRodouAgora"] is True
    assert lf["caixaLimpa"] is True
    assert lf["renderChamado"] is True


def test_d_caixa_vazia_ocupada_nao_entra_na_fila(obs: dict) -> None:
    d = obs["vaziaOcupada"]
    assert d["sendNowFalso"] is True  # __pinkAgentSendNow("") devolve false
    assert d["caixaLimpa"] is True
    assert obs["sem_vazio"] is True  # nenhuma mensagem vazia saiu da fila


def test_e_modify_other_igual_ao_a(obs: dict) -> None:
    e = obs["ocupadoModifyOther"]
    assert e["naoRodouAgora"] is True
    assert e["caixaLimpa"] is True
    assert e["renderChamado"] is True


def test_fila_sai_numa_mensagem_so_na_ordem_certa(obs: dict) -> None:
    f = obs["flush"]
    assert f["mensagens"] == 1  # a fila sai junta, numa mensagem só
    assert f["exato"] is True
    assert f["texto"] == FLUSH_TEXTO  # segunda (ctrl+enter), nbusy (\n), eq (modifyOther)
