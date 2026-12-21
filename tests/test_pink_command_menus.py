# ruff: noqa: E501, F811
"""Comandos com opções (owner 2026-11-25): "/microfone" + Enter não mostrava nada e o Tab não abria as opções.

Agora o Enter sem nada abre um menu com as opções do comando (a primeira é o padrão sem tela) e o Tab no nome do comando
já mostra as opções. Junto: a lista de subagentes acima da caixa quando a coluna da direita não está na tela, a linha
vazia entre o "Trabalhando" e a caixa, e as personas do Thoth (~/.claude/agents/thoth-*.md) como subagentes do Pink.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, cli, fake_provider, package_dir  # noqa: E402, F401

DRIVER = r"""
const [i18nUrl, uiUrl, agentsUrl, home] = process.argv.slice(1);
const out = {};
const { builtinWithArgs, choose, completeFrom, noArgs, setLang, unknown } = await import(i18nUrl);
setLang("pt");
const choices = () => [{ value: "status", description: "como está" }, { value: "falar" }, { value: "instalar" }];
out.completeAll = completeFrom(choices)("").map((item) => item.value);
out.completeFa = completeFrom(choices)("fa").map((item) => [item.value, item.label]);
out.completeNone = completeFrom(choices)("x");
const asked = [];
const ui = (answer) => ({ hasUI: true, ui: { select: async (title, labels) => (asked.push([title, labels]), answer(labels)) } });
out.picked = await choose(ui((labels) => labels[1]), "/microfone", choices());
out.cancelled = (await choose(ui(() => undefined), "/microfone", choices())) ?? null;
out.noScreen = await choose({ hasUI: false }, "/microfone", choices());
out.asked = asked[0];
const told = [];
const screen = { ui: { notify: (text, level) => told.push([text, level]) } };
unknown(screen, "/microfone", "zzz", choices());
let ran = 0;
const bare = noArgs("/context", () => { ran++; });
await bare("zzz", screen);
await bare("  ", screen);
out.told = [...told];
out.builtin = ["/resume abc", "  /tree x ", "/resume", "/resumex a", "/model opus", "/session a\nb", "ver /resume a"].map((text) => builtinWithArgs({ text, source: "interactive" }, screen).action);
out.builtinExtension = builtinWithArgs({ text: "/resume a", source: "extension" }, screen).action;
out.ran = ran;
out.completeCase = completeFrom(() => [{ value: "HEAD" }])("he").map((item) => item.value);
const { belowBox, agentLine } = await import(uiUrl);
const theme = { fg: (_color, text) => text, bold: (text) => text };
const agents = [{ agent: "tifa", task: "rodar os cenários", started: 1000 }];
out.belowSide = belowBox(theme, 60, { agents, side: true, now: 13000 });
out.belowNoSide = belowBox(theme, 60, { agents, side: false, now: 13000 });
out.belowEmpty = belowBox(theme, 60, {});
out.line = agentLine(theme, agents[0], 40, 13000);
process.env.USERPROFILE = home;
process.env.HOME = home;
const { discoverAgents } = await import(agentsUrl);
out.withoutThoth = discoverAgents(home, "user").agents.map((agent) => agent.name);
globalThis.__pinkMcp = () => [{ name: "thoth", state: "connected · 1 tools" }];
const found = discoverAgents(home, "user").agents;
const tifa = found.find((agent) => agent.name === "tifa");
out.tifa = tifa ? { model: tifa.model ?? null, description: tifa.description, prompt: tifa.systemPrompt.trim() } : null;
out.names = found.map((agent) => agent.name);
out.projectOnly = discoverAgents(home, "project").agents.map((agent) => agent.name);
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def menus(package_dir: Path, cli: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    # o node não tira tipos de .ts dentro de node_modules: o agents.ts vai para uma pasta própria, com o node_modules do
    # pacote instalado ao lado (ele importa o motor do Pink)
    loader = tmp_path_factory.mktemp("loader")
    for name in ("agents.ts", "external.ts"):
        shutil.copy(package_dir / "examples" / "extensions" / "subagent" / name, loader / name)
    shutil.copy(package_dir / "extensions" / "pink-roteamento.mjs", loader / "pink-roteamento.mjs")
    engine = loader / "node_modules" / "@earendil-works" / "pi-coding-agent"  # o Pink é o motor: o import aponta para ele
    engine.parent.mkdir(parents=True)
    subprocess.run(["cmd", "/c", "mklink", "/J", str(engine), str(cli.parents[2])], capture_output=True, check=True) if sys.platform == "win32" else engine.symlink_to(cli.parents[2])
    home = tmp_path_factory.mktemp("home")
    agents = home / ".claude" / "agents"
    agents.mkdir(parents=True)
    (agents / "thoth-tifa.md").write_text('---\nname: thoth-tifa\ndescription: "Tudo que é teste"\nmodel: haiku\n---\nVocê é a persona tifa.\n', encoding="utf-8")
    (agents / "thoth-cloud.md").write_text("---\nname: thoth-cloud\ndescription: Faz a mudança\n---\nVocê é a persona cloud.\n", encoding="utf-8")
    (agents / "outro.md").write_text("---\nname: outro\ndescription: não é do Thoth\n---\nx\n", encoding="utf-8")
    urls = [(package_dir / "extensions" / "pink-i18n.ts").as_uri(), (package_dir / "extensions" / "pink-ui.ts").as_uri(),
            (loader / "agents.ts").as_uri()]
    done = subprocess.run(["node", "--input-type=module", "-e", DRIVER, *urls, str(home)], capture_output=True, text=True,
                          encoding="utf-8", timeout=120, check=False, cwd=loader)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_the_options_feed_the_autocomplete_and_the_menu(menus: dict) -> None:
    assert menus["completeAll"] == ["status", "falar", "instalar"]
    assert menus["completeFa"] == [["falar", "falar"]] and menus["completeNone"] is None
    assert menus["picked"] == "falar"  # o menu devolve o valor, não o rótulo com a descrição
    assert menus["cancelled"] is None  # Esc no menu: nada roda
    assert menus["noScreen"] == "status"  # sem tela (rpc, print): a primeira opção é o padrão
    assert menus["asked"] == ["/microfone", ["status · como está", "falar", "instalar"]]


def test_an_unknown_argument_says_what_is_valid(menus: dict) -> None:
    (wrong, level), (extra, _) = menus["told"]
    assert level == "warning" and '"zzz"' in wrong and "status (como está), falar, instalar" in wrong
    assert "/context não tem opções" in extra and menus["ran"] == 1  # com argumento não roda; sem, roda
    assert menus["completeCase"] == ["HEAD"]


def test_subagents_show_below_the_box_only_without_the_side_column(menus: dict) -> None:
    assert menus["belowSide"] == []  # tela cheia com a coluna: eles ficam na lateral, abaixo da SESSÃO
    assert menus["belowEmpty"] == []
    lines = menus["belowNoSide"]
    assert len(lines) == 2 and "SUBAGENTES  1" in lines[0]
    assert "tifa" in lines[1] and "rodar os cenários" in lines[1] and lines[1].rstrip().endswith("12s")
    assert menus["line"][0] in "◜◝◞◟" and menus["line"][1:].startswith(" tifa")  # subagente trabalhando gira (owner 2026-11-29)


def test_thoth_personas_are_pink_subagents_by_their_short_name(menus: dict) -> None:
    assert menus["tifa"] == {"model": None, "description": "Persona tifa do Thoth: Tudo que é teste", "prompt": "Você é a persona tifa."}
    assert {"tifa", "cloud"} <= set(menus["names"]) and "outro" not in menus["names"] and "thoth-tifa" not in menus["names"]
    assert "tifa" not in menus["withoutThoth"]  # sem o MCP do Thoth no Pink, nada dele
    assert "tifa" not in menus["projectOnly"]  # escopo só do projeto: as do usuário ficam de fora


def test_a_builtin_command_with_extra_text_is_not_sent_to_the_model(menus: dict) -> None:
    assert menus["builtin"] == ["handled", "handled", "continue", "continue", "continue", "continue", "continue"]
    assert menus["builtinExtension"] == "continue"


@pytest.mark.skipif(sys.platform != "win32", reason="o terminal de teste usa ConPTY (pywinpty)")
def test_tab_and_enter_on_a_command_show_its_options(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    from f50_tui_probe import run_tui
    from test_pink_questionnaire_tui import write_models

    write_models(tmp_path, fake_provider, "ask-long")
    screens = run_tui(cli, tmp_path, [(None, 8.0)] + [(ch, 0.8) for ch in "/microf"] + [("\t", 2.0)], columns=110, rows=30)
    tab = "\n".join(screens[-1])
    assert "/microfone" in tab and "falar" in tab and "instalar" in tab, tab  # o Tab completou e já abriu as opções
    screens = run_tui(cli, tmp_path, [(None, 8.0)] + [(ch, 0.8) for ch in "/microfone"] + [("\x1b", 1.0), ("\r", 2.5)], columns=110, rows=30)
    menu = "\n".join(screens[-1])
    assert "status · " in menu and "falar · " in menu and "instalar · " in menu, menu  # Enter sem nada: o menu


@pytest.mark.skipif(sys.platform != "win32", reason="o terminal de teste usa ConPTY (pywinpty)")
def test_space_opens_the_options_of_every_level(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    """Owner 2026-11-27: depois do Tab no agente o espaço não abria os modelos. O claude é de mentira (a lista dele é fixa)."""
    from f50_tui_probe import run_tui
    from test_pink_questionnaire_tui import write_models

    stubs = tmp_path / "stubs"
    stubs.mkdir()
    (stubs / "claude.cmd").write_text("@exit /b 0\n", encoding="ascii")
    write_models(tmp_path, fake_provider, "ask-long")
    path = os.pathsep.join([str(stubs), str(Path(shutil.which("node")).parent), os.environ["SYSTEMROOT"] + "\\System32"])
    steps = [(None, 8.0)] + [(ch, 0.3) for ch in "/agen"] + [("\t", 2.0), ("\t", 1.0), (" ", 2.0), ("\t", 1.0), (" ", 2.0)]
    screens = run_tui(cli, tmp_path, steps, extra_env={"PATH": path, "PINK_LANG": "pt"}, columns=110, rows=30)
    agents, models, efforts = ("\n".join(screens[index]) for index in (-5, -3, -1))
    assert "conversar com o claude" in agents, agents
    assert "opus" in models and "sonnet" in models, models
    assert "xhigh" in efforts and "/agente claude opus" in efforts, efforts


@pytest.mark.skipif(sys.platform != "win32", reason="o terminal de teste usa ConPTY (pywinpty)")
def test_resume_with_extra_text_warns_in_the_real_editor(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    from f50_tui_probe import run_tui
    from test_pink_questionnaire_tui import write_models

    write_models(tmp_path, fake_provider, "ask-long")
    steps = [(None, 8.0)] + [(ch, 0.2) for ch in "/resume zzz"] + [("\r", 3.0)]
    screen = "\n".join(run_tui(cli, tmp_path, steps, extra_env={"PINK_LANG": "pt"}, columns=140, rows=40)[-1])
    assert "nada foi enviado ao modelo" in screen, screen


@pytest.mark.skipif(sys.platform != "win32", reason="o terminal de teste usa ConPTY (pywinpty)")
def test_agente_shows_what_it_is_doing_while_it_works(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    """Owner 2026-11-27: só o tempo e os tokens apareciam. Aqui o OpenCode é de mentira e demora 12 s."""
    from f50_tui_probe import run_tui
    from test_pink_questionnaire_tui import write_models

    node = shutil.which("node")
    stubs = tmp_path / "stubs"
    stubs.mkdir()
    (stubs / "opencode.cmd").write_text(f'@"{node}" "{Path(__file__).with_name("pink_fake_acp.mjs")}"\n', encoding="utf-8")
    write_models(tmp_path, fake_provider, "ask-long")
    path = os.pathsep.join([str(stubs), str(Path(node).parent), os.environ["SYSTEMROOT"] + "\\System32"])
    steps = [(None, 8.0)] + [(ch, 0.15) for ch in "/agente opencode fake/modelo"] + [("\r", 3.0)] + [(ch, 0.15) for ch in "oi"] + [("\r", 6.0)]
    screen = "\n".join(run_tui(cli, tmp_path, steps, extra_env={"PATH": path, "PINK_LANG": "pt"}, columns=90, rows=40)[-1])
    # owner 2026-11-29: o tempo e os tokens vão na etapa atual; a linha "Trabalhando" saiu
    assert "git status --short" in screen and "muito muito" in screen and "tokens)" in screen and "Trabalhando" not in screen, screen
    # tela larga: ALTERAÇÕES e SESSÃO da direita são as do agente, durante a resposta e depois dela
    screens = run_tui(cli, tmp_path, steps + [("", 10.0)], extra_env={"PATH": path, "PINK_LANG": "pt"}, columns=170, rows=50)
    during, after = "\n".join(screens[-2]), "\n".join(screens[-1])
    assert "tokens)" in during and "alterado.txt  " in during and "SESSÃO  opencode" in during, during
    assert "alterado.txt  " in after and "SESSÃO  opencode" in after and "1.2K entrada" in after and "modelo modelo" in after, after


def test_a_provider_model_shows_what_it_is_doing_while_it_works(cli, fake_provider, tmp_path):
    from f50_tui_probe import run_tui
    target = tmp_path / ".pink" / "agent"
    target.mkdir(parents=True)
    (target / "models.json").write_text(json.dumps({"providers": {"fake": {"baseUrl": f"http://127.0.0.1:{fake_provider}/v1", "api": "openai-completions", "apiKey": "fake-key-0123456789", "models": [{"id": "live-native", "reasoning": True}]}}}), encoding="utf-8")
    steps = [(None, 8.0)] + [(char, 0.15) for char in "como esta o projeto?"] + [("\r", 3.0), ("", 6.0)]
    screens = run_tui(cli, tmp_path, steps, columns=100, rows=36, extra_env={"PINK_LANG": "pt"}, args=["--provider", "fake", "--model", "live-native"])
    thinking, running = "\n".join(screens[-2]), "\n".join(screens[-1])
    print(thinking)
    # owner 2026-11-29: o tempo e os tokens vão na etapa atual; a linha "Trabalhando" do motor saiu
    assert "tokens)" in thinking and "Trabalhando" not in thinking and "Pensando" in thinking and "preciso olhar o repositorio" in thinking
    assert "Pensando" not in running
    assert "echo ao-vivo" in running and "Vou conferir" in running and "tokens)" in running
