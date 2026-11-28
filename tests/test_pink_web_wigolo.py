"""web_search: wigolo local quando está no ar, DuckDuckGo de reserva (card 1dfwh7kh1te)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = r"""
const w = await import(process.argv[1]);
const ddg = '<a class="result__a" href="https://ddg.example/x">DDG hit</a><a class="result__snippet">from ddg</a>';
const reply = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html" } });
const run = async (wigolo) => {
	const calls = [];
	const fetchImpl = async (url, init) => { calls.push([String(url), init?.method ?? "GET"]); return String(url) === w.WIGOLO_URL ? wigolo() : reply(ddg); };
	const out = await w.webSearch("node", { fetchImpl });
	return { engine: out.details.engine, results: out.details.results, calls };
};
const good = JSON.stringify({ results: [{ title: "Wigolo hit", url: "https://w.example/a", excerpt: "from  wigolo" }, { title: "no link", url: "file:///c:/x" }] });
console.log(JSON.stringify({
	up: await run(() => reply(good)),
	down: await run(() => { throw new Error("ECONNREFUSED"); }),
	other: await run(() => reply("<html>another program on the port</html>")),
	error: await run(() => reply(good, 500)),
	empty: await run(() => reply('{"results":[]}')),
}));
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="node required")
def test_wigolo_answers_when_up_and_duckduckgo_covers_every_other_case() -> None:
    module = (ROOT / "extensions" / "pink-web.ts").as_uri()
    run = subprocess.run(["node", "--input-type=module", "-e", SCRIPT, module], capture_output=True, text=True, encoding="utf-8", cwd=ROOT / "extensions", timeout=60)
    assert run.returncode == 0, run.stderr[-800:]
    got = json.loads(run.stdout.strip().splitlines()[-1])
    assert got["up"]["engine"] == "wigolo" and got["up"]["results"] == [{"title": "Wigolo hit", "url": "https://w.example/a", "snippet": "from wigolo"}]
    assert got["up"]["calls"] == [["http://127.0.0.1:3333/v1/search", "POST"]]  # nothing leaves for DuckDuckGo
    for case in ("down", "other", "error", "empty"):
        assert got[case]["engine"] == "duckduckgo" and got[case]["results"][0]["url"] == "https://ddg.example/x", case
