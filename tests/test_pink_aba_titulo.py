"""Título da aba do terminal (mux/pink.mjs, tabTitle/tabBusy): o círculo da lateral gira enquanto trabalha, ✳️ quando termina
e a pessoa ainda não voltou; a aba volta ao nome do shell ao sair. Driver: tests/aba_titulo_driver.mjs (funções exportadas);
o render e o onInput são internos ao mux, então a fiação deles é conferida no código-fonte.

Cenários (Gherkin):

Funcionalidade: giro com sessão trabalhando

  Cenário: trabalhando gira o círculo com os mesmos glifos da lateral, a cada frame, e volta ao início no sétimo
    Dado uma sessão trabalhando
    Quando o título é montado nos frames 0 a 7
    Então o glifo é ◜◠◝◞◡◟ e igual ao ícone da lateral no mesmo frame

  Cenário: parado não tem círculo
  Cenário: sessão encerrada não conta, mesmo com working ligado
  Cenário: subagentes, jobs e programa em trabalho contam; encerrada com subagente não
  Cenário: pasta com caracteres de controle sai limpa (ESC, BEL, NUL, DEL, C1)

Funcionalidade: ✳️ de terminou

  Cenário: com trabalho, done=true continua mostrando o círculo e não o ✳️
  Cenário: sem trabalho e done=true, o título é "✳️ Pink - <pasta>"
  Cenário: sem done, o padrão é "Pink - <pasta>"
  Cenário: tabBusy segue a mesma regra do círculo (encerrada e vazio não contam)
  Cenário: transição ocupado→parado liga o ✳️, voltar a trabalhar desliga, qualquer entrada (onInput) desliga e redesenha
  Cenário: fechar ou cair trabalhando não liga o ✳️; só terminar viva liga
  Cenário: o relógio do giro ignora sessão encerrada

Funcionalidade: escrita do título

  Cenário: o render só escreve o OSC quando o título muda (lastTab)
  Cenário: ao sair (finish e process exit) escreve o título vazio, que devolve a aba ao nome do shell
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"
DRIVER = Path(__file__).with_name("aba_titulo_driver.mjs")
SPIN = ["◜", "◠", "◝", "◞", "◡", "◟"]


@pytest.fixture(scope="module")
def obs():
    node = shutil.which("node")
    if not node:
        pytest.skip("node não instalado")
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8",
                          timeout=120, check=False, stdin=subprocess.DEVNULL, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


@pytest.fixture(scope="module")
def source() -> str:
    return MUX.read_text(encoding="utf-8")


# giro
def test_trabalhando_gira_com_os_glifos_da_lateral(obs):
    assert obs["spin"] == SPIN + ["◜", "◠"]
    assert obs["spin_same_as_sidebar"] is True
    assert obs["busy_title_frame0"] == "◜ Pink - projeto"


def test_frame_fora_de_faixa_volta_ao_inicio(obs):
    assert obs["frame_wraps"] is True


def test_parado_sem_circulo(obs):
    assert obs["idle_title"] == "Pink - projeto"
    assert obs["empty_sessions_title"] == "Pink - projeto"


def test_sessao_encerrada_nao_conta(obs):
    assert obs["exited_working_title"] == "Pink - projeto"
    assert obs["exited_mixed_title"] == "Pink - projeto"
    assert obs["exited_and_busy_title"] == "◜"


def test_subagentes_e_jobs_contam(obs):
    assert obs["subagents_glyph"] == "◜"
    assert obs["jobs_glyph"] == "◜"
    assert obs["program_working_glyph"] == "◜"


def test_encerrada_com_subagente_ou_job_nao_conta(obs):
    assert obs["exited_subagents_title"] == "Pink - projeto"
    assert obs["exited_jobs_title"] == "Pink - projeto"


def test_pasta_com_controle_sai_limpa(obs):
    assert obs["dirty_title"] == "Pink - pa]0;evilstaX"
    assert obs["dirty_has_control"] is False
    assert obs["dirty_has_esc_or_bel"] is False
    assert obs["newline_folder_has_control"] is False


# ✳️ de terminou
def test_done_com_trabalho_continua_com_circulo(obs):
    assert obs["done_busy_glyph"] == "◜"
    assert obs["done_busy_has_check"] is False


def test_done_sem_trabalho_mostra_check(obs):
    assert obs["done_idle_title"] == "✳️ Pink - projeto"
    assert obs["done_exited_only_title"] == "✳️ Pink - projeto"


def test_padrao_sem_check(obs):
    assert obs["default_idle_title"] == "Pink - projeto"


def test_tabbusy_mesma_regra_do_circulo(obs):
    assert obs["tabBusy_busy"] is True
    assert obs["tabBusy_subagents"] is True
    assert obs["tabBusy_idle"] is False
    assert obs["tabBusy_exited"] is False
    assert obs["tabBusy_empty"] is False


def test_transicoes_do_done_na_render(source):
    # ocupado→parado liga (só se uma sessão que trabalhava terminou viva); voltar a trabalhar desliga
    assert "const workingNow = sessions.filter((session) => !session.exited && isWorking(session));" in source
    assert "if (workingNow.length) tabDone = false;" in source
    assert "else if (tabWasWorking.some((session) => !session.exited && sessions.includes(session))) tabDone = true;" in source
    assert "tabWasWorking = workingNow;" in source
    assert "const tab = tabTitle(sessions, frame, folder, tabDone);" in source


def test_needsclock_ignora_sessao_encerrada(source):
    # corrigido: relógio do giro não roda por sessão encerrada que ficou com working ligado
    assert "const needsClock = () => sessions.some((session, index) => (!session.exited && isWorking(session)) ||" in source


def test_entrada_limpa_done_e_redesenha(source):
    # onInput recebe teclas, cliques e foco (tudo passa por stdin)
    assert "if (tabDone) { tabDone = false; schedule(); }" in source
    assert 'process.stdin.on("data", onInput);' in source


def test_fechar_ou_cair_trabalhando_nao_liga_o_check(source):
    # corrigido: só liga se uma sessão que trabalhava terminou viva e ainda está em sessions (a condição está no render)
    assert "!session.exited && sessions.includes(session)" in source


# escrita do título
def test_render_so_escreve_quando_muda(source):
    assert "if (tab !== lastTab) { text += `\\x1b]0;${tab}\\x07`; lastTab = tab; }" in source


def test_sair_devolve_a_aba_ao_shell(source):
    # finish e process.on("exit") escrevem o título vazio (\x1b]0;\x07)
    assert source.count("\\x1b]0;\\x07") >= 2
