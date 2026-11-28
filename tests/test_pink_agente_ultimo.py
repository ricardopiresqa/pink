# ruff: noqa: E501
"""Card 1dfwh7kh39v (pink-model-agente-ultimo-2026-11-28): o /agente lembra o último agente e o /model mostra os modelos dele.

Um driver de node importa a extensão pink-agente.ts do pacote construído e roda com agente falso, ctx e ui falsos (sem
janela). A pasta do Pink vem por PINK_CODING_AGENT_DIR apontando para uma pasta temporária. Não roda agente de verdade.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import PATCHED, built, package_dir  # noqa: E402, F401 - fixtures do pacote construido

DRIVER = r"""
const [url, dir] = process.argv.slice(1);
process.env.PINK_CODING_AGENT_DIR = dir;
const mod = await import(url);
const fs = await import("node:fs");
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const out = {};
const agents = [{ name: "claude" }, { name: "codex" }];
const models = async (agent) =>
  agent.name === "codex"
    ? [{ id: "gpt-5", label: "GPT-5", current: true }, { id: "gpt-mini", label: "GPT mini", efforts: ["low", "high"], effort: "low" }]
    : [{ id: "opus", label: "opus" }];
const file = mod.lastFile(dir);
const has = () => fs.existsSync(file);
const saved = () => JSON.parse(fs.readFileSync(file, "utf8"));

// um Pink novo: pi falso, ctx com ui falsa; a sessão (getBranch) pode trazer entradas anteriores
function boot(entries = []) {
  const commands = {}, handlers = {}, runs = [], sent = [], status = [], notes = [], selects = [];
  let answer = null;
  const pi = { registerCommand: (n, s) => (commands[n] = s), on: (e, f) => (handlers[e] = f), sendMessage: (m) => sent.push(m), registerMessageRenderer() {} };
  const ui = {
    notify: (text, level) => notes.push({ text, level }),
    setStatus: (k, v) => status.push(v ?? null),
    setWidget() {},
    select: async (title, options) => {
      selects.push([title, options]);
      return answer ? answer(options) : undefined;
    },
    confirm: async () => true,
  };
  const run = async (agent, text, cwd, signal, result, emit, start, ask, resume) => {
    runs.push({ agent: agent.name, model: agent.model ?? null, effort: agent.effort ?? null, text, resumeId: resume?.id ?? null });
    resume.id = resume.id ?? "sess-nova";
    result.messages.push({ content: [{ type: "text", text: `ok ${text}` }] });
    result.stopReason = "stop";
    emit();
  };
  // load rejeitado e bridge falsa: não sobe a TUI nem o pipe da tela
  mod.default(pi, () => agents, run, models, () => ({}), () => Promise.reject(new Error("sem tui")), () => ({ pipe: "x", key: "k", close() {} }), undefined);
  const ctx = { hasUI: true, mode: "tui", cwd: "C:\\proj", ui, sessionManager: { getBranch: () => entries } };
  return { commands, handlers, runs, sent, status, notes, selects, ctx, setAnswer: (f) => (answer = f), pi };
}

// reinicia tudo: globais de um Pink anterior não podem sobrar
globalThis.__pinkExternalAgent = undefined;

// ---- criterio 1: com o codex ligado, o hook devolve true e o primeiro item volta ao menu do Pink
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5", b.ctx);
  let pinkMenu = false;
  b.setAnswer((options) => options[0]);
  out.c1Return = globalThis.__pinkAgentModelMenu(undefined, () => (pinkMenu = true));
  await tick();
  const [title, options] = b.selects.at(-1);
  out.c1 = { title, options, pinkMenuCalled: pinkMenu };
}

// ---- criterio 3: a busca filtra a lista (o menu sem escolha fecha com undefined)
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5", b.ctx);
  b.setAnswer(() => undefined);
  globalThis.__pinkAgentModelMenu("mini", () => undefined);
  await tick();
  out.c3 = b.selects.at(-1)[1];
  globalThis.__pinkAgentModelMenu("nada-parecido-xyz", () => undefined);
  await tick();
  out.c3NoMatch = b.selects.at(-1)[1];
}

