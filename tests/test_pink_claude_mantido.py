# ruff: noqa: E501
"""claude mantido aberto no /agente (1.0.77; extensions/pink-external-agents.ts: claudeLaunch, openClaude, runClaudeKept).

Causa (owner): cada mensagem abria um claude -p novo, que saía no fim da resposta e matava os workers em segundo plano.

Gherkin:
  Funcionalidade: o claude da conversa fica aberto entre as mensagens
    Cenário: duas mensagens no mesmo resume.keep usam um processo só
      Dado um processo falso e o resume com keep
      Quando chegam as mensagens "um" e "dois"
      Então o processo é aberto uma vez, cada mensagem vira uma linha {type: user} na entrada, e a entrada não é fechada
    Cenário: mudar o modelo fecha o processo antigo e abre outro com --resume <id>
      Quando o modelo muda de sonnet para haiku
      Então o processo antigo é fechado e o novo recebe --resume S1 e --model haiku
    Cenário: evento sem turno aberto vai para late.fresh() e o result chama deliver uma vez
      Quando o claude responde sozinho (um worker terminou) sem turno aberto
      Então deliver é chamado uma vez com a resposta
    Cenário: Esc manda control_request interrupt e o processo segue se o result chega
      Dado um turno em andamento
      Quando a pessoa aborta
      Então sai control_request interrupt, o processo não morre, e o erro é "Subagent was aborted"
    Cenário: sem result em 8 s, closeKept força o fechamento
      Dado um turno abortado sem result
      Quando o prazo de 8 s dispara
      Então o processo morre e resume.live fica limpo
    Cenário: processo que sai no meio do turno
      Quando o processo sai com código 1 antes do result
      Então o turno termina com stopReason error e resume.live fica limpo
    Cenário: bundle construído tem os patches da fila e da cópia limpa uma vez
      Dado out/work/package/dist/bundle/chunks/chunk-MM3LKT73.js
      Então __pinkQueue e __pinkCopyText aparecem 1 vez cada
    Cenário: ponta a ponta real com o claude haiku, duas mensagens no mesmo processo
      Quando o Pink manda "Responda só: ok" e depois "Responda só: segunda"
      Então os dois turnos respondem "ok" e "segunda", com stop e no mesmo processo

Driver: tests/claude_mantido_driver.mjs (spawn falso; o modo real chama o claude instalado).
Sem PINK_SUBAGENT nem PINK_MUX_CHILD no ambiente.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "claude_mantido_driver.mjs"
PACOTE = ROOT / "out" / "work" / "package"
BUNDLE = PACOTE / "dist" / "bundle" / "chunks" / "chunk-MM3LKT73.js"


def _roda(modo: str | None) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "NO_COLOR", "PINK_CODING_AGENT_DIR")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    args = [node, str(DRIVER), str(ROOT)] + ([modo] if modo else [])
    done = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", timeout=600, check=False,
                          stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def mantido() -> dict:
    return _roda(None)


def test_duas_mensagens_um_processo_so(mantido: dict) -> None:
    c = mantido["c1"]
    assert c["spawns"] == 1
    assert c["linhas"] == [{"type": "user", "texto": "um"}, {"type": "user", "texto": "dois"}]
    assert c["fechou"] is False and c["viva"] is True and c["liveMantido"] is True
    assert c["stop1"] == "stop" and c["stop2"] == "stop"
    assert c["idSessao"] == "S1"


def test_mudar_modelo_fecha_e_retoma_pelo_id(mantido: dict) -> None:
    c = mantido["c2"]
    assert c["spawns"] == 2
    assert c["antigoFechado"] is True
    assert c["temResume"] is True and c["modeloNovo"] == "haiku"
    assert "--input-format stream-json" in c["novoArgs"]


def test_evento_sem_turno_vai_para_late_uma_vez(mantido: dict) -> None:
    c = mantido["c3"]
    assert c["entregas"] == 1
    assert c["textoEntregue"].startswith("A tarefa em segundo plano terminou")


def test_esc_interrompe_sem_matar_quando_chega_result(mantido: dict) -> None:
    c = mantido["c4a"]
    assert c["interrupt"] is True
    assert c["vivoAposResult"] is True
    assert c["erro"] == "Subagent was aborted"
    assert c["timerAgendado"] == 1


def test_sem_result_em_8s_fecha_a_forca(mantido: dict) -> None:
    c = mantido["c4b"]
    assert c["antesDoPrazoMorto"] is False
    assert c["depoisMorto"] is True
    assert c["liveLimpo"] is True


def test_processo_que_sai_no_meio_do_turno(mantido: dict) -> None:
    c = mantido["c5"]
    assert c["stopReason"] == "error"
    assert c["liveLimpo"] is True


def test_bundle_tem_fila_e_copia_limpa_uma_vez() -> None:
    if not BUNDLE.exists():
        pytest.skip("pacote construído não encontrado (out/work/package)")
    texto = BUNDLE.read_text(encoding="utf-8")
    # cada patch aparece uma vez (3 da fila: direção, follow-up e dica de desenfileirar; a cópia limpa)
    assert texto.count("globalThis.__pinkQueue?`> ${message}`:`Steering: ${message}`") == 1
    assert texto.count("globalThis.__pinkQueue?`> ${message}${globalThis.__pinkQueue.followUp}`") == 1
    assert texto.count("globalThis.__pinkQueue?globalThis.__pinkQueue.hint(dequeueHint)") == 1
    assert texto.count("copyToClipboard(globalThis.__pinkCopyText?globalThis.__pinkCopyText(text):text)") == 1


@pytest.mark.skipif(shutil.which("claude") is None, reason="claude não está no PATH")
def test_ponta_a_ponta_com_claude_haiku() -> None:
    real = _roda("real")["real"]
    assert real["t1Stop"] == "stop" and real["t2Stop"] == "stop"
    assert real["t1Texto"] == "ok"
    # o modelo responde à segunda mensagem no mesmo contexto ("ok, segunda-feira..."): basta a palavra estar na resposta
    assert "segunda" in real["t2Texto"].lower()
    assert real["mesmoProcesso"] is True
