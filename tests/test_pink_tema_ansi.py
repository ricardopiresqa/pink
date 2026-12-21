"""Paleta da lateral e do seletor no ANSI cru (1.0.98): tema da sessão ativa, cores fixas e o aviso de tema.

Driver: tests/tema_ansi_driver.mjs. Sem PTY: o stdout é falso, com isTTY só para capturar o que pink-ui.ts escreve.
Não coberto por execução: a divisória "│" e a barra de confirmação de main() (mux/pink.mjs, linhas ~889-891) e a reabertura
após queda (surface(fresh), linha ~1013): são leitura de código. A troca da sessão ativa é verificada só como "a lateral segue a
palette que recebe"; quem escolhe a palette é main() (sessions[active]).
"""
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "tema_ansi_driver.mjs"


def _run(modo: str | None = None) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD")}
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    args = ["node", "--no-deprecation", str(DRIVER), str(ROOT)] + ([modo] if modo else [])
    run = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", timeout=120, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads([item for item in run.stdout.splitlines() if item.startswith("{")][-1])


@pytest.fixture(scope="module")
def obs() -> dict:
    return _run()


def test_sem_tema_a_lateral_usa_a_rosa_de_sempre(obs: dict) -> None:
    assert obs["semTemaRosa"] is True


def test_com_tema_a_lateral_pinta_com_as_cores_do_tema_e_o_ativo_com_o_fundo_certo(obs: dict) -> None:
    assert obs["temaVerdeCor"] is True and obs["temaSemRosa"] is True
    assert obs["barraAtivaComTema"] is True  # o ▌ da sessão ativa: cor e fundo do tema
    assert obs["novaSessaoComTema"] is True  # "+ nova sessão" na cor do tema


def test_trocar_a_palette_da_sessao_ativa_muda_a_cor_que_a_lateral_pinta(obs: dict) -> None:
    assert obs["trocaPaleta"] is True


def test_done_bg_e_vermelhos_ficam_fixos_com_qualquer_tema(obs: dict) -> None:
    assert obs["doneFixo"] is True  # o pisca de "terminou" é âmbar sempre
    assert obs["errosFixos"] is True  # o erro do seletor é vermelho sempre


def test_confirmacao_da_lateral_usa_a_cor_do_tema(obs: dict) -> None:
    assert obs["confirmacaoComTema"] is True


def test_seletor_de_pasta_usa_a_cor_do_tema_e_o_rosa_sem_tema(obs: dict) -> None:
    assert obs["seletorTema"] is True and obs["seletorPadrao"] is True


def test_b7_appearance_light_vira_light_e_a_base_da_mistura_e_preta(obs: dict) -> None:
    assert obs["lightMinusculo"] is True
    assert obs["lightCardBg"] is True  # 48;2;30;28;35: mistura com preto
    assert obs["darkCardBg"] is True  # tema escuro segue misturando com branco


def test_markseen_nao_grava_seenstate_e_so_tira_o_destaque(obs: dict) -> None:
    assert obs["semSeenState"] is True


def test_a3_ctx_velho_nao_envia_o_tema(obs: dict) -> None:
    assert "installErro" not in obs, obs.get("installErro")  # a instalação roda; o que muda é só o envio
    assert obs["ctxVelhoNaoEnvia"] is True


def test_a3_controle_com_ctx_vivo_envia_o_tema_para_o_teste_nao_passar_por_vazio() -> None:
    assert _run("controle")["controleEnvia"] is True


def test_accent_ansi_e_enviado_com_indice_e_truecolor_sem_indice(tmp_path):
    """Dado um accent ANSI ou RGB; quando a sessão inicia; então o sinal preserva índice e cor."""
    script = r"""
import { pathToFileURL } from 'node:url';
const ui = await import(pathToFileURL(process.argv[1]).href);
const mux = await import(pathToFileURL(process.argv[2]).href);
const colors = ['\x1b[35m', '\x1b[95m', '\x1b[38;5;200m', '\x1b[38;2;34;170;68m'];
let accent = colors[0];
const theme = {appearance: 'dark', getFgAnsi: name => name === 'accent' ? accent : '', getBgAnsi: () => ''};
const handlers = {};
const pink = new Proxy({on: (event, fn) => ((handlers[event] ??= []).push(fn)), exec: async () => ({stdout: ''})},
                       {get: (obj, key) => key in obj ? obj[key] : () => undefined});
const ctx = {cwd: process.cwd(), hasUI: false, ui: new Proxy({theme}, {get: (obj, key) => key in obj ? obj[key] : () => undefined})};
const captured = [], original = process.stdout.write, tty = process.stdout.isTTY;
process.env.PINK_MUX_CHILD = '1';
process.stdout.write = text => (captured.push(String(text)), true);
Object.defineProperty(process.stdout, 'isTTY', {value: true, configurable: true});
ui.install(pink, ctx, {CustomEditor: class {}, SessionManager: class {}, version: 'test'});
for (accent of colors) {
  for (const fn of handlers.session_start ?? []) await fn({}, ctx);
  await new Promise(resolve => setTimeout(resolve, 250));
}
process.stdout.write = original;
Object.defineProperty(process.stdout, 'isTTY', {value: tty, configurable: true});
const signals = captured.flatMap(text => [...text.matchAll(/\x1b\]9;(pink-theme=[^\x07]*)\x07/g)].map(m => m[1]));
console.log(JSON.stringify(signals.map(signal => {const t = mux.themeSignal(signal); return [t.accent, t.index ?? null, mux.sidebarPalette(t).pink]})));
"""
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD")}
    env.setdefault("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    run = subprocess.run(["node", "--no-deprecation", "--input-type=module", "-e", script,
                          str(ROOT / "extensions" / "pink-ui.ts"), str(ROOT / "mux" / "pink.mjs")],
                         cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8", timeout=30, check=True)
    assert json.loads(run.stdout) == [
        ["bc3fbc", 5, "35"], ["d670d6", 13, "95"], ["ff00d7", 200, "38;5;200"],
        ["22aa44", None, "38;2;34;170;68"],
    ]
