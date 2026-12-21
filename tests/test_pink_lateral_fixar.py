"""Fixar e reposicionar sessões na lateral (card 1dfwh7kkwn4)."""
import json
import subprocess
from pathlib import Path

MUX = Path(__file__).resolve().parent.parent / "mux" / "pink.mjs"

JS = """
const m = await import(process.argv[1]);
const s = [0, 1, 2, 3].map((i) => ({ title: `pink - n${i}`, started: 4 - i }));
const order = () => [...new Set(m.sidebar({ sessions: s, active: 0, width: 30, rows: 40 }).hits.filter((h) => h.action.startsWith("select:")).map((h) => Number(h.action.slice(7))))];
const out = { plain: order() };
m.togglePin(s, 2); out.pinned = order();
m.dropPin(s, s[3], s[2]); out.dropped = order();
m.dropPin(s, s[3], s[1]); out.toEnd = order();
s[1].surfaced = 99; out.answered = order();
m.togglePin(s, 2); m.togglePin(s, 3); out.unpinned = order();
console.log(JSON.stringify(out));
"""


def test_botoes_do_card_grande():
    js = """
const m = await import(process.argv[1]);
const hits = m.sidebar({ sessions: [{ title: "pink - a" }], active: 0, width: 30, rows: 40 }).hits;
console.log(JSON.stringify(hits.filter((h) => /^(pin|close):/.test(h.action)).map((h) => [h.action, h.y, h.from, h.to])));
"""
    run = subprocess.run(["node", "--input-type=module", "-e", js, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", check=True)
    # só a linha de cima (y 2) tem ☆ e ×; nome, estado e respiro de baixo não fixam nem fecham
    assert json.loads(run.stdout) == [["pin:0", 2, 22, 26], ["close:0", 2, 26, 30]]


def test_fixar_e_reposicionar():
    run = subprocess.run(["node", "--input-type=module", "-e", JS, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", check=True)
    out = json.loads(run.stdout)
    assert out["plain"] == [0, 1, 2, 3]
    assert out["pinned"] == [2, 0, 1, 3]
    assert out["dropped"] == [3, 2, 0, 1]
    assert out["toEnd"] == [2, 3, 0, 1]
    assert out["answered"] == [2, 3, 1, 0]
    assert out["unpinned"] == [1, 0, 2, 3]