// ---- criterio 2: escolher um modelo (com esforço) reativa o agente e retoma a mesma sessão
{
  const b = boot([{ type: "custom_message", customType: "pink-agente", details: { agent: "codex", session: "thr-antiga" } }]);
  await b.commands.agente.handler("codex gpt-5", b.ctx);
  const picks = ["GPT mini — gpt-mini", "high"];
  b.setAnswer((options) => {
    const want = picks.shift(); // uma escolha por menu, na ordem: modelo, depois esforço
    return options.find((o) => o === want);
  });
  globalThis.__pinkAgentModelMenu(undefined, () => undefined);
  await tick(60);
  await b.handlers.input({ text: "oi", source: "interactive" }, b.ctx);
  await tick();
  out.c2 = { run: b.runs.at(-1), status: b.status.at(-1) };
}

// ---- criterio 4: sem agente ligado, o hook devolve false e não abre menu
{
  const b = boot();
  let pinkMenu = false;
  b.setAnswer(() => undefined);
  out.c4Return = globalThis.__pinkAgentModelMenu(undefined, () => (pinkMenu = true));
  await tick();
  out.c4 = { selects: b.selects.length, pinkMenuCalled: pinkMenu };
}

// ---- criterio 5a: /agente codex gpt-5 high grava agente-ultimo.json
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5 high", b.ctx);
  out.c5a = { has: has(), saved: has() ? saved() : null };
  await b.commands.agente.handler("off", b.ctx); // o off apaga; o próximo teste parte de um arquivo novo
  out.c5aAfterOff = has();
  await b.commands.agente.handler("codex gpt-5 high", b.ctx);
}

// abre um Pink novo com o evento de session_start dado; diz se o agente foi restaurado (aviso "Voltou ao último usado")
const reopen = async (ctx, event = { reason: "startup" }, entries = []) => {
  const b = boot(entries);
  const c = { ...b.ctx, ...ctx };
  await b.handlers.session_start(event, c);
  await tick();
  const restored = b.notes.some((n) => n.text.includes("Voltou ao último usado"));
  const run = restored ? (await b.handlers.input({ text: "oi", source: "interactive" }, c), await tick(), b.runs.at(-1)) : null;
  return { restored, run: run ?? null };
};

// ---- criterio 5b: com o arquivo, hasUI, modo tui, startup: restaura o codex com gpt-5/high
{
  const r = await reopen({});
  out.c5b = { restored: r.restored, run: r.run, notice: null };
}

// ---- criterio 5c: sem hasUI não restaura (pink -p)
out.c5c = await reopen({ hasUI: false });

// ---- restauração só no startup/reload, no modo tui, sem --model na linha de comando, e com o arquivo válido
out.c5d = await reopen({}, { reason: "new" }); // /new
out.c5e = await reopen({ mode: "rpc" }); // RPC
out.c5f = await reopen({ mode: "print" }); // modo de impressão
out.c5g = await reopen({}, { reason: "reload" }); // reload vale
process.argv.push("--model", "gpt-5");
out.c5h = await reopen({}); // --model na linha de comando é escolha explícita
process.argv.splice(process.argv.indexOf("--model"), 2);
{
  // arquivo corrompido (modelo com espaço, esforço em maiúsculas): readLast recusa e nada é restaurado
  fs.writeFileSync(file, JSON.stringify({ agent: "codex", model: "x y!" }));
  const bad1 = await reopen({});
  fs.writeFileSync(file, JSON.stringify({ agent: "codex", model: "gpt-5", effort: "HIGH" }));
  const bad2 = await reopen({});
  out.c5i = { badModel: bad1.restored, badEffort: bad2.restored };
  fs.writeFileSync(file, JSON.stringify({ agent: "codex", model: "gpt-5", effort: "high" }));
}

// ---- hook com catch: se o menu do Pink falhar, o aviso aparece e nada quebra
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5", b.ctx);
  b.setAnswer((options) => options[0]);
  const result = globalThis.__pinkAgentModelMenu(undefined, () => {
    throw new Error("boom");
  });
  await tick();
  out.c7catch = { result, last: b.notes.at(-1) ?? null };
}

// ---- criterio 6a: model_select com source diferente de restore apaga o arquivo e desliga o agente
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5 high", b.ctx);
  await b.handlers.model_select({ source: "restore", model: { provider: "x", id: "y" } }, b.ctx);
  const afterRestore = has();
  await b.handlers.model_select({ source: "set", model: { provider: "x", id: "y" } }, b.ctx);
  const inputAfter = (await b.handlers.input({ text: "oi", source: "interactive" }, b.ctx))?.action ?? null;
  out.c6a = { afterRestore, afterSet: has(), inputAfter };
}

// ---- criterio 6b: /agente off apaga o arquivo
{
  const b = boot();
  await b.commands.agente.handler("codex gpt-5 high", b.ctx);
  const before = has();
  await b.commands.agente.handler("off", b.ctx);
  out.c6b = { before, after: has() };
}

