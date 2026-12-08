"""Recap ao voltar (extensions/pink-recap.ts) e /side /btw (extensions/pink-side.ts), e o registro no rebrand.json.

Cenários (Gherkin):

Funcionalidade: recap ao voltar o foco

  Cenário: ausência menor que 120 s não mostra nada, mesmo com mudança
    Dado um arquivo alterado enquanto a pessoa está fora
    Quando ela volta depois de 50 s
    Então nenhuma nota aparece

  Cenário: ausência de 120 s ou mais com mudança mostra uma vez e não repete
    Dado um arquivo alterado enquanto a pessoa está fora por mais de 120 s
    Quando ela volta
    Então aparece uma nota "Enquanto você esteve fora" com o arquivo, e na volta seguinte sem mudança nada aparece

  Cenário: ausência longa sem mudança não mostra nada
    Quando a pessoa fica fora 200 s e nada mudou
    Então nenhuma nota aparece

  Cenário: /recap sem mudança diz que nada mudou
    Dado uma sessão recém-aberta
    Quando a pessoa roda /recap
    Então a nota é "Nada mudou desde que você saiu."

  Cenário: /recap com mudança mostra o resumo e chamar de novo mostra de novo
    Dado um arquivo alterado
    Quando a pessoa roda /recap duas vezes
    Então as duas notas são iguais e citam o arquivo

  Cenário: escrita com erro não conta como arquivo, mas o erro conta
    Dado uma escrita que falhou
    Quando a pessoa roda /recap
    Então a nota diz "houve 1 erro(s)" e não cita arquivo

  Cenário: o mesmo arquivo conta uma vez
    Dado o mesmo arquivo escrito duas vezes
    Quando a pessoa roda /recap
    Então a nota diz "1 arquivo(s)"

  Cenário: subagente, job e erro do agente aparecem no resumo
    Dado um subagente, um job e um agente que parou com erro
    Quando a pessoa roda /recap
    Então a nota cita os três

  Cenário: agente abortado não muda o desfecho
    Quando o último turno foi abortado
    Então o resumo continua "Nada mudou"

  Cenário: terminal sem aviso de foco usa o intervalo entre teclas
    Dado um arquivo alterado e nenhum CSI de foco
    Quando a pessoa aperta uma tecla depois de 200 s
    Então a nota aparece com o arquivo

Funcionalidade: /side e /btw

  Cenário: /side vazio mostra o uso e não chama o modelo
  Cenário: pergunta de mais de 2000 caracteres é recusada; exatamente 2000 passa
  Cenário: sem modelo ativo, aviso
  Cenário: resposta abre um painel (overlay), nada entra na sessão, esc fecha
  Cenário: falha do modelo (exceção ou stopReason error) vira aviso e não lança
  Cenário: uma pergunta por vez; depois da resposta a próxima passa
  Cenário: /btw é o mesmo comando
  Cenário (bug esperado): modelo que ignora o abort prende a fila para sempre

Funcionalidade: registro no rebrand.json

  Cenário: o JSON é válido e lista recap e side antes do pink-notify, com os pares from/to
  Cenário: o recap e o side vêm antes do pink-notify (o foco é lido antes de consumido)

Fatos de tests/recap_side_driver.mjs (node): host falso, Date.now controlado, pasta temporária para o idioma.
Não roda agente de verdade e não grava no projeto.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = ROOT / "tests" / "recap_side_driver.mjs"


@pytest.fixture(scope="module")
def facts() -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "PINK_CODING_AGENT_DIR", "PINK_OPEN_AGENT", "PINK_MUX_CHILD")}
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    done = subprocess.run([node, str(DRIVER), str(ROOT)], capture_output=True, text=True, encoding="utf-8", timeout=180,
                          check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    assert done.returncode == 0, done.stderr[-600:]
    return json.loads(done.stdout.strip().splitlines()[-1])


# ---------- recap ----------
def test_ausencia_curta_com_mudanca_nao_mostra(facts: dict) -> None:
    assert facts["r1_foraCurtaComMudanca"] == 0


def test_ausencia_longa_com_mudanca_mostra_uma_vez_e_nao_repete(facts: dict) -> None:
    assert facts["r2_notaUmaVez"] == {"count": 1, "level": "info", "hasFile": True, "hasHeader": True}


def test_ausencia_longa_sem_mudanca_nao_mostra(facts: dict) -> None:
    assert facts["r3_foraSemMudanca"] == 0


def test_recap_vazio_diz_nada_mudou(facts: dict) -> None:
    assert facts["r4_recapVazio"] == "Nada mudou desde que você saiu."


def test_recap_com_mudanca_repete_o_mesmo_resumo(facts: dict) -> None:
    assert facts["r5_recapComMudanca"]["same"] is True
    assert "1 arquivo(s) alterado(s): a.ts" in facts["r5_recapComMudanca"]["text"]


def test_escrita_com_erro_nao_e_arquivo(facts: dict) -> None:
    text = facts["r6_erroNaoEhArquivo"]
    assert "houve 1 erro(s)" in text and "arquivo" not in text


def test_mesmo_arquivo_conta_uma_vez(facts: dict) -> None:
    assert "1 arquivo(s) alterado(s): a.ts" in facts["r7_arquivoUmaVez"]


def test_subagente_job_e_erro_aparecem(facts: dict) -> None:
    text = facts["r8_subagenteJobErro"]
    assert "o agente parou com erro" in text and "1 subagente(s) terminaram" in text and "1 job(s) terminaram" in text


def test_agente_abortado_nao_muda_o_desfecho(facts: dict) -> None:
    assert facts["r9_abortadoIgnorado"] == "Nada mudou desde que você saiu."


def test_sem_foco_reportado_o_intervalo_entre_teclas_conta(facts: dict) -> None:
    assert facts["r10_semFocoIntervalo"] == {"count": 1, "hasFile": True}


# ---------- side ----------
def test_side_vazio_mostra_uso_e_nao_chama_modelo(facts: dict) -> None:
    assert facts["s1_vazio"] == {"level": "info", "usage": True, "calls": 0}


def test_side_acima_de_2000_recusa_sem_chamar_modelo(facts: dict) -> None:
    assert facts["s2_muitoLongo"]["level"] == "error" and facts["s2_muitoLongo"]["calls"] == 0
    assert "2001/2000" in facts["s2_muitoLongo"]["msg"]


def test_side_exatamente_2000_passa(facts: dict) -> None:
    assert facts["s3_limiteExato"] == {"calls": 1, "panels": 1}


def test_side_sem_modelo_avisa(facts: dict) -> None:
    assert facts["s4_semModelo"] == {"level": "warning", "calls": 0}


def test_side_sucesso_abre_painel_sem_gravar_na_sessao_e_esc_fecha(facts: dict) -> None:
    sucesso = facts["s5_sucesso"]
    assert sucesso["panels"] == 1 and sucesso["overlay"] is True and sucesso["renderHasAnswer"] is True
    assert sucesso["writes"] == 0  # nenhum appendEntry nem sendMessage
    assert facts["s5_esc"] == {"closedCalls": 1}


def test_side_falha_do_modelo_nao_lanca(facts: dict) -> None:
    assert facts["s6_falhaNaoLanca"] == {"threw": False, "level": "warning", "hasMsg": True, "panels": 0}


def test_side_erro_de_cota_vira_aviso_de_cota(facts: dict) -> None:
    assert facts["s7_erroDoModelo"] == {"level": "warning", "quota": True, "panels": 0}


def test_side_uma_por_vez(facts: dict) -> None:
    assert facts["s8_umPorVez"]["second"] == {"level": "warning", "busy": True, "calls": 1}
    assert facts["s8_umPorVez"]["panelsAfterFirst"] == 1
    assert facts["s8_umPorVez"]["callsAfterThird"] == 2


def test_btw_e_o_mesmo_comando(facts: dict) -> None:
    assert facts["s9_btwUso"] == {"level": "info", "usage": True, "calls": 0}


def test_side_timeout_libera_a_fila(facts: dict) -> None:
    assert facts["s10_timeoutLiberaFila"]["secondAccepted"] is True


# ---------- rebrand ----------
def _rebrand() -> dict:
    return json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))


def test_rebrand_json_e_valido_e_lista_os_dois_paths() -> None:
    pairs = {(item["from"], item["to"]) for item in _rebrand()["add_files"]}
    assert ("extensions/pink-recap.ts", "extensions/pink-recap.ts") in pairs
    assert ("extensions/pink-side.ts", "extensions/pink-side.ts") in pairs


def test_recap_e_side_vem_antes_do_pink_notify_na_lista_de_extensoes() -> None:
    entry = next(item for item in _rebrand()["replacements"] if "resolvedExtensionPaths" in item["replace"])
    text = entry["replace"]
    recap, side, notify = (text.index(name) for name in ("pink-recap.ts", "pink-side.ts", "pink-notify.ts"))
    assert recap < notify and side < notify
