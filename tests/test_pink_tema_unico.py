"""Tema único do mux (1.0.100, rodada de refazer 2026-12-11).

O driver (tests/tema_unico_driver.mjs) executa o texto de main() do mux numa função em modo estrito, sem declarar nenhuma
variável do mux: um identificador não declarado dá ReferenceError. Sem PTY, sem node-pty, sem mux real.
Itens só lidos (checagem de texto, não executados) estão marcados como "leitura".
"""
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "tests" / "tema_unico_driver.mjs"
MUX = ROOT / "mux" / "pink.mjs"
UI = ROOT / "extensions" / "pink-ui.ts"


@pytest.fixture(scope="module")
def out(tmp_path_factory):
    scratch = tmp_path_factory.mktemp("tema")
    env = {k: v for k, v in os.environ.items() if k not in ("PINK_SUBAGENT", "PINK_MUX_CHILD", "PINK_THEME_STATE", "LOCALAPPDATA", "XDG_RUNTIME_DIR")}
    env["PINK_DEPS_DIR"] = env.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")
    run = subprocess.run(["node", str(DRIVER), str(ROOT), str(scratch)], capture_output=True, text=True,
                         encoding="utf-8", timeout=180, check=False, env=env, cwd=str(ROOT))
    assert run.returncode == 0, run.stderr[-1500:]
    return json.loads(run.stdout.strip().splitlines()[-1])


# --- lateral com o escopo real do mux (sem declaração no driver) ---

def test_1_primeira_renderizacao_sem_tema_nao_da_referenceerror(out):
    assert out["render"]["erro"] is None
    assert out["render"]["semTema"] is None


def test_2_render_com_tema_e_sessao_sem_tema_usa_o_ultimo(out):
    assert out["render"]["comTema"] == "Dark"
    assert out["render"]["depoisSemTema"] == "Dark"


def test_3_controle_sem_declaracao_de_lasttheme_da_referenceerror(out):
    # prova que o driver pega o P0 do argus: sem "let lastTheme" no mux, a renderização quebra
    assert out["semDeclaracaoLastTheme"]["erro"] == "ReferenceError"


# --- escolha repetida de system ---

def test_4_system_repetido_gera_revisao_nova(out):
    assert out["systemRepetido"]["revisoes"] == [1, 2]
    assert out["systemRepetido"]["revisaoNoArquivo"] == 2
    assert out["systemRepetido"]["temaNoArquivo"] == "system"


def test_5_sessoes_reaplicam_system_a_cada_escolha(out):
    assert out["systemRepetido"]["aplicouA"] == ["system", "system"]
    assert out["systemRepetido"]["aplicouB"] == ["system", "system"]


# --- retry do rename ---

def test_6_retry_do_rename_nao_sobe_a_revisao(out):
    assert out["retry"]["revAposFalha"] == 1
    assert out["retry"]["revisaoFinal"] == 1
    assert out["retry"]["pendAntes"] == 1
    assert out["retry"]["tentativasDaEscolha"] == 4  # 3 falhas + 1 sucesso
    assert out["retry"]["pendentesFim"] == 0


def test_7_retry_publica_a_revisao_uma_vez(out):
    assert out["retry"]["publicados"] == [{"revision": 1, "theme": "Dark"}]


def test_8_so_o_ultimo_estado_e_publicado(out):
    assert out["ultimoEstado"]["publicados"] == [{"revision": 2, "theme": "B"}]
    assert out["ultimoEstado"]["revisao"] == 2
    assert out["ultimoEstado"]["tema"] == "B"
    assert out["ultimoEstado"]["pendenteDepoisDeA"] == 1
    assert out["ultimoEstado"]["pendentesDepoisDeB"] == 0


# --- diretório privado ---

def test_9_diretorio_sob_localappdata_pink_run(out):
    assert out["dirLocal"]["dentroDeLocal"] is True
    assert out["dirLocal"]["prefixo"] is True
    assert out["dirLocal"]["existe"] is True
    assert out["dirLocal"]["arquivoNoDir"] is True
    assert out["dirLocal"]["arquivoExiste"] is True


