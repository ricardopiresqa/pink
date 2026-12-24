# ruff: noqa: E501
"""Card 1dfwh7kj793 (Pink 1.0.53): idioma pt | es | en da interface. Cenários em tests/pink_idioma_1053.feature.

Unitário: extensions/pink-i18n-core.mjs do pacote construído, com um node por cenário e a pasta do Pink em temporário.
Dicionário: tools/i18n_motor.py (faltando, apply) contra o pacote e contra um pacote sintético em temporário.
Terminal: o Pink instalado num ConPTY headless (f50_tui_probe), com casa falsa e provedor falso. Se um texto sair em outro
idioma do que o escolhido, isso é achado: o teste não é ajustado para passar.
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, cli, fake_provider, package_dir, write_models  # noqa: E402, F401 - fixtures do pacote construido, do provedor falso

ROOT = Path(__file__).resolve().parents[1]
DICT_FILE = ROOT / "extensions" / "pink-i18n-motor.json"
DICT = json.loads(DICT_FILE.read_text(encoding="utf-8"))["strings"]
MOTOR_TOOL = ROOT / "tools" / "i18n_motor.py"
WINDOWS = sys.platform == "win32"


def load_motor():
    spec = importlib.util.spec_from_file_location("i18n_motor", MOTOR_TOOL)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def tr(key: str, lang: str) -> str:
    return DICT[key][lang]


def text(screen: list[str]) -> str:
    return "\n".join(screen)


# ============================================================================ unitario: o nucleo do idioma (node)
CORE_DRIVER = r"""
const [core, scenario] = process.argv.slice(1);
const mod = await import(core);
const fs = await import("node:fs");
const { spawnSync } = await import("node:child_process");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const out = {};
if (scenario === "manual" || scenario === "arquivo") {
  out.lang = mod.lang();
} else if (scenario === "troca") {
  out.first = mod.lang();
  const child = `const m = await import(${JSON.stringify(core)}); m.saveLang("es");`;
  const t0 = Date.now();
  spawnSync(process.execPath, ["--input-type=module", "-e", child], { encoding: "utf8", timeout: 20000, windowsHide: true });
  out.childMs = Date.now() - t0;
  let seen = mod.lang();
  const start = Date.now();
  while (seen !== "es" && Date.now() - start < 3000) {
    await wait(50);
    seen = mod.lang();
  }
  out.swapped = seen;
  out.elapsedMs = Date.now() - start;
} else if (scenario === "tt") {
  out.lang = mod.lang();
  out.tr = mod.tr("Trust");
  out.tt = mod.tt("Trust parent folder ({0})", ["X"]);
  out.plural2 = mod.tt("Restored {0} queued message{1} to editor", [2, "s"]);
  out.plural1 = mod.tt("Restored {0} queued message{1} to editor", [1, ""]);
}
console.log(JSON.stringify(out));
"""


def core_run(package_dir: Path, scenario: str, home: Path, extra: dict[str, str] | None = None) -> dict:
    env = {name: value for name, value in os.environ.items() if name.upper() in {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "PATHEXT"}}
    env.update({"HOME": str(home), "USERPROFILE": str(home), "PINK_CODING_AGENT_DIR": str(home / "agent")})
    env.update(extra or {})
    core = (package_dir / "extensions" / "pink-i18n-core.mjs").as_uri()
    done = subprocess.run(["node", "--input-type=module", "-e", CORE_DRIVER, core, scenario], capture_output=True, text=True, encoding="utf-8", env=env, timeout=60, check=False)
    assert done.returncode == 0, done.stderr[-1200:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def write_saved(home: Path, value: str) -> None:
    (home / "agent").mkdir(parents=True, exist_ok=True)
    (home / "agent" / "idioma").write_text(value, encoding="utf-8")


def test_pink_lang_posto_a_mao_vence_a_escolha_gravada(package_dir: Path, tmp_path: Path) -> None:
    write_saved(tmp_path, "es")
    assert core_run(package_dir, "manual", tmp_path, {"PINK_LANG": "en"})["lang"] == "en"


def test_escolha_gravada_vence_o_idioma_herdado_do_pai(package_dir: Path, tmp_path: Path) -> None:
    # automático só se PINK_LANG_AUTO for igual ao PINK_LANG herdado: o arquivo vence esse valor
    write_saved(tmp_path, "es")
    assert core_run(package_dir, "arquivo", tmp_path, {"PINK_LANG": "pt", "PINK_LANG_AUTO": "pt"})["lang"] == "es"


def test_pink_lang_manual_vence_mesmo_com_auto_herdado(package_dir: Path, tmp_path: Path) -> None:
    write_saved(tmp_path, "es")
    assert core_run(package_dir, "manual", tmp_path, {"PINK_LANG": "en", "PINK_LANG_AUTO": "pt"})["lang"] == "en"


def test_outro_processo_troca_o_idioma_em_menos_de_um_segundo(package_dir: Path, tmp_path: Path) -> None:
    write_saved(tmp_path, "pt")
    facts = core_run(package_dir, "troca", tmp_path)
    assert facts["first"] == "pt"
    assert facts["swapped"] == "es", facts
    assert facts["elapsedMs"] < 1000, facts  # o núcleo relê o arquivo a cada 500 ms


def test_tt_troca_os_valores_e_o_ingles_fica_igual(package_dir: Path, tmp_path: Path) -> None:
    write_saved(tmp_path, "pt")
    facts = core_run(package_dir, "tt", tmp_path)
    assert facts["tr"] == tr("Trust", "pt") and facts["tt"] == "Confiar na pasta acima (X)"
    assert facts["plural2"] == "2 mensagens da fila de volta ao editor", facts  # plural: {1} = "s"
    assert facts["plural1"] == "1 mensagem da fila de volta ao editor", facts
    write_saved(tmp_path, "en")
    facts = core_run(package_dir, "tt", tmp_path)
    assert facts["tr"] == "Trust" and facts["tt"] == "Trust parent folder (X)"
    assert facts["plural2"] == "Restored 2 queued messages to editor", facts


# ============================================================================ dicionario: guarda (3) e build (4)
def test_guarda_faltando_vazio_contra_o_pacote_buildado(package_dir: Path) -> None:
    done = subprocess.run([sys.executable, "-X", "utf8", str(MOTOR_TOOL), "faltando", str(package_dir), str(DICT_FILE)], capture_output=True, text=True, encoding="utf-8", timeout=300, check=False)
    assert done.returncode == 0, done.stderr[-800:]
    assert done.stdout.strip() == "", done.stdout[:800]


def test_toda_entrada_tem_pt_e_es_com_os_mesmos_holes() -> None:
    problems = []
    for key, entry in DICT.items():
        for lang in ("pt", "es"):
            if not str(entry.get(lang, "")).strip():
                problems.append(f"sem {lang}: {key!r}")
            elif sorted(__import__("re").findall(r"\{\d+\}", entry[lang])) != sorted(__import__("re").findall(r"\{\d+\}", key)):
                problems.append(f"{lang} com {{n}} diferente: {key!r}")
    assert problems == [], problems[:10]


def test_guarda_ve_os_textos_do_resume_do_pacote(package_dir: Path) -> None:
    # round 4: o pacote buildado já traz esses textos envolvidos por globalThis.__pinkTr (o extrator pula de propósito),
    # então a guarda confere: as 3 chaves estão no dicionário com pt e es, e `faltando` no pacote sai vazio
    for text_ in ("Resume Session (Current Folder)", "◉ Current Folder", "  No sessions in current folder. Press Tab to view all."):
        assert text_ in DICT, f"falta no dicionário: {text_!r}"
        assert DICT[text_].get("pt") and DICT[text_].get("es"), text_
    done = subprocess.run([sys.executable, "-X", "utf8", str(MOTOR_TOOL), "faltando", str(package_dir), str(DICT_FILE)], capture_output=True, text=True, encoding="utf-8", timeout=300, check=False)
    assert done.returncode == 0 and done.stdout.strip() == "", done.stdout[:800]


def test_apply_troca_quando_a_contagem_bate(tmp_path: Path) -> None:
    motor = load_motor()
    pkg = tmp_path / "pacote"
    chunks = pkg / "dist" / "bundle" / "chunks"
    chunks.mkdir(parents=True)
    (chunks / "a.js").write_text('const x = "Trust"; console.log(x);', encoding="utf-8")
    spec = {"strings": {"Trust": {"kind": "plain", "files": {"a.js": 1}, "pt": "Confiar", "es": "Confiar"}}}
    report = motor.apply(pkg, spec)
    assert report and report[0]["count"] == 1
    assert '(globalThis.__pinkTr?.("Trust")??"Trust")' in (chunks / "a.js").read_text(encoding="utf-8")


def test_apply_falha_se_a_contagem_mudar(tmp_path: Path) -> None:
    motor = load_motor()
    pkg = tmp_path / "pacote"
    chunks = pkg / "dist" / "bundle" / "chunks"
    chunks.mkdir(parents=True)
    original = 'const x = "Trust"; console.log(x);'
    (chunks / "a.js").write_text(original, encoding="utf-8")
    spec = {"strings": {"Trust": {"kind": "plain", "files": {"a.js": 2}, "pt": "Confiar", "es": "Confiar"}}}
    with pytest.raises(motor.MotorI18nError, match="esperava 2"):
        motor.apply(pkg, spec)
    assert (chunks / "a.js").read_text(encoding="utf-8") == original  # nada gravado


def test_apply_falha_sem_traducao_ou_com_hole_perdido(tmp_path: Path) -> None:
    motor = load_motor()
    pkg = tmp_path / "pacote"
    chunks = pkg / "dist" / "bundle" / "chunks"
    chunks.mkdir(parents=True)
    (chunks / "a.js").write_text('const x = `Trust ${p}`;', encoding="utf-8")
    no_es = {"strings": {"Trust {0}": {"kind": "template", "files": {"a.js": 1}, "pt": "Confiar {0}"}}}
    with pytest.raises(motor.MotorI18nError, match="sem tradução es"):
        motor.apply(pkg, no_es)
    lost = {"strings": {"Trust {0}": {"kind": "template", "files": {"a.js": 1}, "pt": "Confiar", "es": "Confiar {0}"}}}
    with pytest.raises(motor.MotorI18nError, match="perdeu ou inventou"):
        motor.apply(pkg, lost)


# ============================================================================ terminal (ConPTY, headless)
def trust_home(root: Path, cli_path: Path, fake: int, lang: str) -> Path:
    home = root / lang
    home.mkdir()
    write_models(home, fake)
    (home / "work" / ".pink").mkdir(parents=True)  # pasta com .pink: é ela que pede a confiança
    (home / "work" / ".pink" / "settings.json").write_text("{}", encoding="utf-8")
    return home


STEPS = [(None, 7.0), ("\r", 4.0), ("/resume\r", 3.0), ("\x1b", 2.0), ("/settings\r", 3.0), ("\x1b", 2.0), ("/model\r", 3.0)]


@pytest.fixture(scope="module")
def runs(cli: Path, fake_provider: int, tmp_path_factory: pytest.TempPathFactory) -> dict:
    """Uma sessão por idioma: tela de confiança (0), /resume (2), /settings (4), /model (6). A 1ª Enter aceita a 1ª opção."""
    if not WINDOWS:
        pytest.skip("o terminal de teste usa ConPTY (pywinpty)")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    root = tmp_path_factory.mktemp("idioma-sessoes")
    out = {}
    for lang in ("pt", "es", "en"):
        home = trust_home(root, cli, fake_provider, lang)
        screens = run_tui(cli, home, STEPS, extra_env={"PINK_LANG": lang}, columns=110, rows=40)
        out[lang] = {"home": home, "screens": screens}
    return out


def test_criterio_1_tela_de_confiar_pt_es_en(runs: dict) -> None:
    en = text(runs["en"]["screens"][0])
    assert "Trust project folder?" in en and "→ Trust" in en, en  # en: o original
    for key in ["Trust (this session only)", "Do not trust", "Do not trust (this session only)"]:
        assert key in en, key
    for lang in ("pt", "es"):
        screen = text(runs[lang]["screens"][0])
        question = next(key for key in DICT if key.startswith("Trust project folder?"))  # a chave tem o caminho e o aviso em linhas seguintes
        assert tr(question, lang).splitlines()[0] in screen, (lang, screen)
        for key in ["Trust", "Trust (this session only)", "Do not trust", "Do not trust (this session only)"]:
            assert tr(key, lang) in screen, (lang, key, screen)
        # o caminho entre parênteses pode ser cortado a 110 colunas (es é 11 caracteres mais longo que en): confere só o rótulo
        assert tr("Trust parent folder ({0})", lang).split(" (")[0] in screen, (lang, screen)
        assert "Trust project folder?" not in screen and "Do not trust" not in screen, (lang, screen)


def test_criterio_2_configuracoes_e_seletor_de_modelo_traduzidos(runs: dict) -> None:
    for lang in ("pt", "es"):
        settings = text(runs[lang]["screens"][4])
        assert tr("Automatically compact context when it gets too large", lang) in settings, (lang, settings)
        model = text(runs[lang]["screens"][6])
        assert tr("Only showing models from configured providers. Use /login to add providers.", lang) in model, (lang, model)
    en_model = text(runs["en"]["screens"][6])
    assert "Only showing models from configured providers. Use /login to add providers." in en_model


def test_criterio_2_resume_aparece_traduzido(runs: dict) -> None:
    # round 4: /resume em pt traz o título e o filtro traduzidos
    pt = text(runs["pt"]["screens"][2])
    assert "Resume Session (Current Folder)" not in pt, pt
    assert "Retomar sessão (pasta atual)" in pt and "◉ Pasta atual" in pt, pt


def test_criterio_5_idioma_grava_o_arquivo_e_troca_o_texto(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    if not WINDOWS:
        pytest.skip("ConPTY")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    home = trust_home(tmp_path, cli, fake_provider, "troca")
    write_saved(home / ".pink", "pt")
    # round 4: /settings abre em ~8 s nesta máquina (com 3 s a tela ainda era o chat: roteiro, não produto)
    screens = run_tui(cli, home, [(None, 7.0), ("\r", 4.0), ("/idioma es\r", 5.0), ("/settings\r", 8.0)], columns=110, rows=40)
    assert (home / ".pink" / "agent" / "idioma").read_text(encoding="utf-8").strip() == "es"
    assert tr("Automatically compact context when it gets too large", "es") in text(screens[-1]), text(screens[-1])


def test_criterio_5_pink_lang_manual_vence_e_recusa_o_idioma(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    if not WINDOWS:
        pytest.skip("ConPTY")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    home = trust_home(tmp_path, cli, fake_provider, "manual")
    write_saved(home / ".pink", "pt")
    screens = run_tui(cli, home, [(None, 7.0), ("\r", 4.0), ("/idioma es\r", 5.0), ("/settings\r", 8.0)], extra_env={"PINK_LANG": "en"}, columns=110, rows=40)
    assert (home / ".pink" / "agent" / "idioma").read_text(encoding="utf-8").strip() == "pt"
    assert "Automatically compact context when it gets too large" in text(screens[-1]), text(screens[-1])


def test_criterio_6_clique_em_es_grava_o_arquivo_e_titulo_vira_sesiones(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    if not WINDOWS:
        pytest.skip("ConPTY")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    home = tmp_path / "mux"  # sem .pink na pasta: a lateral abre sem pergunta de confiança
    home.mkdir()
    write_models(home, fake_provider)
    write_saved(home / ".pink", "en")
    mux = cli.parent.parent / "mux" / "pink.mjs"
    screens = run_tui(mux, home, [(None, "✱ pink"), ("/idioma es", 2.0), ("\r", 4.0)], columns=140, rows=36)  # digita só com a faixa do Pink na tela
    assert "+ new session" in screens[0][0], screens[0][0]
    assert (home / ".pink" / "agent" / "idioma").read_text(encoding="utf-8").strip() == "es", "\n".join(screens[-1][:4])
    assert "+ nueva sesión" in screens[-1][0], screens[-1][0]


def test_criterio_7_a_mesma_decisao_de_confianca_em_pt_e_en(runs: dict) -> None:
    store = {lang: json.loads((runs[lang]["home"] / ".pink" / "agent" / "trust.json").read_text(encoding="utf-8")) for lang in ("pt", "en")}
    assert sorted(store["pt"].values()) == sorted(store["en"].values()) == [True], store


# ============================================================================ pacote e build
# ============================================================================ round 4: sessão externa e seletor da lateral
def claude_session(home: Path, work: Path) -> None:
    """Sessão sintética do Claude Code na casa falsa: ~/.claude/projects/<cwd com não-alfanumérico trocado por ->/<id>.jsonl."""
    import re

    cwd = str(work.resolve())
    folder = home / ".claude" / "projects" / re.sub(r"[^A-Za-z0-9]", "-", cwd)
    folder.mkdir(parents=True, exist_ok=True)
    lines = [
        {"type": "user", "cwd": cwd, "timestamp": "2026-12-01T10:00:00.000Z", "message": {"role": "user", "content": "Pergunta sintetica para Claude"}},
        {"type": "assistant", "cwd": cwd, "timestamp": "2026-12-01T10:00:05.000Z", "message": {"role": "assistant", "content": [{"type": "text", "text": "Resposta sintetica de Claude"}]}},
        {"type": "custom-title", "customTitle": "Conversa sintetica de Claude", "sessionId": "aaaa1111-2222-3333-4444-555566667777"},
    ]
    (folder / "aaaa1111-2222-3333-4444-555566667777.jsonl").write_text("\n".join(json.dumps(line) for line in lines) + "\n", encoding="utf-8")


def test_round4_sessao_externa_claude_abre_com_historico_sem_home(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    """Round 4 (dono): escolher a sessão do Claude no /resume abre em andamento: histórico na tela, sem a home e sem 'Nova sessão iniciada'."""
    if not WINDOWS:
        pytest.skip("ConPTY")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    home = tmp_path / "casa"
    home.mkdir()
    write_models(home, fake_provider)
    (home / "work").mkdir()  # sem .pink: sem pergunta de confiança
    claude_session(home, home / "work")
    # 1.0.54/1.0.55 (18abb05): sessão mexida há menos de IN_USE_MS (2 min) pergunta "Esta sessão está aberta em outro lugar";
    # esta sessão está parada, então a mexida vai para uma hora atrás (o teste não cobre a pergunta)
    for arquivo in (home / ".claude").rglob("*.jsonl"):
        os.utime(arquivo, (time.time() - 3600, time.time() - 3600))
    screens = run_tui(cli, home, [(None, 7.0), ("/resume\r", 4.0), ("\r", 12.0)], extra_env={"PINK_LANG": "pt"}, columns=110, rows=40)
    assert "Conversa sintetica de Claude" in text(screens[1]), text(screens[1])  # listada no /resume
    opened = text(screens[2])
    assert "Pergunta sintetica para Claude" in opened and "Resposta sintetica de Claude" in opened, opened  # histórico na tela
    assert "██████╗" not in opened, opened  # sem a home (a caixa do centro)
    assert "✓ Nova sessão iniciada" not in opened and "New session started" not in opened, opened
    assert any("BUILD ·" in line for line in screens[2][-4:]), screens[2][-4:]  # editor embaixo


def test_round4_nova_sessao_lista_so_as_que_nao_estao_abertas(cli: Path, fake_provider: int, tmp_path: Path) -> None:
    """Round 4 (dono): com uma sessão aberta e outra salva, o '+ nova sessão' lista só a salva; o clique em resume:0 abre a certa."""
    if not WINDOWS:
        pytest.skip("ConPTY")
    sys.path[:0] = [str(Path(__file__).resolve().parent)]
    from f50_tui_probe import run_tui

    def casa(nome: str) -> Path:
        # cada rodada tem a sua casa: a conversa "oi pink" de uma rodada não entra no seletor da outra
        home = tmp_path / nome
        write_models(home, fake_provider)
        (home / ".pink" / "agent" / "settings.json").parent.mkdir(parents=True, exist_ok=True)
        (home / ".pink" / "agent" / "settings.json").write_text(json.dumps({"defaultProvider": "fake", "defaultModel": "ok"}), encoding="utf-8")
        old = home / "antiga"
        old.mkdir()
        (home / "outra").mkdir()
        saved = home / ".pink" / "agent" / "sessions" / "--antiga--" / "2026-11-14T10-00-00-000Z_5f0c2d4e-1111-4222-8333-944455556666.jsonl"
        saved.parent.mkdir(parents=True)
        saved.write_text(
            json.dumps({"type": "session", "version": 3, "id": "5f0c2d4e-1111-4222-8333-944455556666", "timestamp": "2026-11-14T10:00:00.000Z", "cwd": str(old)}) + "\n"
            + json.dumps({"type": "message", "id": "a1b2c3d4", "parentId": None, "timestamp": "2026-11-14T10:00:01.000Z", "message": {"role": "user", "content": [{"type": "text", "text": "conversa antiga"}], "timestamp": 1763114401000}}) + "\n",
            encoding="utf-8",
        )
        future = time.time() + 86400  # no futuro: não conta como aberta (IN_USE_MS)
        os.utime(saved, (future, future))
        return home

    def click(x: int, y: int) -> str:
        return f"\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m"

    right = lambda screen: "\n".join(screen)  # noqa: E731 - sem coluna lateral: a tela inteira
    open_one = [("\r", 5.0), ("oi pink", 1.0), ("\r", 6.0)]  # uma sessão aberta; 6 s: a resposta termina antes do clique
    # a linha do "+" depende da altura do cartão na lateral (1.0.116 mudou a altura): acha na tela antes de clicar
    base = run_tui(cli_mux(cli), casa("base"), [(None, 7.0)] + open_one, extra_env={"PINK_LANG": "pt"}, columns=140, rows=36)[-1]
    # a faixa de abas tem o "+ nova sessão" em qualquer linha e coluna: acha na tela (base 1 no SGR)
    linha_mais, col_mais = next((i + 1, line.index("+ nova sessão") + 1) for i, line in enumerate(base) if "+ nova sessão" in line)
    home_a = casa("a")
    picker = run_tui(cli_mux(cli), home_a, [(None, 7.0)] + open_one + [(click(col_mais, linha_mais), 8.0)], extra_env={"PINK_LANG": "pt"}, columns=140, rows=36)[-1]
    assert "conversa antiga" in right(picker), right(picker)  # a salva aparece
    assert "oi pink" not in right(picker), right(picker)  # a aberta não aparece no seletor
    row, col_titulo = next((i + 1, line.index("conversa antiga") + 1) for i, line in enumerate(picker) if "conversa antiga" in line)  # base 1
    home_b = casa("b")
    opened = run_tui(cli_mux(cli), home_b, [(None, 7.0)] + open_one + [(click(col_mais, linha_mais), 8.0), (click(col_titulo, row), 12.0)], extra_env={"PINK_LANG": "pt"}, columns=140, rows=36)[-1]
    assert "Nova sessão" in right(picker), right(picker)  # título do seletor
    assert "Nova sessão" not in right(opened), right(opened)  # o seletor fechou: o texto abaixo é da conversa, não da lista
    assert "conversa antiga" in right(opened), right(opened)  # o clique em resume:0 abriu a salva


def cli_mux(cli: Path) -> Path:
    return cli.parent.parent / "mux" / "pink.mjs"


def test_criterio_build_1053_e_motor_no_build(package_dir: Path) -> None:
    spec = json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))
    version = spec["package_json"]["set"]["version"]
    assert json.loads((package_dir / "package.json").read_text(encoding="utf-8"))["version"] == version
    assert (package_dir / "extensions" / "pink-i18n-core.mjs").is_file()
    assert (package_dir / "extensions" / "pink-i18n-motor.json").is_file()
    assert "i18n_motor" in (ROOT / "build_pink.py").read_text(encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
