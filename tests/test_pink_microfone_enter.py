"""Ditado do Pink com a gravação ligada e o Enter (owner 2026-12-11, extensions/pink-microfone.ts e o editor em pink-ui.ts).

Defeito: o Enter enviava a mensagem, mas a gravação seguia e a transcrição que chegava depois punha o mesmo texto de volta
na caixa. Esperado: o Enter envia, para a gravação e deixa a caixa limpa; o que chegar depois não volta. Vale para o Enter, o
ctrl+enter (que enfileira) e com o agente ocupado. Driver: tests/microfone_enter_driver.mjs (motor, VAD e microfone falsos).

Funcionalidade: ditado e Enter

  Cenário: falando + Enter envia uma vez, para a gravação e deixa a caixa vazia
  Cenário: a transcrição que chega depois do Enter não reinsere o texto enviado
  Cenário: com o agente ocupado, o Enter enfileira, a gravação para e a caixa fica vazia
  Cenário: depois do Enter, gravar de novo volta a funcionar
  Cenário: o botão ➤ enviar continua enviando uma vez só
  Cenário: a ligação no editor (pink-ui.ts) para o ditado antes de enviar, no Enter e no ctrl+enter
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("microfone_enter_driver.mjs")


@pytest.fixture(scope="module")
def facts(tmp_path_factory: pytest.TempPathFactory) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    home = tmp_path_factory.mktemp("ditado")
    done = subprocess.run([node, str(DRIVER), (ROOT / "extensions" / "pink-microfone.ts").as_uri(), str(home)],
                          capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_enter_sends_once_stops_the_recording_and_clears_the_box(facts: dict) -> None:
    assert facts["started"] == "rec"
    assert facts["boxBeforeEnter"].strip() != ""  # falou: o texto está na caixa
    assert facts["sent1"] == [facts["sentBeforeEnter"]]  # enviado uma vez, com o texto que estava na caixa
    assert facts["stateAfterEnter"] == "off"
    assert facts["micStopped"] is True
    assert facts["boxAfterEnter"] == ""


def test_late_transcript_does_not_bring_the_sent_text_back(facts: dict) -> None:
    assert facts["boxAfterLate"] == ""
    assert facts["writesAfterLate"] == 0  # nada escreve na caixa depois do Enter
    assert facts["stateAfterLate"] == "off"
    assert len(facts["sent1"]) == 1


def test_busy_agent_enter_queues_the_text_and_stops_the_recording(facts: dict) -> None:
    assert len(facts["queued"]) == 1 and facts["queued"][0].strip() != ""
    assert facts["stateAfterBusy"] == "off"
    assert facts["micStoppedBusy"] is True
    assert facts["boxAfterBusy"] == ""


def test_recording_works_again_after_an_enter(facts: dict) -> None:
    assert facts["restarted"] == "rec"
    assert facts["mics"] == 2  # um microfone por gravação


def test_send_button_still_sends_once(facts: dict) -> None:
    assert len(facts["sentByButton"]) == 1 and facts["sentByButton"][0].strip() != ""
    assert facts["boxAfterButton"] == ""


def test_pink_ui_stops_the_dictation_before_the_enter_is_sent() -> None:
    text = (ROOT / "extensions" / "pink-ui.ts").read_text(encoding="utf-8")
    line = next(l for l in text.splitlines() if "__pinkMicrofone?.abandon?.()" in l)
    assert 'matchesKey?.(data, "enter")' in line and 'matchesKey?.(data, "ctrl+enter")' in line
    assert 'String(this.getText?.() ?? "").trim()' in line  # sem texto não há o que enviar: a gravação segue
    handle = text.index("handleInput(data) {")  # o método do editor do Pink (PinkEditor)
    assert handle < text.index("__pinkMicrofone?.abandon?.()") < text.index("super.handleInput(data);", handle)
