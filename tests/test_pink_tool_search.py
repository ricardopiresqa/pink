# ruff: noqa: E501
"""Card 1dfwh7kj9va (Pink 1.0.58): ferramentas sob demanda para modelo pequeno (extensions/pink-tool-search.ts).

Três camadas: (1) o módulo, por um driver node que roda contra um pink falso; (2) o pacote construído (o chunk do
rebrand e o carregamento da extensão); (3) o Pink real de ponta a ponta contra o provedor falso (f51), medindo o
esquema de ferramentas que chega ao modelo com janela pequena e com janela grande. Nada de rede externa, nada do ~/.pink real.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, cli, fake_provider, package_dir, pink_env, run_pink  # noqa: E402, F401 - fixtures e helpers do Pink real

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "pink_tool_search_driver.mjs"
NODE = shutil.which("node") or "node"


@pytest.fixture(scope="module")
def unit() -> dict:
    done = subprocess.run([NODE, "--experimental-strip-types", str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, stdin=subprocess.DEVNULL)
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def _models(home: Path, port: int, context: int) -> None:
    target = home / ".pink" / "agent"
    target.mkdir(parents=True, exist_ok=True)
    models = [{"id": "ok", "contextWindow": context}, {"id": "ghost", "contextWindow": context}]
    (target / "models.json").write_text(json.dumps({"providers": {"fake": {"baseUrl": f"http://127.0.0.1:{port}/v1", "api": "openai-completions", "apiKey": "fake-key-0123456789", "models": models}}}), encoding="utf-8")


def _log(port: int) -> list[dict]:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/_log", timeout=10) as response:
        return json.loads(response.read())["data"]


# ================================================================================================ 1. o módulo (driver node)
def test_isSmall_draws_the_line_at_32768_and_honours_the_forced_switch_and_a_missing_window(unit: dict) -> None:
    r = unit["isSmall"]
    assert r["atLimit"] is True and r["overLimit"] is False  # limiar inclusivo: 32768 é pequeno, 32769 não
    assert r["small"] is True
    assert r["forceOnBig"] is True and r["forceOffSmall"] is False  # PINK_TOOL_SEARCH=1 liga sempre, =0 desliga sempre
    assert r["noWindow"] is False and r["noModel"] is False and r["zeroWindow"] is False  # sem janela: modelo grande
    assert r["stringWindow"] is True  # contextWindow vindo como texto
    assert r["customLimit"] is True and r["customLimitOver"] is False  # PINK_TOOL_SEARCH_CTX troca o limiar


def test_signature_shows_required_optional_enum_and_array_arguments(unit: dict) -> None:
    r = unit["signature"]
    assert r["required"] == "t1(a: string)"
    assert r["optional"] == "t2(a: string, b?: integer)"
    assert r["enumArg"] == 't3(mode: "fast"|"slow")'
    assert r["arrayArg"] == "t4(ids: string[])"
    assert r["none"] == "t5()"


def test_rank_weights_the_name_over_the_description_and_returns_nothing_without_a_usable_term(unit: dict) -> None:
    r = unit["rank"]
    assert r["nameWins"][0] == "subagent"  # o termo no nome vence
    assert r["webNamed"] == ["web_search"] and r["memoryNamed"] == ["memory_save"]
    assert r["camelSplit"] == ["getUserName"]  # getUserName casa por "user" (separa camelCase)
    assert r["emptyQuery"] == [] and r["onlyShortWords"] == []  # sem termo, ou só palavras de 1 letra: nada
    assert r["noMatch"] == []
    assert r["limit"] == 2  # limite respeitado


def test_schema_chars_shrink_when_only_the_essentials_are_kept(unit: dict) -> None:
    assert unit["schemaChars"]["essentials"] < unit["schemaChars"]["full"]


def test_apply_small_keeps_only_essentials_and_find_tools_then_big_restores_the_full_set(unit: dict) -> None:
    small = unit["applySmall"]
    assert small["active"] == ["bash", "edit", "find_tools", "powershell", "read", "write"]
    assert small["on"] is True
    back = unit["applyBackToBig"]
    assert back["active"] == back["expected"]  # restaura exatamente o conjunto de antes
    assert back["on"] is False


def test_a_tool_loaded_by_find_tools_stays_loaded_when_the_small_model_is_applied_again(unit: dict) -> None:
    assert "subagent" in unit["keepLoaded"]["active"]
    assert "find_tools" in unit["keepLoaded"]["active"]


def test_find_tools_loads_the_matches_and_says_so_and_says_when_nothing_matches(unit: dict) -> None:
    load = unit["executeLoad"]
    assert load["loaded"] == ["subagent"] and load["activeHas"] is True
    assert load["stateLoaded"] == ["subagent"]  # a memória da busca guarda o que carregou
    assert load["text"].startswith("Loaded 1 tool(s), callable from your next call:")
    assert "- subagent(agent: string, task: string): Delegate a task to a subagent" in load["text"]
    miss = unit["executeMiss"]
    assert miss["loaded"] == []
    assert miss["text"] == 'No tool matches "zzzqqq". Tools you can load: web_search, memory_save, todowrite.'


def test_find_tools_never_finds_hidden_tools(unit: dict) -> None:
    assert unit["executeHidden"]["loaded"] == []  # exposure "hidden" fica de fora da busca


def test_find_tools_is_registered_inactive_with_its_session_and_agent_hooks(unit: dict) -> None:
    assert unit["registration"] == {"name": "find_tools", "defaultActive": False, "handlers": ["before_agent_start", "model_select", "session_start"]}


def test_a_new_session_does_not_inherit_what_the_search_loaded(unit: dict) -> None:
    assert unit["cycle1Loaded"] is True  # o primeiro ciclo carregou o subagente
    assert unit["cycle2Inherited"] is False  # reset() no session_start: o segundo começa limpo
    assert unit["cycle2Loaded"] == []


def test_a_subagent_process_is_left_alone(unit: dict) -> None:
    assert unit["subagentIgnored"] == {"same": True, "on": False}  # PINK_SUBAGENT=1 não toca nas ativas


def test_a_tool_turned_on_by_another_extension_does_not_leak_into_the_small_prompt(unit: dict) -> None:
    assert unit["noLeak"]["leaked"] is False
    assert "ext_status" not in unit["noLeak"]["active"]


def test_going_back_to_big_brings_back_what_came_in_the_middle_and_drops_what_left_the_registry(unit: dict) -> None:
    mid = unit["backMidTool"]
    assert mid["hasLate"] is True  # mcp_late entrou com o modelo pequeno e volta
    assert mid["hasTodo"] is False  # todowrite saiu do registro: não volta
    assert mid["hasSearch"] is False and mid["on"] is False  # a busca sai e o estado zera


def test_a_tool_the_pink_refuses_to_activate_is_not_counted_as_loaded(unit: dict) -> None:
    refused = unit["refused"]
    assert "subagent" not in refused["loaded"] and "subagent" not in refused["inState"]


def test_find_tools_does_not_find_itself(unit: dict) -> None:
    assert "find_tools" not in unit["refused"]["loaded"]


# ================================================================================================ 2. o pacote construído
def test_the_built_package_ships_the_extension_and_loads_it_after_local_ai(package_dir: Path) -> None:
    assert (package_dir / "extensions" / "pink-tool-search.ts").is_file()
    bundle = "\n".join(p.read_text(encoding="utf-8", errors="replace") for p in (package_dir / "dist").rglob("*.js"))
    assert "pink-tool-search.ts" in bundle
    loader = bundle.index('path5.join(getPackageDir(),"extensions","pink-local-ai.ts")')
    assert loader < bundle.index('path5.join(getPackageDir(),"extensions","pink-tool-search.ts")')


def test_the_unknown_tool_error_gets_the_find_tools_hint_only_when_the_search_is_on(package_dir: Path) -> None:
    chunk = (package_dir / "dist" / "bundle" / "chunks" / "chunk-MM3LKT73.js").read_text(encoding="utf-8")
    assert "Unknown tool: call find_tools" in chunk
    assert "globalThis.__pinkToolSearch?.on" in chunk
    assert chunk.count("Unknown tool: call find_tools") == 1


# ================================================================================================ 3. o Pink real, de ponta a ponta
def _ping(cli: Path, home: Path, port: int, context: int, model: str = "ok") -> tuple[subprocess.CompletedProcess, list[dict]]:
    _models(home, port, context)
    before = len(_log(port))
    done = run_pink(cli, home, "-p", "ping", "--provider", "fake", "--model", model, "--no-session", timeout=180)
    return done, _log(port)[before:]


def test_a_small_model_gets_fewer_tools_and_far_less_schema_than_a_big_one(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    big_done, big_calls = _ping(cli, tmp_path / "big", fake_provider, 200000)
    small_done, small_calls = _ping(cli, tmp_path / "small", fake_provider, 8192)
    assert big_done.returncode == 0, big_done.stderr[-400:]
    assert small_done.returncode == 0, small_done.stderr[-400:]
    big = next(c for c in big_calls if c["model"] == "ok")
    small = next(c for c in small_calls if c["model"] == "ok")
    print(f"\nMEDIDA grande (200000): {len(big['tool_names'])} ferramentas, {big['tools_chars']} caracteres de esquema")
    print(f"MEDIDA pequeno (8192):  {len(small['tool_names'])} ferramentas, {small['tools_chars']} caracteres de esquema")
    print(f"  nomes pequeno: {sorted(small['tool_names'])}")
    assert "find_tools" in small["tool_names"]
    assert set(small["tool_names"]) <= set(ESSENTIALS_PLUS_SEARCH)
    assert len(small["tool_names"]) < len(big["tool_names"])
    assert small["tools_chars"] < big["tools_chars"]


ESSENTIALS_PLUS_SEARCH = ["read", "bash", "powershell", "edit", "write", "find_tools"]


def test_a_tool_that_does_not_exist_answers_with_the_find_tools_hint_on_a_small_model(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    done, _ = _ping(cli, tmp_path / "ghost-small", fake_provider, 8192, model="ghost")
    assert done.returncode == 0, done.stderr[-400:]
    assert "Tool nope_tool not found" in done.stdout + done.stderr
    assert "call find_tools" in done.stdout + done.stderr


def test_a_tool_that_does_not_exist_gets_the_plain_error_on_a_big_model(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    done, _ = _ping(cli, tmp_path / "ghost-big", fake_provider, 200000, model="ghost")
    assert done.returncode == 0, done.stderr[-400:]
    assert "Tool nope_tool not found" in done.stdout + done.stderr
    assert "call find_tools" not in done.stdout + done.stderr
