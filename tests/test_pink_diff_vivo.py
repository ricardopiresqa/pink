"""/diff ao vivo (extensions/pink-diff-vivo.ts): painel com o diff git do arquivo alterado mais recente, e o registro no rebrand.json.

Cenários (Gherkin):

Funcionalidade: /diff ao vivo

  Cenário: sem Git avisa e não abre o painel
    Dado uma pasta sem repositório
    Quando a pessoa roda /diff
    Então aparece um aviso de Git e nenhum painel abre

  Cenário: arquivo rastreado alterado mostra @@, linhas - e +
    Dado um repositório com a.txt alterado pelo agente
    Quando a pessoa roda /diff
    Então o painel mostra o cabeçalho @@ e as linhas -linha 5 e +linha 5 mudou

  Cenário: arquivo novo não rastreado entra como diff (--no-index)
    Dado um novo.txt criado pelo agente, fora do Git
    Quando a pessoa roda /diff
    Então o painel mostra +alfa e +beta e não diz "Sem diferença"

  Cenário: tool_result de write dispara refresh e o painel segue o arquivo novo
    Dado o painel aberto mostrando a.txt
    Quando o agente escreve novo.txt e chega o tool_result de write
    Então o painel passa a mostrar novo.txt (1/2) com o corpo do diff

  Cenário: tab para de seguir o mais recente
    Dado o painel seguindo o arquivo mais recente
    Quando a pessoa aperta tab e depois o agente escreve outro arquivo
    Então o painel continua em a.txt e o rótulo "segue o mais recente" some

  Cenário: diff acima de 3000 linhas corta com aviso
    Dado um arquivo novo com 3500 linhas
    Quando a pessoa roda /diff
    Então aparece o aviso "Diff cortado em 3000 linhas"

  Cenário: esc fecha e limpa o timer; a próxima abertura funciona
    Dado o painel aberto
    Quando a pessoa aperta esc
    Então o intervalo do painel é removido, o painel foi fechado uma vez e /diff abre de novo

  Cenário (bug esperado): erro do git no meio do painel vira aviso, não um diff falso
    Dado o índice do Git corrompido depois de abrir o painel
    Quando o painel recarrega
    Então aparece um aviso de erro, e não um diff que mostra o arquivo inteiro como novo

  Cenário: setas e PgUp/PgDn não passam dos limites
    Dado um diff maior que a tela
    Quando a pessoa desce 60 vezes, sobe uma vez, sobe 80 vezes e pula página além do fim
    Então o fim mostra a última linha, subir move uma linha, o topo mostra o @@ e nada some

  Cenário: fora do modo TUI avisa e não abre
    Quando a pessoa roda /diff em modo print
    Então aparece um aviso de TUI e nenhum painel abre

  Cenário: arquivo acima de 2 MB fica fora do diff
    Dado um arquivo novo de 2,1 MB
    Quando a pessoa roda /diff
    Então aparece o aviso "2 MB" e o painel mostra a nota

  Cenário (atraso esperado): o refresh do tool_result é imediato
    Quando o tool_result de write chega
    Então o painel atualiza em menos de 500 ms (hoje pode levar até 1 s: o guard busy descarta o refresh)

Funcionalidade: registro no rebrand.json

  Cenário: o JSON é válido, lista o par from/to e fica antes do pink-notify.ts

Fatos de tests/diff_vivo_driver.mjs (node): host falso, repositórios Git criados em pasta temporária (tmp_path),
relógio real (o refresh é de 1 s). Não grava no projeto.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "diff_vivo_driver.mjs"


@pytest.fixture(scope="module")
def facts(tmp_path_factory) -> dict:
    node = shutil.which("node")
    git = shutil.which("git")
    assert node, "node not found"
    assert git, "git not found"
    base = tmp_path_factory.mktemp("diff-vivo")
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8", timeout=300,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_sem_git_avisa_e_nao_abre(facts: dict) -> None:
    assert facts["d1_semGit"] == {"panels": 0, "level": "warning", "mentionsGit": True}


def test_rastreado_mostra_hunk_menos_e_mais(facts: dict) -> None:
    assert facts["d2_rastreado"] == {"panels": 1, "hunk": True, "minus": True, "plus": True, "infoHasFile": True}


def test_nao_rastreado_entra_via_no_index(facts: dict) -> None:
    d3 = facts["d3_naoRastreado"]
    assert d3["plusAlfa"] and d3["plusBeta"] and d3["hunk"] and d3["info"]
    assert d3["semDiferenca"] is False


def test_tool_result_de_write_dispara_refresh_e_segue_o_novo(facts: dict) -> None:
    d4 = facts["d4_refreshEhSegue"]
    assert d4["showed"] is True and d4["bodyShown"] is True
    assert d4["within1100ms"] is True


def test_refresh_do_tool_result_e_imediato(facts: dict) -> None:
    # antes: o refresh era descartado pelo guard busy e só pegava no tique de 1 s (~1000 ms); agora vira "refazer" no finally.
    # Medido: ~120 ms (inclui 3 processos git e polling de 40 ms). Limite de 300 ms: bem abaixo do tique de 1 s.
    assert facts["d4_refreshEhSegue"]["under300ms"] is True


def test_tab_para_de_seguir(facts: dict) -> None:
    assert facts["d5_tabParaDeSeguir"] == {"afterTabShowsA": True, "followLabelGone": True, "stillA": True, "cNotShown": True}


def test_diff_acima_de_3000_linhas_corta_com_aviso(facts: dict) -> None:
    assert facts["d6_corta"] == {"warning": True}


def test_esc_fecha_limpa_o_timer_e_reabre(facts: dict) -> None:
    assert facts["d7_esc"] == {"timerOpened": 1, "timerAfterEsc": 0, "closed": 1, "reopened": 2}


def test_erro_do_git_vira_aviso_e_nao_diff_falso(facts: dict) -> None:
    # antes: falha do ls-files virava arquivo novo inteiro; agora vira "Git falhou (código X)"
    d8 = facts["d8_erroGit"]
    assert d8["threw"] is False
    assert d8["warns"] is True
    assert d8["plusWholeFile"] is False


def test_erro_do_git_nao_lanca(facts: dict) -> None:
    assert facts["d8_erroGit"]["threw"] is False


def test_painel_descartado_pelo_host_nao_trava_o_diff(facts: dict) -> None:
    assert facts["d12_descartado"]["reopenedAfterHostDrop"] is True


def test_setas_e_paginas_nao_passam_dos_limites(facts: dict) -> None:
    assert facts["d9_limites"] == {"bottomShowsLast": True, "upMovesOne": True, "topShowsHunk": True, "pgBeyondStillRows": True}


def test_sem_tui_avisa_e_nao_abre(facts: dict) -> None:
    assert facts["d10_semTui"] == {"panels": 0, "level": "info", "mentionsTui": True}


def test_arquivo_acima_de_2mb_fica_fora(facts: dict) -> None:
    assert facts["d11_maiorQue2MB"] == {"note": True, "panels": 1}


# ---------- rebrand ----------
def _rebrand() -> dict:
    return json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))


def test_rebrand_json_valido_com_par_from_to_do_diff_vivo() -> None:
    pairs = {(item["from"], item["to"]) for item in _rebrand()["add_files"]}
    assert ("extensions/pink-diff-vivo.ts", "extensions/pink-diff-vivo.ts") in pairs


def test_diff_vivo_entra_na_lista_antes_do_pink_notify() -> None:
    entry = next(item for item in _rebrand()["replacements"] if "resolvedExtensionPaths" in item["replace"])
    text = entry["replace"]
    diff, notify = text.index("pink-diff-vivo.ts"), text.index("pink-notify.ts")
    assert diff < notify
