"""Permissões do Pink com regex e regra por parâmetro (extensions/pink-permissions.ts, item 7).
Driver: tests/permissoes_parametro_driver.mjs (regras em permissions.json numa pasta temporária; pink e ctx falsos).

Cenários (Gherkin):

Funcionalidade: regex em bash

  Cenário: deny por regex bloqueia git push e git reset, inclusive num trecho encadeado
  Cenário: ask por regex sem tela recusa; com tela, "uma vez" passa e "negar" bloqueia
  Cenário: allow por regex com vários trechos libera só se todos casarem e não houver $( ) nem crase
  Cenário: allow largo libera também o padrão destrutivo (comportamento documentado)
  Cenário: flags da regex valem (i)
  Cenário: regex inválida torna a regra inválida; sem tela tudo recusa com o motivo; com tela avisa e segue

Funcionalidade: regra por parâmetro em ferramenta que não é shell

  Cenário: deny mcp__thoth__board_move(status=concluido*) bloqueia o valor e não bloqueia outro valor nem campo ausente
  Cenário: ask web_fetch(url=/evil\.com/) com regex sobre o campo
  Cenário: allow por parâmetro casa só com o campo e o valor (matches direto)
  Cenário: objeto vira JSON antes da comparação

Funcionalidade: modo "all"

  Cenário: com "permitir tudo", só as regras deny escritas pela pessoa bloqueiam, inclusive por parâmetro e regex

Funcionalidade: regressão das regras glob

  Cenário: deny, ask, allow e leitura de arquivo com glob continuam como antes

Funcionalidade: pontos de atenção

  Cenário (bug): regra por parâmetro em bash (bash(command=...)) é aceita e nunca casa; o deny não bloqueia nada e não avisa
  Cenário (risco): deny de prefixo não pega opção do git antes do subcomando (git -C dir push)
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("permissoes_parametro_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    base = tmp_path_factory.mktemp("perm")
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


def blocked(value) -> bool:
    return isinstance(value, str) and value != ""


def is_allow(res) -> bool:
    return res is None


# regex em bash
def test_deny_regex_bloqueia_push_e_reset(obs):
    assert "regra deny bash(/^git (push|reset)/)" in obs["p1_push"]
    assert obs["p1_status"] in (None, "")
    assert "regra deny" in obs["p1_chained"]


def test_ask_regex_sem_tela_recusa_com_motivo(obs):
    assert "não há tela" in obs["p2_no_ui"]
    assert obs["p2_asked"] == 1


def test_ask_regex_com_tela(obs):
    assert obs["p2_ui_once"] is None
    assert "negou" in obs["p2_ui_deny"]


def test_allow_regex_vários_trechos_todos_casam(obs):
    assert is_allow(obs["p3_all_segments_ok"])


def test_allow_regex_um_trecho_fora_nao_libera(obs):
    # git push --force não casa a regra de allow: o padrão de push forçado pede confirmação
    assert "push forçado" in obs["p3_one_segment_outside"]


def test_allow_regex_nao_libera_com_substituicao(obs):
    assert "apaga pastas inteiras" in obs["p3_subst"]


def test_sem_allow_o_padrao_ainda_pede(obs):
    assert "push forçado" in obs["p3_default_still_asks_when_no_allow"]


def test_allow_largo_libera_padrao_como_documentado(obs):
    # documentado no cabeçalho: "um allow que casa libera também o padrão"
    assert is_allow(obs["p3_broad_allow_releases_default"])


def test_flag_i_da_regex(obs):
    assert "regra deny bash(/^GIT PUSH/i)" in obs["p10_flag_i"]


def test_regex_invalida_e_regra_invalida(obs):
    assert obs["p11_errors"] == 1
    assert "Permissões do Pink com erro" in obs["p11_no_ui_blocks_all"]
    assert "regra inválida" in obs["p11_no_ui_blocks_all"]


def test_regex_invalida_com_tela_avisa_e_segue(obs):
    assert is_allow(obs["p11_with_ui_ls"])
    assert "regra deny bash(curl*)" in obs["p11_with_ui_curl_still_denied"]


def test_regex_invalida_em_parametro_conta_como_erro(obs):
    assert obs["p11_param_invalid_errors"] == 1


# regra por parâmetro
def test_param_deny_bloqueia_valor_e_nao_outro(obs):
    assert "regra deny mcp__thoth__board_move(status=concluido*)" in obs["p4_match"]
    assert is_allow(obs["p4_other_value"])
    assert "regra deny" in obs["p4_exact"]


def test_param_campo_ausente_nao_casa(obs):
    assert is_allow(obs["p4_field_absent"])


def test_param_ask_regex_no_campo(obs):
    assert "regra ask web_fetch(url=/evil" in obs["p5_no_ui_evil"]
    assert is_allow(obs["p5_ok"])
    assert is_allow(obs["p5_no_field"])


def test_param_allow_so_com_campo_e_valor(obs):
    assert obs["p6_allow_match"] is True
    assert obs["p6_allow_other"] is False
    assert obs["p6_allow_absent"] is False


def test_param_objeto_vira_json(obs):
    assert "regra deny mcp__x(opts=/foo/)" in obs["p7_object_match"]
    assert is_allow(obs["p7_object_other"])


# modo all
def test_modo_all_so_bloqueia_deny_escrito(obs):
    assert "regra deny mcp__thoth__board_move(status=concluido*)" in obs["p8_param_deny"]
    assert is_allow(obs["p8_param_other"])
    assert "regra deny bash(/^git push/)" in obs["p8_regex_deny"]
    # o padrão destrutivo (rm -r) não pede no modo all
    assert is_allow(obs["p8_default_ask_off"])


# regressão glob
def test_regressao_glob(obs):
    assert "regra deny bash(curl*)" in obs["p9_deny_glob"]
    assert "regra deny read(.env*)" in obs["p9_deny_read"]
    assert is_allow(obs["p9_read_ok"])
    assert "regra ask bash(git push*)" in obs["p9_ask_glob_no_ui"]
    assert is_allow(obs["p9_allow_glob"])
    # allow glob não libera rm -r encadeado: o padrão volta a pedir
    assert "apaga pastas inteiras" in obs["p9_allow_with_destructive"]


# pontos de atenção (corrigidos pelo cloud: bash(command=padrão) vale como bash(padrão); segments() normaliza git -C)
def test_regra_parametro_em_bash_vale_como_padrao_do_comando(obs):
    assert obs["p12_load_errors"] == 0
    assert blocked(obs["p12_blocked_rm"])


def test_git_c_dir_push_casa_o_prefixo_do_push(obs):
    assert blocked(obs["p13_git_c_push"])


def test_deny_glob_git_push_pega_git_c(obs):
    assert "regra deny bash(git push*)" in obs["p14_glob_deny_git_c_push"]
    assert "regra deny bash(git push*)" in obs["p14_glob_deny_plain_push"]
    assert is_allow(obs["p14_glob_deny_status"])


def test_padrao_push_forcado_segue_igual_com_git_c(obs):
    assert "push forçado" in obs["p14_default_force_c"]
    assert "push forçado" in obs["p14_default_force"]
    assert is_allow(obs["p14_default_plain_push"])
