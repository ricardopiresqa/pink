# ruff: noqa: E501, F811
"""Um teste de tela por comando "/" que ainda não tinha prova do efeito visível (owner 2026-11-27: "/permissoes não fazia nada").

Cada teste abre o Pink de verdade (ConPTY), digita o comando, e confere o que aparece na tela. Home e pasta isolados.
Os comandos que mexem com conta, serviço ou algo destrutivo param na tela de confirmação (marcados "parcial" no relatório).
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]

from test_f50 import built, cli, fake_provider, package_dir  # noqa: E402, F401

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="o terminal de teste usa ConPTY (pywinpty)")

DOWN = "\x1b[B"
ESC = "\x1b"
ENTER = "\r"


def keys(text: str, wait: float = 0.15) -> list[tuple[str, float]]:
    return [(ch, wait) for ch in text]


def screens_for(cli: Path, fake_provider: int, home: Path, command: str, after: list[tuple[str, float]] | None = None, columns: int = 110, rows: int = 30, before_enter: list[tuple[str, float]] | None = None) -> list[str]:
    """Abre o Pink, digita o comando, as teclas de `before_enter` (ex.: Esc fecha o menu de opções), Enter, depois `after`.
    Devolve a tela depois de cada passo: [0] é a abertura, [1..len(command)] a digitação, depois o Enter."""
    from f50_tui_probe import run_tui
    from test_pink_questionnaire_tui import write_models

    write_models(home, fake_provider, "ask-long")
    steps = [(None, 8.0)] + keys(command) + list(before_enter or []) + [(ENTER, 2.5)] + list(after or [])
    return ["\n".join(screen) for screen in run_tui(cli, home, steps, extra_env={"PINK_LANG": "pt"}, columns=columns, rows=rows)]


# /permissoes: o menu de modos e a tela de regras (antes só emitia um aviso)
def test_permissoes_abre_o_menu_de_modos(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/permissoes")[-1]
    assert "Permissões do agente" in screen and "Permitir tudo" in screen and "Perguntar tudo" in screen, screen
    assert "Ver as regras em uso" in screen, screen


def test_permissoes_ver_as_regras_mostra_deny_ask_allow(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/permissoes", after=[(DOWN, 0.5)] * 3 + [(ENTER, 3.0)])[-1]
    assert "Arquivos:" in screen and "deny:" in screen and "ask:" in screen and "allow:" in screen, screen


def test_permissoes_perguntar_tudo_troca_o_modo_e_avisa(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/permissoes", after=[(DOWN, 0.5)] * 2 + [(ENTER, 3.0)])[-1]
    assert "alt+m troca" in screen and "Permissões do agente" not in screen, screen


def test_permissoes_permitir_tudo_pede_confirmacao_antes(cli, fake_provider, tmp_path):
    screens = screens_for(cli, fake_provider, tmp_path, "/permissoes", after=[(ENTER, 2.5), (ESC, 2.0)])
    asked, cancelled = screens[-2], screens[-1]
    assert "Permitir tudo?" in asked and "sem perguntar" in asked, asked
    assert "alt+m troca" not in cancelled, cancelled  # Esc na confirmação: o modo não muda


# /notificacoes: liga e desliga, com aviso
def test_notificacoes_alterna_e_avisa_a_cada_toggle(cli, fake_provider, tmp_path):
    command = "/notificacoes"
    # o primeiro Enter cai na tela de índice len(command)+1; o segundo, digitado de novo, é a última tela
    screens = screens_for(cli, fake_provider, tmp_path, command, after=keys(command) + [(ENTER, 2.5)])
    first, second = screens[len(command) + 1], screens[-1]
    assert ("Notificações ligadas" in first) != ("Notificações ligadas" in second), (first, second)
    assert "Notificações" in first and "Notificações" in second, (first, second)


# /sessoes: lista a sessão atual e as outras abertas nesta máquina
def test_sessoes_mostra_a_sessao_atual(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/sessoes")[-1]
    assert "Esta sessão" in screen, screen


# /todos: lista de tarefas do agente (vazia nesta sessão)
def test_todos_sem_tarefas_avisa_o_que_fazer(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/todos")[-1]
    assert "Sem tarefas nesta sessão" in screen, screen


# /details: alterna a saída das ferramentas. Sem ferramenta rodando não há texto que mude: só se prova que o Pink segue vivo.
def test_details_alterna_e_o_pink_segue_respondendo(cli, fake_provider, tmp_path):
    screens = screens_for(cli, fake_provider, tmp_path, "/details", after=keys("/todos") + [(ENTER, 2.5)])
    assert "Sem tarefas nesta sessão" in screens[-1], screens[-1]


# /help: abre a paleta de comandos (ctrl+p)
def test_help_abre_a_paleta_de_comandos(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/help", rows=40)[-1]
    assert "Comandos  (Enter coloca na caixa de digitar)" in screen and "/plan" in screen, screen


# /plan e /build: trocam o agente e avisam
def test_plan_troca_para_o_agente_so_leitura(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/plan")[-1]
    assert "Agente Plano: só leitura" in screen, screen


def test_build_volta_para_o_agente_que_edita(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/plan", after=keys("/build") + [(ENTER, 2.5)])[-1]
    assert "Agente Build: edita e roda comandos" in screen, screen


# /init: manda o pedido de AGENTS.md ao modelo (a mensagem aparece no chat)
def test_init_envia_o_pedido_do_agents_md(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/init", columns=120, rows=50)[-1]
    assert "Analise este repositório" in screen, screen  # o pedido vai ao modelo; a barra de uso aparece enquanto ele trabalha


# /redo sem nada para refazer
def test_redo_sem_nada_avisa(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/redo")[-1]
    assert "Nada para refazer" in screen, screen


# /sessions: pasta sem sessões salvas
def test_sessions_sem_sessoes_na_pasta_avisa(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/sessions")[-1]
    assert "Nenhuma sessão salva nesta pasta ainda" in screen, screen


# /session-open: sem arquivo e com arquivo inexistente
def test_session_open_sem_arquivo_pede_o_arquivo(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/session-open")[-1]
    assert "/session-open pede o arquivo da sessão" in screen, screen


def test_session_open_arquivo_inexistente_diz_que_nao_achou(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/session-open nao-existe.jsonl")[-1]
    assert "Sessão não encontrada: nao-existe.jsonl" in screen, screen


# /delete-session: sem outra sessão para apagar, para antes de qualquer exclusão (parcial: a confirmação não é testada)
def test_delete_session_sem_outra_sessao_nao_apaga_nada(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/delete-session")[-1]
    assert "Nenhuma outra sessão para apagar" in screen, screen


# /themes: lista os temas; Enter escolhe o primeiro e avisa
def test_themes_lista_e_aplica_o_tema(cli, fake_provider, tmp_path):
    screens = screens_for(cli, fake_provider, tmp_path, "/themes", after=[(ENTER, 2.5)])
    assert "Temas" in screens[-2], screens[-2]
    assert "Tema " in screens[-1] and "não carregou" not in screens[-1], screens[-1]


# /modo: argumento inválido, plano e tudo (tudo pede confirmação)
def test_modo_com_argumento_invalido_avisa_as_opcoes(cli, fake_provider, tmp_path):
    screen = screens_for(cli, fake_provider, tmp_path, "/modo xyz")[-1]
    assert "Use /modo perguntar, editar, plano ou tudo" in screen, screen


def test_modo_plano_com_enter_direto_roda_o_comando(cli, fake_provider, tmp_path):
    # palavra completa: a lista de opções não abre e o Enter roda o comando (antes o texto ia para o chat)
    screen = screens_for(cli, fake_provider, tmp_path, "/modo plano")[-1]
    assert "Agente Plano: só leitura" in screen, screen


def test_modo_tudo_pede_confirmacao_e_esc_cancela(cli, fake_provider, tmp_path):
    screens = screens_for(cli, fake_provider, tmp_path, "/modo tudo", after=[(ESC, 2.0)])
    assert "Permitir tudo?" in screens[-2], screens[-2]  # parcial: a resposta "sim" não é testada
    assert "alt+m troca" not in screens[-1], screens[-1]
