"""Lateral do mux (owner 2026-12-04): o giro segue enquanto há subagente ou comando em 2º plano, o aviso vem quando o
último termina, e o card que terminou ou perguntou pisca (âmbar ou rosa) até a pessoa abrir a sessão."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

MUX = Path(__file__).resolve().parents[1] / "mux" / "pink.mjs"

DRIVER = r"""
const m = await import(process.argv[1]);
const s = (extra = {}) => ({ title: "pink - x", cwd: "", working: false, attention: false, exited: false, ...extra });
const out = {};
const a = s();
m.onSignal(a, "work", false);
m.onBackground(a, { kind: "subagents", count: 2 }, false);
m.onSignal(a, "idle", false);
out.afterIdle = { working: m.isWorking(a), attention: a.attention };
m.onBackground(a, { kind: "subagents", count: 0 }, false);
out.afterBackground = { working: m.isWorking(a), attention: a.attention };
const seen = s();
m.onSignal(seen, "work", true); m.onBackground(seen, { kind: "jobs", count: 1 }, true); m.onSignal(seen, "idle", true); m.onBackground(seen, { kind: "jobs", count: 0 }, true);
out.activeNoAttention = seen.attention;
const plain = s();
m.onSignal(plain, "work", false); m.onSignal(plain, "idle", false);
out.plainDone = plain.attention;
const draw = (blink) => m.sidebar({ sessions: [s(), s({ attention: true }), s({ program: { state: "blocked", kind: "question" } }), s({ attention: true })], active: 3, width: 30, rows: 40, blink }).lines.join("\n");
const on = draw(true), off = draw(false);
out.done = on.includes("48;2;92;66;24") && !off.includes("48;2;92;66;24");
out.ask = on.includes("48;2;104;30;76") && !off.includes("48;2;104;30;76");
out.activeNotFlashing = on.split("\n").filter((line) => line.includes("48;2;92;66;24")).length;
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def facts():
    node = shutil.which("node")
    if not node:
        pytest.skip("sem node")
    done = subprocess.run([node, "--input-type=module", "-e", DRIVER, MUX.as_uri()], capture_output=True, text=True,
                          encoding="utf-8", timeout=60, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-800:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_spinner_keeps_going_while_background_work_runs(facts):
    assert facts["afterIdle"] == {"working": True, "attention": False}


def test_done_warning_comes_when_the_last_background_job_ends(facts):
    assert facts["afterBackground"] == {"working": False, "attention": True}
    assert facts["plainDone"] is True
    assert facts["activeNoAttention"] is False


def test_card_flashes_amber_when_done_and_pink_when_asking_but_not_the_open_one(facts):
    assert facts["done"] and facts["ask"]
    # a sessão ativa (índice 3) também tem attention, mas a que está na tela não pisca: só o card 1 (as 2 linhas dele
    # mais as 2 de respiro com fundo, 1.0.86: com altura de sobra o card tem 4 linhas com fundo)
    assert facts["activeNotFlashing"] == 4
