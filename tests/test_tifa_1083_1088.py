"""Tifa: Pink 1.0.83 a 1.0.88 (commit c48871c). Um teste por item do pedido; os drivers ficam em tests/tifa_*_driver.mjs.

Gherkin:
  Funcionalidade: protecao do V8 no mux (1.0.83)
    Cenario: sem opcao, o mux liga --no-maglev e --max-opt=1 no filho
      Dado o mux aberto sem opcoes do node e um filho falso (PINK_MUX_CLI)
      Quando o mux abre a sessao
      Entao o filho recebe --no-maglev e --max-opt=1, uma vez cada
    Cenario: opcao ja informada nao duplica
      Dado o mux aberto com "--no-maglev --max-opt=1"
      Entao o filho recebe cada uma das duas uma unica vez
    Cenario: PINK_V8_GUARD=0 desliga a protecao
      Dado PINK_V8_GUARD=0
      Entao o filho nao recebe --no-maglev nem --max-opt

  Funcionalidade: pergunta do Codex com espaco no comeco/fim (1.0.83)
    Cenario: pergunta com espaco ainda mapeia a resposta
      Dado a pergunta "  Qual card abrir?  " com as opcoes Card A e Card B
      Quando a pessoa escolhe "Card B"
      Entao a resposta do requestUserInput e "Card B"

  Funcionalidade: imagem colada e caminho de imagem (1.0.84 e 1.0.88)
    Cenario: imagesFromPaths com e sem aspas, varios caminhos, inexistente, nao imagem e arquivo grande
      Entao um caminho vira [Image #1] com anexo PNG, aspas e varios caminhos viram [Image #1] e [Image #2]
      Entao inexistente, PDF e arquivo de mais de 20 MB ficam como texto
    Cenario: gancho __pinkPasteImage devolve [Image #n] e o handler "input" troca o marcador
      Entao sem agente externo o marcador vira anexo de imagem
      Entao com __pinkExternalAgent ligado o caminho fica como texto
    Cenario: o Editor do chunk compilado mostra [Image #1] ao colar um caminho de imagem
      Dado o pacote out/work/package com o patch paste-image-path-marker
      Entao handlePaste de caminho de imagem insere [Image #1]; texto comum entra como esta

  Funcionalidade: nome do modelo externo (1.0.85)
    Cenario: sonnet e claude-sonnet-5-5 viram sonnet; gpt-6.1-terra e vazio ficam como estao
      Entao externalModelName devolve sonnet, sonnet, opus, haiku, gpt-6.1-terra e vazio
      Entao modelLabel mostra "claude · sonnet"

  Funcionalidade: lateral com altura (1.0.86 e 1.0.87)
    Cenario: altura de sobra mostra cartao de 4 linhas com respiro
      Entao o cartao ativo tem respiro, nome, estado e respiro; sem ";" final no codigo de cor
      Entao os hits de select nas linhas de respiro apontam para a sessao certa
    Cenario: menos altura cai para 2 linhas e depois para 1
    Cenario: mais sessoes que linhas nao estoura e o "+" fica visivel
"""

from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
import sys
import time
import zlib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"
FAKE = ROOT / "tests" / "pink_mux_argv_child.mjs"
PKG = Path(os.environ.get("TIFA_PKG", ROOT / "out" / "work" / "package"))


def _node() -> str:
    node = shutil.which("node")
    assert node, "node nao encontrado"
    return node


def _json(texto: str) -> dict:
    linhas = [linha for linha in texto.splitlines() if linha.startswith("{")]
    assert linhas, f"driver sem saida JSON:\n{texto[-800:]}"
    return json.loads(linhas[-1])


def _driver(nome: str, *args: str) -> dict:
    r = subprocess.run([_node(), str(ROOT / "tests" / nome), *args], capture_output=True, text=True, encoding="utf-8", timeout=120)
    return _json(r.stdout)


def _png(path: Path) -> None:
    raw = b"\x00\xff\x00\x00"

    def chunk(tag: bytes, data: bytes) -> bytes:
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


# ---------- 1.0.83: protecao do V8 no mux ----------