def test_10_sem_localappdata_nao_usa_o_tmpdir_e_registra_uma_linha(out):
    # comportamento atual do produto: sem pasta local não há diretório (nada no tmpdir), com uma linha de log
    assert out["dirSemVariavel"]["semDiretorio"] is True
    assert out["dirSemVariavel"]["linhaDeLog"] is True
    assert out["dirSemVariavel"]["naoCriouNoTmp"] is True


def test_11_sem_poder_criar_a_pasta_nao_usa_o_tmpdir(out):
    assert out["dirMkdirFalha"]["semDiretorio"] is True
    assert out["dirMkdirFalha"]["naoCriouNoTmp"] is True


def test_11b_pastas_pink_theme_antigas_sao_recolhidas_e_as_outras_ficam(out):
    assert out["recolhe"]["velhoRemovido"] is True
    assert out["recolhe"]["novoMantido"] is True
    assert out["recolhe"]["outraMantida"] is True


def test_11c_pasta_do_estado_tem_acl_so_do_usuario(out):
    if "naoAplicavel" in out["acl"]:
        pytest.skip("ACL só no Windows")
    assert out["acl"]["usuarioNaAcl"] is True
    assert out["acl"]["herancaRemovida"] is True


def test_11e_publicar_renova_a_data_e_o_recolhimento_de_outro_mux_nao_leva_o_renovado(out):
    assert out["renovacao"]["renovadaNaPublicacao"] is True
    assert out["renovacao"]["mantidoPeloRecolhimento"] is True


def test_11f_renovacao_periodica_fica_so_no_codigo_leitura():
    # leitura: setInterval de 1 h com unref e clearInterval no cleanThemeDir (não cronometrado no driver)
    mux = MUX.read_text(encoding="utf-8")
    assert "setInterval(renovarTema, 3600000)" in mux
    assert "clearInterval(themeKeep)" in mux


def test_11d_nenhum_erro_de_referencia_dentro_do_mux(out):
    assert out["logsDeReferencia"] == 0


def test_12_posix_usa_xdg_runtime_dir(out):
    assert "erro" not in out["xdg"], out["xdg"].get("erro")
    assert out["xdg"]["usaXdg"] is True


def test_13_posix_sem_xdg_cai_no_tmpdir(out):
    assert out["xdgAusente"]["emTmp"] is True


# --- limpeza ---

def test_14_open_falha_sem_sessoes_limpa_antes_do_runplain(out):
    assert out["limpezaPlain"]["retorno"] == "PLAIN"
    assert out["limpezaPlain"]["runPlain"] == 1
    assert out["limpezaPlain"]["dirRemovido"] is True


def test_15_open_falha_com_sessao_nao_limpa(out):
    assert out["limpezaComSessao"]["retorno"] == "CONTINUA"
    assert out["limpezaComSessao"]["dirMantido"] is True


def test_16_rmsync_uma_falha_tenta_de_novo_sem_log(out):
    assert out["rmUmaFalha"]["removido"] is True
    assert out["rmUmaFalha"]["chamadas"] == 2
    assert out["rmUmaFalha"]["logs"] == 0


def test_17_rmsync_duas_falhas_geram_uma_linha_de_log(out):
    assert out["rmDuasFalhas"]["chamadas"] == 2
    assert out["rmDuasFalhas"]["logs"] == 1
    assert "não consegui apagar" in out["rmDuasFalhas"]["linha"]
    assert out["rmDuasFalhas"]["aindaExiste"] is True
    assert out["rmDuasFalhas"]["depoisLimpo"] is True


# --- criação exclusiva do tmp ---

def test_18_tmp_com_wx_nao_grava_pelo_link_e_nao_publica(out):
    assert out["wxSemLink"]["alvoIntacto"] is True
    assert out["wxSemLink"]["naoPublicou"] is True
    assert out["wxSemLink"]["revisaoNaoSobeSo"] is True


def test_19_tmp_com_wx_nao_apaga_arquivo_alheio(out):
    # defeito de produto: o catch de publishTheme faz unlinkSync(tmp) mesmo quando o wx falhou (EEXIST) por arquivo que não é do mux
    assert out["wxSemLink"]["alheioSobreviveu"] is True


# --- nomes e escolhas ---

