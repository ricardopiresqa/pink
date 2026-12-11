# ruff: noqa: E501
"""Arrastar para copiar sem a barra do usuário e sem o "●" (extensions/pink-ui.ts: cleanCopy; patch copy-selection-clean-text).

A seleção da conversa vem do texto da própria conversa (scrollContentLines), sem a lateral nem a borda "│".
Na tela do Pink toda linha da resposta tem 1 coluna de recuo antes do conteúdo; a marca fica nessa coluna.

Gherkin:
  Funcionalidade: a seleção copiada vem limpa
    Cenário: mensagem do usuário de 3 linhas com "▌ " copia sem a barra
      Dado a seleção "▌ primeira linha", "▌ segunda", "▌ terceira"
      Então o texto copiado é "primeira linha", "segunda", "terceira"
    Cenário: resposta com "●" na 1ª linha e recuo nas seguintes copia sem o "●" e sem o recuo do Pink
      Dado a seleção "● resposta", " continua", " mais"
      Então o texto copiado é "resposta", "continua", "mais"
    Cenário: seleção que começa no meio do texto mantém a 1ª linha e tira o recuo das demais
      Dado a seleção "no meio da frase", "▌ linha dois", "▌ linha tres"
      Então o texto copiado é "no meio da frase", "linha dois", "linha tres"
    Cenário: código com o recuo do Pink copia com a indentação do código
      Dado a seleção "   codigo", "   mais" (recuo do Pink + 2 espaços do código)
      Então o texto copiado é "  codigo", "  mais"
    Cenário: tabela com "│" em uma linha ou em várias linhas copia intacta
      Dado a seleção "│ a │ b │" e, à parte, "│ a │ b │", "│ c │ d │", "│ e │ f │"
      Então o texto copiado é igual ao original
    Cenário: árvore com "│ " de guia copia intacta
      Dado a seleção "│ src/", "│ lib/"
      Então o texto copiado é igual ao original
    Cenário: "●" de lista no meio da seleção (com o recuo do Pink) fica
      Dado a seleção "fim da frase", " ● item de lista", " ● outro item"
      Então o texto copiado é "fim da frase", "● item de lista", "● outro item"
    Cenário: texto comum sem marca sai igual ao original, e de novo dá o mesmo
      Dado a seleção "texto comum", "segunda linha", "terceira"
      Então o texto copiado é igual ao original, e cleanCopy(cleanCopy(x)) == cleanCopy(x)
    Cenário: linhas vazias do fim saem
      Dado a seleção "▌ a", "▌ b", "", ""
      Então o texto copiado é "a", "b"
    Cenário: o patch está no tui-renderer.js do pacote construído, exatamente uma vez
      Dado out/work/package/dist/modes/interactive/tui-renderer.js
      Então o trecho com __pinkCopyText aparece 1 vez e o copyToClipboard(text) original 0 vezes

Premissa: a coluna de recuo do Pink é removida só quando TODAS as linhas depois da 1ª a têm. Sintético sem essa coluna
("  codigo", "  mais") vira " codigo", " mais": esperado, porque o 1º espaço lido como recuo do Pink.
Roda tests/copia_limpa_driver.mjs, que importa extensions/pink-ui.ts direto (sem o runtime do Pi).
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "extensions" / "pink-ui.ts"
DRIVER = ROOT / "tests" / "copia_limpa_driver.mjs"
TUI = ROOT / "out" / "work" / "package" / "dist" / "modes" / "interactive" / "tui-renderer.js"
PATCHED = "await copyToClipboard(globalThis.__pinkCopyText ? globalThis.__pinkCopyText(text) : text);"
ORIGINAL = "await copyToClipboard(text);"


@pytest.fixture(scope="module")
def copia() -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node não encontrado")
    proc = subprocess.run([node, str(DRIVER), str(UI)], capture_output=True, text=True, timeout=120, encoding="utf-8")
    assert proc.returncode == 0, proc.stderr[-2000:]
    return json.loads(proc.stdout.strip().splitlines()[-1])


def test_mensagem_do_usuario_sem_barra(copia: dict) -> None:
    assert copia["usuario"] == "primeira linha\nsegunda\nterceira"


def test_resposta_sem_bolinha_nem_recuo_do_pink(copia: dict) -> None:
    assert copia["bullet"] == "resposta\ncontinua\nmais"


def test_selecao_no_meio_mantem_primeira_linha(copia: dict) -> None:
    assert copia["meio"] == "no meio da frase\nlinha dois\nlinha tres"


def test_codigo_com_recuo_do_pink_mantem_a_indentacao(copia: dict) -> None:
    assert copia["codigoComRecuoDoPink"] == "  codigo\n  mais"


def test_sintetico_sem_recuo_do_pink_perde_um_espaco_esperado(copia: dict) -> None:
    assert copia["codigoSintetico"] == " codigo\n mais"


def test_tabela_de_uma_linha_intacta(copia: dict) -> None:
    assert copia["tabelaUmaLinha"] == "│ a │ b │"


def test_tabela_de_varias_linhas_intacta(copia: dict) -> None:
    assert copia["tabelaVarias"] == "│ a │ b │\n│ c │ d │\n│ e │ f │"


def test_arvore_com_guia_intacta(copia: dict) -> None:
    assert copia["arvore"] == "│ src/\n│ lib/"


def test_bolinha_de_lista_no_meio_fica(copia: dict) -> None:
    assert copia["bulletMeio"] == "fim da frase\n● item de lista\n● outro item"


def test_lateral_que_nao_entra_na_selecao_fica_como_esta(copia: dict) -> None:
    # a seleção da conversa não traz a lateral; o texto sem marca passa inalterado
    assert copia["lateralConversa"] == "texto a    │ Sessão 1\ntexto b    │ Sessão 2\ntexto c    │ Sessão 3"


def test_texto_comum_igual_e_idempotente(copia: dict) -> None:
    assert copia["comum"] == "texto comum\nsegunda linha\nterceira"
    assert copia["idempotenteComum"] is True


def test_linhas_vazias_do_fim_saem(copia: dict) -> None:
    assert copia["linhasVazias"] == "a\nb"


def test_registrado_no_global(copia: dict) -> None:
    assert copia["registrado"] is True


def test_patch_no_pacote_construido_uma_vez() -> None:
    if not TUI.exists():
        pytest.skip("pacote construído não encontrado (out/work/package)")
    texto = TUI.read_text(encoding="utf-8")
    assert texto.count(PATCHED) == 1
    assert texto.count(ORIGINAL) == 0
