"""Sessão fechada no × não volta, mesmo que o filho saia com erro; a que caiu continua na lista."""

import json
import shutil
import subprocess
from pathlib import Path

MUX = Path(__file__).resolve().parents[1] / "mux" / "pink.mjs"


def test_closed_session_is_not_treated_as_a_crash() -> None:
    code = (
        "const m = await import(process.argv[1]);"
        "console.log(JSON.stringify([[{dismissed:true},1],[{closing:true},1],[{},0],[{},1],[{},null]].map(([s,c]) => m.leftOnPurpose(s,c))));"
    )
    done = subprocess.run([shutil.which("node"), "--input-type=module", "-e", code, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    assert json.loads(done.stdout) == [True, True, True, False, False]
    assert "target.dismissed = true; quitGently(target)" in MUX.read_text(encoding="utf-8")