def test_20_cafe_e_aceito(out):
    assert out["cafe"]["revisao"] == 1
    assert out["cafe"]["tema"] == "Café"
    assert out["cafe"]["noArquivo"] == "Café"
    assert out["osc"]["cafe"] is True


def test_21_limite_de_64_aceito_e_65_recusado(out):
    assert out["osc"]["limite64"] is True
    assert out["osc"]["limite65Recusado"] is True


def test_22_esc_bel_quebra_e_tab_recusados_no_osc(out):
    assert out["osc"]["escRecusado"] is True
    assert out["osc"]["belRecusado"] is True
    assert out["osc"]["lfRecusado"] is True
    assert out["osc"]["tabRecusado"] is True


def test_23_escolha_invalida_nao_sobe_a_revisao(out):
    assert out["osc"]["escolhaRuimNaoSobe"] is True


# --- sem laço ---

def test_24_sucesso_sem_escrita_extra_nem_timer(out):
    assert out["semLaco"]["pendentesAposSucesso"] == 0
    assert out["semLaco"]["escritasExtras"] == 0


def test_25_falha_continua_um_timer_por_vez_e_uma_tentativa_por_disparo(out):
    # 1 da criação + 1 da escolha + 20 disparos = 22: sem laço e sem tentativa dupla
    assert out["falhaContinua"]["pendenteMax"] == 1
    assert out["falhaContinua"]["tentativas"] == 22
    assert out["falhaContinua"]["logs"] <= 1


# --- observador (pink-ui.ts) ---

def test_26_avisos_de_estado_e_de_tema_sao_independentes_e_unicos(out):
    assert out["observador"]["avisosEstado"] == 1
    assert out["observador"]["avisosTotal"] == 2


def test_27_ctx_velho_nao_registra_a_revisao(out):
    assert out["observador"]["aplicouComCtxVelho"] == 0
    assert out["observador"]["aplicouDepois"] == ["Dark"]


def test_28_tema_que_nao_carrega_tenta_a_cada_tick_sem_repetir_o_aviso(out):
    # decisão do desenho: tenta no tick seguinte (2 s); o aviso sai uma vez
    assert out["observador"]["ghostTentativas"] >= 1
    assert out["observador"]["avisosTotal"] == 2


def test_29_arquivo_sumido_nao_lanca(out):
    assert out["observador"]["arquivoSumidoSemErro"] is True


# --- filho antigo e fontes (leitura) ---

def test_30_filho_antigo_sem_pink_theme_state_fica_igual_leitura():
    # leitura: o observador só é iniciado quando a variável existe (install em pink-ui.ts)
    ui = UI.read_text(encoding="utf-8")
    assert re.search(r"stopThemeSync = process\.env\.PINK_THEME_STATE\s*\?\s*startThemeSync", ui)
    assert "process.env.PINK_THEME_STATE" in ui


def test_31_driver_nao_declara_variaveis_do_mux():
    texto = DRIVER.read_text(encoding="utf-8")
    proibidas = r"^\s*(let|const|var)\s+(lastTheme|themeDir|themeStateFile|themeState|themeTimer|themePublished|themeAttempts|themeFailSince|themeWarned|publishTheme|applyThemeChoice|cleanThemeDir)\b"
    assert re.search(proibidas, texto, re.M) is None


def test_32_finish_e_saida_sem_sessao_limpam_o_diretorio_leitura():
    mux = MUX.read_text(encoding="utf-8")
    assert mux.count("cleanThemeDir();") >= 2


def test_33_observador_aplica_system_pelo_nome_leitura():
    ui = UI.read_text(encoding="utf-8")
    assert re.search(r'if \(name === "system"\) return c\.ui\.setTheme\(name\)', ui)


def test_34_fim_de_linha_sem_reescrita_total():
    # mux/pink.mjs em LF (sem CR); pink-ui.ts com CRLF em todas as linhas (leitura de bytes)
    mux = MUX.read_bytes()
    ui = UI.read_bytes()
    assert b"\r\n" not in mux
    assert ui.count(b"\n") == ui.count(b"\r\n")


@pytest.mark.skip(reason="não executado: criar link simbólico no Windows exige privilégio (EPERM); o teste de hard link cobre o caso")
def test_35_symlink_no_tmp_nao_e_seguido():
    pass
