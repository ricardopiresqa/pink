"""Sessão do agente ligada à sessão principal (card 1dfwh7khtcu): o que ele fez como subagente é lido das sessões dela."""

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_work_comes_from_the_main_session_and_its_agent_sessions_only(tmp_path: Path) -> None:
    done = subprocess.run([shutil.which("node"), str(ROOT / "tests" / "agent_work_driver.mjs"), str(ROOT), str(tmp_path)],
                          capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-800:]
    facts = json.loads(done.stdout.strip().splitlines()[-1])
    assert facts["files"] == ["main.jsonl", "lead.jsonl"] and facts["outside"] == []
    assert facts["keys"] == ["t1:0", "t3:0"]
    assert "criar CSV" in facts["text"] and "feito" in facts["text"]
    assert facts["signal"] == ["forja", True, "forja", None]


def test_main_session_knows_own_agents_and_parallel_mode(tmp_path: Path) -> None:
    done = subprocess.run([shutil.which("node"), str(ROOT / "tests" / "agent_work_driver.mjs"), str(ROOT), str(tmp_path)],
                          capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL)
    facts = json.loads(done.stdout.strip().splitlines()[-1])
    assert "- Forja: programa x" in facts["prompt"] and "- Lupa: revisa" in facts["prompt"]
    assert "tasks" in facts["prompt"] and "8" in facts["prompt"] and facts["empty"] == ""
