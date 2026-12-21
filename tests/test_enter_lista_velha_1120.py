"""Card 1dfwh7kn8nz (tarefa pink-enter-lista-velha): o Enter e o Tab nao podem ser engolidos nem estragar o texto quando a
lista de sugestoes do /agente esta velha (o agente ainda esta listando os modelos).

Defeito de origem (1.0.119): com o opencode lento para listar os modelos, digitar "/agente opencode fake/modelo" e Enter
aplicava a lista velha (nomes de agentes): o texto virava "fakopencode" e nada era enviado.

Por que TUI: a sugestao, o Enter e o Tab so existem no editor real. O agente e um ACP falso (opencode.cmd na PATH da
rodada), com atraso de partida controlado por FAKE_ATRASO_S: ele demora a responder initialize/session/new, como um
opencode numa maquina ocupada, e devolve os modelos fake/modelo e fake/outro. O provedor de modelos e o falso da F51.

Cenarios (Gherkin):
  Cenario: 1 agente lento, Enter no /agente com modelo
    Dado o opencode demora 4 s para listar os modelos
    Quando o usuario digita "/agente opencode fake/modelo", Enter, depois "oi" e Enter
    Entao o agente liga com fake/modelo, a resposta do agente aparece, e "fakopencode" nunca aparece
  Cenario: 2 agente lento, Tab no /agente com modelo
    Dado o opencode demora 4 s para listar os modelos
    Quando o usuario digita "/agente opencode fake/modelo" e Tab
    Entao o texto digitado nao muda, e "fakopencode" nunca aparece
  Cenario: 2b agente lento, clique na linha da lista velha: NOT_PROVEN (ver a nota abaixo)
  Cenario: 3 lista em dia, Tab completa e Enter liga
    Dado o opencode responde a lista logo
    Quando o usuario digita "/agente opencode fake/m", Tab e Enter
    Entao o Tab completa para "/agente opencode fake/modelo" e o Enter liga o agente com fake/modelo
  Cenario: 4 /esforco com a lista ainda carregando
    Dado o opencode demora 4 s para listar os modelos e o agente ja esta ligado
    Quando o usuario digita "/esforco" e Enter
    Entao o Enter nao se perde: aparece o aviso de esforco indisponivel, e o texto nao fica estragado
  Cenario: 4b /esforco hi com agente ligado ao abrir e lista lenta
    Dado o agente opencode esta ligado (agente-ultimo.json) e a lista de comandos de /esforco fica velha
    Quando o usuario digita "/esforco hi" e Enter
    Entao o comando e enviado (o editor esvazia) e "/esesforco" nunca aparece

Nota sobre o clique (2b), NOT_PROVEN: o clique do mouse nao aplica sugestao nem numa lista em dia (controle na 1.0.119:
clicar em "fake/modelo" deixa o texto igual). Sem a acao, o clique nao reproduz o defeito e nao vale como regressao.

  Cenario: 5 mencao com @ e lista em dia
    Dado um arquivo notas.md na pasta do projeto
    Quando o usuario digita "veja @no" e Enter
    Entao o Enter completa para "veja @notas.md" e nao envia a mensagem

Esperas: o harness (run_tui) so espera tempo fixo; as esperas sao generosas para o agente lento. Nenhum processo novo
fica aberto: o provedor falso e encerrado no fim do modulo; cada TUI e encerrada por run_tui. No maximo 3 TUIs por vez.

Padrao: o pacote construido da arvore (fixture cli de test_f50). PINK_CLI_JS aponta outro cli.js (ex.: 1.0.119 instalado).
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]
from f50_tui_probe import run_tui  # noqa: E402
from test_f50 import built, cli  # noqa: E402,F401 - fixtures: pacote construido da arvore

DEFEITO = "fakopencode"
COMANDO = "/agente opencode fake/modelo"

# agente ACP falso: initialize e session/new respondem depois de FAKE_ATRASO_S (o opencode lento), com os modelos fake/*
ACP_FALSO = r"""
import { createInterface } from "node:readline";
const atraso = Number(process.env.FAKE_ATRASO_S ?? 0) * 1000;
await new Promise((resolve) => setTimeout(resolve, atraso));
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const MODELOS = { availableModels: [{ modelId: "fake/modelo", name: "Modelo falso" }, { modelId: "fake/outro", name: "Outro falso" }], currentModelId: "fake/modelo" };
createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined || !m.method) return;
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  if (m.method === "session/new") return send({ id: m.id, result: { sessionId: "s1", models: MODELOS } });
  if (m.method !== "session/prompt") return send({ id: m.id, result: {} });
  send({ method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "RESPOSTA-FAKE-7" } } } });
  setTimeout(() => send({ id: m.id, result: { stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1 } } }), 300);
});
"""


def digita(texto: str) -> list[tuple[str | None, float]]:
    return [(c, 0.12) for c in texto]


def tela(passos: list[list[str]]) -> str:
    return "\n".join("\n".join(linha for linha in passo) for passo in passos)


def prepara(home: Path, port: int, atraso: float | None) -> dict[str, str]:
    """Pink da rodada: modelos do provedor falso; opencode.cmd na PATH chama o ACP falso (com atraso, se houver)."""
    alvo = home / ".pink" / "agent"
    alvo.mkdir(parents=True, exist_ok=True)
    (alvo / "models.json").write_text(json.dumps({"providers": {"fake": {"baseUrl": f"http://127.0.0.1:{port}/v1", "api": "openai-completions", "apiKey": "fake-key-0123456789", "models": [{"id": "ask-long"}]}}}), encoding="utf-8")
    (alvo / "settings.json").write_text(json.dumps({"defaultProvider": "fake", "defaultModel": "ask-long"}), encoding="utf-8")
    (home / "work").mkdir(exist_ok=True)
    stubs = home / "stubs"
    stubs.mkdir(exist_ok=True)
    (stubs / "acp.mjs").write_text(ACP_FALSO, encoding="utf-8")
    node = shutil.which("node")
    (stubs / "opencode.cmd").write_text(f'@"{node}" "{stubs / "acp.mjs"}"\n', encoding="utf-8")
    caminho = os.pathsep.join([str(stubs), str(Path(node).parent), os.environ["SYSTEMROOT"] + "\\System32"])
    return {"PATH": caminho, "PINK_LANG": "pt", "FAKE_ATRASO_S": str(atraso or 0)}


def roda(cli_js: Path, home: Path, port: int, passos, atraso: float | None = 0, cols: int = 110, linhas: int = 40) -> list[list[str]]:
    return run_tui(cli_js, home, passos, extra_env=prepara(home, port, atraso), columns=cols, rows=linhas)


@pytest.fixture(scope="module")
def cli_js(request: pytest.FixtureRequest) -> Path:
    # com PINK_CLI_JS nao constroi o pacote da arvore (a fixture cli so e pedida sem a variavel)
    caminho = Path(os.environ["PINK_CLI_JS"]) if os.environ.get("PINK_CLI_JS") else request.getfixturevalue("cli")
    assert caminho.is_file(), f"cli.js nao encontrado: {caminho}"
    return caminho


@pytest.fixture(scope="module")
def provedor(tmp_path_factory: pytest.TempPathFactory):
    import subprocess

    from test_f50 import FAKE

    processo = subprocess.Popen([sys.executable, "-X", "utf8", str(FAKE)], stdout=subprocess.PIPE, text=True)
    yield json.loads(processo.stdout.readline())["port"]
    processo.kill()
    processo.wait(timeout=10)


@pytest.fixture(scope="module")
def base(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("enter-lista-velha")


def cenario1(cli_js: Path, port: int, base: Path) -> str:
    home = base / "c1"
    telas = roda(cli_js, home, port, [(None, 8.0)] + digita(COMANDO) + [("\r", 3.0)] + digita("oi") + [("\r", 12.0)], atraso=4)
    return tela(telas)


ATRASO_LISTA_VELHA = 12  # o agente so responde depois de todo o digitado e das esperas: a lista fica velha na tela


def cenario2(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    home = base / "c2"
    return roda(cli_js, home, port, [(None, 8.0)] + digita(COMANDO) + [("\t", 3.0)], atraso=ATRASO_LISTA_VELHA)


def cenario6(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    # agente ligado ao abrir (agente-ultimo.json) e lista de modelos lenta: a lista de comandos de /esforco fica velha
    home = base / "c6"
    (home / ".pink" / "agent").mkdir(parents=True, exist_ok=True)
    (home / ".pink" / "agent" / "agente-ultimo.json").write_text(json.dumps({"agent": "opencode", "model": "fake/modelo"}), encoding="utf-8")
    return roda(cli_js, home, port, [(None, 10.0), ("/", 0.3)] + digita("esforco hi") + [(None, 3.0), ("\r", 6.0)], atraso=ATRASO_LISTA_VELHA)


def cenario3(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    home = base / "c3"
    return roda(cli_js, home, port, [(None, 8.0)] + digita("/agente opencode fake/m") + [("\t", 3.0), ("\r", 6.0)], atraso=0)


def cenario4(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    home = base / "c4"
    # o agente liga depois da lista carregar (6 s); o /esforco busca os niveis de novo (4 s) e o Enter e dado com essa busca
    passos = [(None, 8.0)] + digita(COMANDO) + [(None, 6.0), ("\r", 6.0)] + digita("/esforco") + [("\r", 5.0)]
    return roda(cli_js, home, port, passos, atraso=4)


def cenario7a(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    # lista em dia, comando digitado por inteiro: o Enter envia (o item selecionado ja e igual ao digitado) e o "oi" vira mensagem
    return roda(cli_js, base / "c7a", port, [(None, 8.0)] + digita(COMANDO) + [(None, 3.0), ("\r", 4.0)] + digita("oi") + [("\r", 8.0)], atraso=0)


def cenario7b(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    # /agente opencode com o item opencode selecionado: o Enter envia e abre a escolha de modelo
    return roda(cli_js, base / "c7b", port, [(None, 8.0)] + digita("/agente opencode") + [(None, 3.0), ("\r", 4.0)], atraso=0)


def cenario7c(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    # texto parcial com a lista em dia: o Enter continua completando e nao envia
    return roda(cli_js, base / "c7c", port, [(None, 8.0)] + digita("/agente opencode fake/m") + [(None, 3.0), ("\r", 3.0)], atraso=0)


def cenario5(cli_js: Path, port: int, base: Path) -> list[list[str]]:
    home = base / "c5"
    (home / "work").mkdir(parents=True, exist_ok=True)
    (home / "work" / "notas.md").write_text("notas\n", encoding="utf-8")
    return roda(cli_js, home, port, [(None, 8.0)] + digita("veja @no") + [("\r", 4.0)], atraso=0)


@pytest.fixture(scope="module")
def resultados(cli_js: Path, provedor: int, base: Path) -> dict:
    # no maximo 3 TUIs ao mesmo tempo; 2b usa duas rodadas em sequencia dentro da sua fila
    with ThreadPoolExecutor(max_workers=3) as pool:
        f1 = pool.submit(cenario1, cli_js, provedor, base)
        f2 = pool.submit(cenario2, cli_js, provedor, base)
        f3 = pool.submit(cenario3, cli_js, provedor, base)
        f4 = pool.submit(cenario4, cli_js, provedor, base)
        f5 = pool.submit(cenario5, cli_js, provedor, base)
        f6 = pool.submit(cenario6, cli_js, provedor, base)
        f7a = pool.submit(cenario7a, cli_js, provedor, base)
        f7b = pool.submit(cenario7b, cli_js, provedor, base)
        f7c = pool.submit(cenario7c, cli_js, provedor, base)
        return {
            "1": f1.result(),
            "2": f2.result(),
            "3": f3.result(),
            "4": f4.result(),
            "5": f5.result(),
            "6": f6.result(),
            "7a": f7a.result(),
            "7b": f7b.result(),
            "7c": f7c.result(),
        }


def test_1_agente_lento_enter_envia_o_comando(resultados: dict) -> None:
    texto = resultados["1"]
    assert DEFEITO not in texto, "o Enter aplicou a lista velha: apareceu 'fakopencode'"
    assert "fake/modelo" in texto, "o agente nao ligou com fake/modelo"
    assert "RESPOSTA-FAKE-7" in texto, "a mensagem 'oi' nao chegou ao agente"


def test_2_agente_lento_tab_nao_muda_o_texto(resultados: dict) -> None:
    texto = tela(resultados["2"])
    assert DEFEITO not in texto, "o Tab aplicou a lista velha: apareceu 'fakopencode'"
    assert COMANDO in tela(resultados["2"][-1:]), "o Tab mudou o texto digitado"


def test_3_lista_em_dia_tab_completa_e_enter_liga(resultados: dict) -> None:
    passos = resultados["3"]
    assert COMANDO in tela(passos[-2:-1]), "o Tab nao completou para fake/modelo"
    assert "fake/modelo" in tela(passos[-1:]) and DEFEITO not in tela(passos)


def test_4_esforco_com_lista_carregando_nao_perde_o_enter(resultados: dict) -> None:
    texto = tela(resultados["4"])
    assert DEFEITO not in texto
    assert "indisponível" in texto, "o Enter do /esforco se perdeu: nenhum aviso apareceu"


def test_4b_esforco_hi_com_lista_velha_nao_estraga_o_texto(resultados: dict) -> None:
    # 1.0.119: o Enter aplicava a lista velha de comandos ("→ esforco") e a tela mostrava "/esesforco"
    texto = tela(resultados["6"])
    assert "esesforco" not in texto, "o Enter aplicou a lista velha de /esforco: apareceu '/esesforco'"
    assert "Peça a próxima etapa" in tela(resultados["6"][-1:]), "o /esforco hi nao foi enviado (o editor nao esvaziou)"


def test_7a_lista_em_dia_comando_inteiro_enter_envia(resultados: dict) -> None:
    # 1.0.119 mostrava "modelooi": o primeiro Enter so completava e o "oi" colava no modelo
    texto = tela(resultados["7a"])
    assert "modelooi" not in texto, "o Enter so completou: o 'oi' colou no modelo (fake/modelooi)"
    assert "RESPOSTA-FAKE-7" in texto, "o comando nao foi enviado ou a mensagem 'oi' nao chegou ao agente"


def test_7b_agente_selecionado_enter_envia_e_abre_modelos(resultados: dict) -> None:
    texto = tela(resultados["7b"])
    assert "Modelo do opencode" in texto, "o Enter nao enviou /agente opencode: a escolha de modelo nao abriu"


def test_7c_texto_parcial_enter_completa_sem_enviar(resultados: dict) -> None:
    texto = tela(resultados["7c"])
    assert "fake/modelo" in texto, "o Enter nao completou fake/m"
    assert "Agora suas mensagens" not in texto, "o Enter enviou um texto parcial"


def test_5_mencao_com_lista_em_dia_enter_completa(resultados: dict) -> None:
    texto = tela(resultados["5"][-1:])
    assert "veja @notas.md" in texto, "o Enter nao completou a mencao"


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