// ---- criterio 8 (parte de dentro): a pasta do Pink do teste é a temporária passada pela env
out.envDir = process.env.PINK_CODING_AGENT_DIR;
console.log(JSON.stringify(out));
"""


def _pink_home_state() -> dict:
    """Topo de ~/.pink e a pasta agent/ (nomes, tamanhos e datas). Sem recursão: o perfil do navegador é grande."""
    home = Path(os.path.expanduser("~")) / ".pink"
    if not home.exists():
        return {"exists": False}
    top = sorted((p.name, p.stat().st_mtime_ns) for p in home.iterdir())
    agent = home / "agent"
    agent_items = sorted((p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in agent.iterdir()) if agent.is_dir() else None
    return {"exists": True, "top": top, "agent": agent_items}


@pytest.fixture(scope="module", autouse=True)
def real_pink_before() -> dict:
    return _pink_home_state()


@pytest.fixture(scope="module")
def agente(package_dir: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    url = (package_dir / "extensions" / "pink-agente.ts").as_uri()
    pink_dir = tmp_path_factory.mktemp("pink-agent-dir")
    done = subprocess.run(["node", "--input-type=module", "-e", DRIVER, url, str(pink_dir)], capture_output=True, text=True, encoding="utf-8", timeout=180, check=False)
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# ---- criterio 1
def test_com_agente_ligado_o_hook_devolve_true_e_mostra_os_modelos_com_o_item_do_pink_primeiro(agente: dict) -> None:
    assert agente["c1Return"] is True
    title, options = agente["c1"]["title"], agente["c1"]["options"]
    assert title == "Modelo do codex"
    assert options[0].startswith("Modelos do Pink (desliga o codex)")
    assert "GPT-5 — gpt-5" in options and "GPT mini — gpt-mini" in options
    assert agente["c1"]["pinkMenuCalled"] is True  # o item escolhido (primeiro) chama o menu do Pink


# ---- criterio 2
def test_escolher_modelo_reativa_o_agente_com_esse_modelo_e_retoma_a_sessao(agente: dict) -> None:
    run = agente["c2"]["run"]
    assert run["agent"] == "codex" and run["model"] == "gpt-mini" and run["effort"] == "high"
    assert run["resumeId"] == "thr-antiga"  # mesma sessão do Pink + mesmo agente


# ---- criterio 3
def test_a_busca_filtra_a_lista_de_modelos(agente: dict) -> None:
    options = agente["c3"]
    assert "GPT mini — gpt-mini" in options
    assert "GPT-5 — gpt-5" not in options
    assert options[0].startswith("Modelos do Pink")  # o item do Pink continua no topo
    # shortcut de borda: busca sem nenhuma correspondência mostra a lista toda (comportamento atual de chooseModel)
    assert "GPT-5 — gpt-5" in agente["c3NoMatch"]


# ---- criterio 4
def test_sem_agente_ligado_o_hook_devolve_false_e_nao_abre_menu(agente: dict) -> None:
    assert agente["c4Return"] is False
    assert agente["c4"] == {"selects": 0, "pinkMenuCalled": False}


# ---- criterio 5
def test_activate_grava_agente_ultimo_json_com_agente_modelo_e_esforco(agente: dict) -> None:
    assert agente["c5a"]["has"] is True
    assert agente["c5a"]["saved"] == {"agent": "codex", "model": "gpt-5", "effort": "high"}


def test_off_apaga_agente_ultimo_json_antes_do_proximo_teste(agente: dict) -> None:
    assert agente["c5aAfterOff"] is False


def test_session_start_com_arquivo_e_hasUI_restaura_o_agente(agente: dict) -> None:
    run = agente["c5b"]["run"]
    assert agente["c5b"]["restored"] is True
    assert run["agent"] == "codex" and run["model"] == "gpt-5" and run["effort"] == "high"


def test_session_start_sem_hasUI_nao_restaura(agente: dict) -> None:
    assert agente["c5c"] == {"restored": False, "run": None}


def test_nao_restaura_em_new_rpc_ou_print_e_com_model_na_linha_de_comando(agente: dict) -> None:
    assert agente["c5d"] == {"restored": False, "run": None}  # /new
    assert agente["c5e"] == {"restored": False, "run": None}  # mode rpc
    assert agente["c5f"] == {"restored": False, "run": None}  # mode print
    assert agente["c5h"] == {"restored": False, "run": None}  # --model explícito


def test_restaura_no_reload(agente: dict) -> None:
    assert agente["c5g"]["restored"] is True


def test_arquivo_invalido_nao_restaura(agente: dict) -> None:
    assert agente["c5i"] == {"badModel": False, "badEffort": False}


def test_hook_com_catch_avisa_se_o_menu_do_pink_falhar(agente: dict) -> None:
    assert agente["c7catch"]["result"] is True
    assert "Não deu para trocar o modelo: boom" in agente["c7catch"]["last"]["text"]


# ---- criterio 6
def test_model_select_fora_de_restore_apaga_o_arquivo_e_desliga_o_agente(agente: dict) -> None:
    assert agente["c6a"]["afterRestore"] is True  # restore não mexe no arquivo
    assert agente["c6a"]["afterSet"] is False
    assert agente["c6a"]["inputAfter"] == "continue"  # agente desligado: a mensagem volta ao Pink


def test_agente_off_apaga_o_arquivo(agente: dict) -> None:
    assert agente["c6b"] == {"before": True, "after": False}


# ---- criterio 7
def test_os_patches_estao_na_especificacao_e_agent_session_saiu(package_dir: Path) -> None:
    from test_f50 import REBRAND

    ids = {item["id"] for item in REBRAND["replacements"]}
    assert "remember-last-model-module" not in ids  # o padrão agora é a escolha da pessoa, não o agent-session
    chunk, mode = "dist/bundle/chunks/chunk-MM3LKT73.js", "dist/modes/interactive/interactive-mode.js"
    for patch_id in ("model-menu-agent", "model-command-agent", "remember-model-selector", "remember-model-command", "remember-model-cycle"):
        assert PATCHED[patch_id] == chunk, patch_id
    for patch_id in ("model-menu-agent-module", "model-command-agent-module", "remember-model-selector-module", "remember-model-command-module", "remember-model-cycle-module"):
        assert PATCHED[patch_id] == mode, patch_id


def test_o_bundle_que_roda_e_o_interactive_mode_levam_o_hook_e_o_padrao(package_dir: Path) -> None:
    chunk = (package_dir / "dist" / "bundle" / "chunks" / "chunk-MM3LKT73.js").read_text(encoding="utf-8")
    assert chunk.count("if(!pinkOwn&&globalThis.__pinkAgentModelMenu?.(initialSearchInput,()=>this.showModelSelector(initialSearchInput,!0)))return;") == 1
    assert chunk.count("handleModelCommand(searchTerm){if(searchTerm&&globalThis.__pinkAgentModelMenu?.(searchTerm,()=>this.showModelSelector(searchTerm,!0)))return;") == 1
    assert chunk.count("await this.session.setModel(model,{persist:persist||!!globalThis.__pinkRememberModel}),") == 1
    assert chunk.count("await this.session.setModel(model,{persist:!!globalThis.__pinkRememberModel}),") == 1
    assert chunk.count("await this.session.cycleModel(direction,{persist:!!globalThis.__pinkRememberModel});") == 1
    mode = (package_dir / "dist" / "modes" / "interactive" / "interactive-mode.js").read_text(encoding="utf-8")
    assert mode.count("globalThis.__pinkAgentModelMenu?.(") == 2
    assert mode.count("await this.session.setModel(model, { persist: persist || !!globalThis.__pinkRememberModel }); // Pink") == 1
    assert mode.count("await this.session.setModel(model, { persist: !!globalThis.__pinkRememberModel });") == 1
    assert mode.count("await this.session.cycleModel(direction, { persist: !!globalThis.__pinkRememberModel });") == 1


def test_agent_session_ficou_intocado(package_dir: Path) -> None:
    session = (package_dir / "dist" / "core" / "agent-session.js").read_text(encoding="utf-8")
    assert "__pinkRememberModel" not in session and "__pinkAgentModelMenu" not in session


# ---- criterio 8
def test_o_teste_usa_a_pasta_temporaria_do_pink_e_nao_a_real(agente: dict) -> None:
    pasta = os.path.normcase(os.path.abspath(agente["envDir"]))
    real = os.path.normcase(os.path.abspath(os.path.join(os.path.expanduser("~"), ".pink", "agent")))
    assert pasta != real and not pasta.startswith(os.path.normcase(os.path.join(os.path.expanduser("~"), ".pink")))


def test_nenhum_teste_gravou_no_pink_real(real_pink_before: dict) -> None:
    assert _pink_home_state() == real_pink_before
