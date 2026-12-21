"""Lateral larga: cards sempre grandes e a lista rola (card 1dfwh7kkwn4)."""
import json
import subprocess
from pathlib import Path

MUX = Path(__file__).resolve().parent.parent / "mux" / "pink.mjs"

JS = """
const m = await import(process.argv[1]);
const sessions = Array.from({ length: 8 }, (_, i) => ({ title: `pink - n${i}`, started: 8 - i }));
const draw = (extra) => {
  const out = m.sidebar({ sessions, active: 0, width: 30, rows: 20, ...extra });
  return { scroll: out.scroll, lines: out.lines.map((l) => l.replace(/\\x1b\\[[\\d;]*m/g, "")), hits: [...new Set(out.hits.map((h) => h.action))] };
};
console.log(JSON.stringify({ top: draw({}), end: draw({ scroll: 99 }), follow: draw({ active: 7, follow: true }) }));
"""


def test_lateral_rola_com_cards_grandes() -> None:
    run = subprocess.run(["node", "--input-type=module", "-e", JS, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", check=True)
    out = json.loads(run.stdout.strip().splitlines()[-1])
    top, end, follow = out["top"], out["end"], out["follow"]
    assert top["scroll"] == 0 and top["lines"][-3].strip() == "↓ 5", top
    assert [a for a in top["hits"] if a.startswith("select:")] == ["select:0", "select:1", "select:2"], top
    assert end["scroll"] == 5 and end["lines"][1].strip() == "↑ 5", end
    assert "select:7" in end["hits"] and "select:0" not in end["hits"], end
    assert follow["scroll"] == 5, follow
    for view in (top, end):
        assert len(view["lines"]) == 20 and "+ nova" in view["lines"][-2] and "sair" in view["lines"][-1], view