def _filhos_com(tmp_path: Path, args: list[str], extra_env: dict[str, str] | None = None) -> list[dict]:
    winpty = pytest.importorskip("winpty")
    sessions = tmp_path / "sessoes"
    sessions.mkdir(exist_ok=True)
    log = tmp_path / "filho.log"
    work = tmp_path / "work"
    work.mkdir(exist_ok=True)
    keep = {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.update({
        "HOME": str(tmp_path), "USERPROFILE": str(tmp_path), "TERM": "xterm-256color", "COLORTERM": "truecolor",
        "PINK_CODING_AGENT_SESSION_DIR": str(sessions), "PINK_MUX_CLI": str(FAKE), "PINK_FAKE_LOG": str(log),
        **(extra_env or {}),
    })
    proc = winpty.PtyProcess.spawn([_node(), *args, str(MUX)], cwd=str(work), env=env, dimensions=(30, 120))
    try:
        deadline = time.time() + 20
        while time.time() < deadline and not (log.exists() and log.read_text(encoding="utf-8").strip()):
            time.sleep(0.25)
    finally:
        try:
            proc.terminate(force=True)
        except Exception:
            pass
    return [json.loads(linha) for linha in log.read_text(encoding="utf-8").splitlines()] if log.exists() else []


WIN = sys.platform == "win32"


@pytest.mark.skipif(not WIN, reason="sessao de teste usa ConPTY (pywinpty)")
def test_v8_sem_opcao_liga_as_duas_flags(tmp_path: Path) -> None:
    filhos = _filhos_com(tmp_path, [])
    assert filhos, "o filho falso nao foi aberto"
    args = filhos[0]["execArgv"]
    assert args.count("--no-maglev") == 1, args
    assert args.count("--max-opt=1") == 1, args


@pytest.mark.skipif(not WIN, reason="sessao de teste usa ConPTY (pywinpty)")
def test_v8_opcao_ja_informada_nao_duplica(tmp_path: Path) -> None:
    filhos = _filhos_com(tmp_path, ["--no-maglev", "--max-opt=1"])
    assert filhos, "o filho falso nao foi aberto"
    args = filhos[0]["execArgv"]
    assert args.count("--no-maglev") == 1, args
    assert args.count("--max-opt=1") == 1, args


@pytest.mark.skipif(not WIN, reason="sessao de teste usa ConPTY (pywinpty)")
def test_v8_guard_zero_desliga(tmp_path: Path) -> None:
    filhos = _filhos_com(tmp_path, [], {"PINK_V8_GUARD": "0"})
    assert filhos, "o filho falso nao foi aberto"
    args = filhos[0]["execArgv"]
    assert "--no-maglev" not in args and "--max-opt=1" not in args, args


# ---------- 1.0.83: pergunta do Codex com espaco ----------

def test_codex_pergunta_com_espaco_mapeia_resposta() -> None:
    out = _driver("tifa_codex_trim_driver.mjs", str(ROOT))
    assert out["espacoInicioFim"] == {"q1": {"answers": ["Card B"]}}, out
    assert out["semEspaco"] == {"q2": {"answers": ["Card A"]}}, out
    assert out["espacoSoFim"] == {"q3": {"answers": ["Nao"]}}, out


# ---------- 1.0.84 e 1.0.88: imagem colada ----------

@pytest.fixture()
def imagens(tmp_path: Path) -> tuple[Path, Path]:
    pasta = tmp_path / "imagens"
    pasta.mkdir()
    _png(pasta / "teste imagem.png")
    grande = pasta / "grande.png"
    with open(grande, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.truncate(21 * 1024 * 1024)
    return pasta, grande


def test_imagens_colada_e_caminhos(imagens: tuple[Path, Path]) -> None:
    pasta, grande = imagens
    out = _driver("tifa_pink_ui_driver.mjs", str(ROOT), str(pasta), str(grande))
    assert out["semAspas"]["n"] == 1 and out["semAspas"]["text"] == "[Image #1]", out
    assert out["comAspas"]["n"] == 1 and out["aspasSimples"]["n"] == 1, out
    assert out["varios"]["text"] == "veja [Image #1] e [Image #2] ok" and out["varios"]["n"] == 2, out
    assert out["inexistente"] is None and out["naoImagem"] is None and out["grande"] is None, out
    assert out["colaCaminho"] and out["colaComAspas"] and out["colaComEspacos"], out
    # undefined some do JSON: a chave falta, o que conta e o valor ausente
    assert out.get("colaInexistente") is None and out.get("colaNaoImagem") is None and out.get("colaGrande") is None, out
    assert out["marcadorDevolvido"] == "[Image #1]", out
    assert out["inputComMarcador"]["action"] == "transform" and len(out["inputComMarcador"]["images"]) == 1, out
    assert out["inputCaminhoDigitado"]["action"] == "transform" and len(out["inputCaminhoDigitado"]["images"]) == 1, out
    assert out["externoMarcadorDevolvido"] == "[Image #1]", out
    assert out["externoInput"]["action"] == "transform" and not out["externoInput"].get("images"), out
    assert out["externoInput"]["text"].startswith('"') and out["externoInput"]["text"].endswith(" explique"), out
    assert out["externoCaminhoDigitado"] == {"action": "continue"}, out


@pytest.mark.skipif(not (PKG / "dist" / "bundle" / "chunks" / "chunk-T726RZZU.js").exists(), reason="pacote 1.0.88 nao gerado")
def test_editor_do_chunk_cola_caminho_como_imagem(imagens: tuple[Path, Path]) -> None:
    pasta, _ = imagens
    out = _driver("tifa_paste_editor_driver.mjs", str(PKG), str(pasta / "teste imagem.png"))
    assert out["gancho"] == ["[Image #1]"], out
    assert out["textoComum"] == ["oi mundo"], out
    assert out["semGancho"] and out["semGancho"][0].endswith("teste imagem.png"), out


# ---------- 1.0.85: nome do modelo externo ----------

def test_nome_do_modelo_externo(imagens: tuple[Path, Path]) -> None:
    pasta, grande = imagens
    out = _driver("tifa_pink_ui_driver.mjs", str(ROOT), str(pasta), str(grande))
    nomes = out["nomes"]
    assert nomes["sonnet"] == "sonnet" and nomes["claudeSonnet"] == "sonnet", nomes
    assert nomes["opus"] == "opus" and nomes["haiku"] == "haiku", nomes
    assert nomes["gpt"] == "gpt-6.1-terra" and nomes.get("vazio") is None and nomes.get("nulo") is None, nomes
    assert out["externalModel"] == "claude · sonnet", out


# ---------- 1.0.86 e 1.0.87: lateral com altura ----------

def _lateral(caso: str) -> dict:
    return _driver("tifa_sidebar_driver.mjs", str(ROOT))[caso]


def test_lateral_altura_de_sobra_mostra_cartao_de_4_linhas_com_respiro() -> None:
    roomy = _lateral("roomy")
    linhas = [l["text"] for l in roomy["lines"]]
    # 1.0.116 (CHANGELOG): horario, ☆ e × subiram para a linha de cima do nome; linha 1 e linha 5 sao respiro
    assert linhas[1].strip() == "", linhas
    assert linhas[2].startswith("▌") and linhas[2].rstrip().endswith("☆ ×"), linhas
    assert "sessao1" in linhas[3] and "pasta1" in linhas[4], linhas
    assert linhas[5].strip("▌ ") == "", linhas
    assert all(not l["raw"].count(";m") for l in roomy["lines"]), "codigo de cor com ';' final"
    hits = roomy["hits"]
    # 1.0.116: na linha do horario a area de selecionar termina onde comecam ☆ (pin) e × (close)
    assert {"y": 2, "from": 0, "to": 22, "action": "select:0"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits
    assert {"y": 2, "from": 22, "to": 26, "action": "pin:0"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits
    assert {"y": 2, "from": 26, "to": 30, "action": "close:0"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits
    assert {"y": 5, "from": 0, "to": 30, "action": "select:0"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits
    assert {"y": 7, "from": 0, "to": 22, "action": "select:1"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits
    assert {"y": 10, "from": 0, "to": 30, "action": "select:1"} in [{k: h[k] for k in ("y", "from", "to", "action")} for h in hits], hits


def test_lateral_altura_menor_cai_para_2_e_depois_1_linha() -> None:
    tall = _lateral("tall")
    um = _lateral("um")
    assert "sessao1" in tall["lines"][3]["text"] and "pasta1" in tall["lines"][4]["text"], tall["lines"][:5]  # 1.0.107: card grande com rolagem
    assert "sessao1" in um["lines"][2]["text"] and "pasta1" not in "".join(l["text"] for l in um["lines"]), um["lines"]
    assert len(um["lines"]) == um["rows"], um["rows"]


def test_lateral_mais_sessoes_que_linhas_nao_estoura() -> None:
    muitos = _lateral("muitos")
    assert len(muitos["lines"]) == muitos["rows"], muitos["rows"]
    assert "+ nova" in muitos["lines"][-2]["text"] and "sair" in muitos["lines"][-1]["text"], muitos["lines"][-3:]
