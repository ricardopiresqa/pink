"""Card 1dfwh7kn5kw (pink-bash-timeout-padrao): o limite de 120 s no PINK REAL (dist/bundle/cli.js), em TUI.

Por que TUI e nao o modulo: a extensao pink-shell-bg.ts e o bash recebem os modulos EMBUTIDOS do bundle; uma copia
importada de dist/index.js ou dist/core/tools/bash.js nao tem o patch (rebrand.json: bash-timeout-default). Por isso o
teste sobe o cli.js de verdade, com HOME isolada, e um provedor falso que pede UM comando e depois responde "ok".

Cenarios (Gherkin):
  Cenario: primeiro plano, bash, sem timeout, comando de 140 s
    Quando o modelo chama bash sem timeout
    Entao o resultado chega ao modelo em cerca de 120 s com "Command timed out after 120 seconds" e sem "fim-140"
  Cenario: segundo plano, bash, sem timeout, comando de 140 s
    Quando o modelo chama bash com run_in_background e sem timeout
    Entao o aviso chega em cerca de 140 s, com "terminou." no cabecalho (sem "terminou com erro") e "fim-140" no corpo
  Cenario: primeiro plano, powershell, sem timeout, comando de 140 s
    Entao o resultado chega em cerca de 120 s com "timed out after 120 seconds"
  Cenario: segundo plano, powershell, sem timeout, comando de 140 s
    Entao o aviso chega em cerca de 140 s, com "terminou." no cabecalho e "fim-140" no corpo
  Cenario: segundo plano, bash, com timeout 5, comando de 30 s
    Entao o aviso chega em cerca de 5 s com "timed out after 5 seconds"
  Cenario: primeiro plano, bash, com timeout 5, comando de 30 s
    Entao o resultado chega em cerca de 5 s com "timed out after 5 seconds"

Padrao: o pacote construido a partir da arvore e instalado numa pasta temporaria (fixture `cli` de test_f50), igual aos
outros testes do Pink; a suite roda na mesma versao do codigo, em qualquer maquina. PINK_CLI_JS aponta outro cli.js,
so para a prova vermelha contra o 1.0.118 instalado. As seis rodadas rodam em duas filas (no maximo 2 TUIs ao mesmo
tempo). Nenhuma escrita fora da HOME temporaria de cada rodada.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path[:0] = [str(Path(__file__).resolve().parent)]
from f50_tui_probe import run_tui  # noqa: E402
from test_f50 import built, cli  # noqa: E402,F401 - fixtures: pacote construido e instalado em pasta temporaria

TIMES_OUT_120 = "Command timed out after 120 seconds"
SLEEP_140 = "uname -s; sleep 140; echo fim-140"

# modo: (ferramenta, parametros, segundos de espera na TUI, instante esperado do resultado em s, tolerancia)
MODES = {
    "bash-frente": ("bash", {"command": SLEEP_140}, 165.0, 120, 12),
    "bash-fundo": ("bash", {"command": SLEEP_140, "run_in_background": True}, 165.0, 140, 12),
    "ps-frente": ("powershell", {"command": "Start-Sleep -Seconds 140; 'fim-140'"}, 165.0, 120, 12),
    "ps-fundo": ("powershell", {"command": "Start-Sleep -Seconds 140; 'fim-140'", "run_in_background": True}, 165.0, 140, 12),
    "bash-fundo-5": ("bash", {"command": "sleep 30; echo fim-30", "timeout": 5, "run_in_background": True}, 25.0, 5, 8),
    "bash-frente-5": ("bash", {"command": "sleep 30; echo fim-30", "timeout": 5}, 25.0, 5, 8),
}


def serve(tool: str, params: dict):
    """Provedor falso: a 1a chamada pede a ferramenta com os parametros; depois responde 'ok'. Guarda (t, ultima mensagem)."""
    log: list[tuple[float, str]] = []
    estado = {"t0": None}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *args):  # silencia o log do http.server
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["content-length"])))
            msgs = body["messages"]
            nomes = [t["function"]["name"] for t in body.get("tools", [])]
            chama = tool in nomes and estado["t0"] is None
            if chama:
                estado["t0"] = time.time()
            elif estado["t0"] is not None:
                conteudo = msgs[-1]["content"]  # o aviso de segundo plano vem como lista de partes {type, text}
                if isinstance(conteudo, list):
                    conteudo = "\n".join(p.get("text", "") for p in conteudo if isinstance(p, dict))
                log.append((round(time.time() - estado["t0"], 1), str(conteudo)))
            delta = {"role": "assistant", "tool_calls": [{"index": 0, "id": "c1", "type": "function", "function": {"name": tool, "arguments": json.dumps(params)}}]} if chama else {"role": "assistant", "content": "ok"}
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.end_headers()
            for d, f in ((delta, None), ({}, "tool_calls" if chama else "stop")):
                self.wfile.write(b"data: " + json.dumps({"id": "x", "object": "chat.completion.chunk", "created": 1, "model": "ok", "choices": [{"index": 0, "delta": d, "finish_reason": f}]}).encode() + b"\n\n")
            self.wfile.write(b"data: [DONE]\n\n")

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, log, estado


def rodada(modo: str, base: Path, cli_js: Path) -> dict:
    tool, params, espera, _t, _tol = MODES[modo]
    home = base / modo
    (home / ".pink" / "agent").mkdir(parents=True)
    srv, log, estado = serve(tool, params)
    (home / ".pink" / "agent" / "models.json").write_text(json.dumps({"providers": {"fake": {"baseUrl": f"http://127.0.0.1:{srv.server_port}/v1", "api": "openai-completions", "apiKey": "fake", "models": [{"id": "ok"}]}}}), encoding="utf-8")
    (home / ".pink" / "agent" / "settings.json").write_text(json.dumps({"defaultProvider": "fake", "defaultModel": "ok"}), encoding="utf-8")
    ambiente = {"PINK_LANG": "pt", **{k: os.environ[k] for k in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432") if k in os.environ}}
    try:
        telas = run_tui(cli_js, home, [(None, 8.0), ("rode o comando", 1.0), ("\r", espera)], extra_env=ambiente, columns=130, rows=40)
    finally:
        srv.shutdown()
    return {"chamou": estado["t0"] is not None, "log": log, "tela": telas[-1]}


@pytest.fixture(scope="module")
def rodadas(cli: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    cli_js = Path(os.environ["PINK_CLI_JS"]) if os.environ.get("PINK_CLI_JS") else cli  # troca opcional, para a prova vermelha
    assert cli_js.is_file(), f"cli.js nao encontrado: {cli_js}"
    base = tmp_path_factory.mktemp("bash-timeout-bundle")
    ordem = ["bash-frente", "bash-fundo", "ps-frente", "ps-fundo", "bash-fundo-5", "bash-frente-5"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        resultados = dict(zip(ordem, pool.map(lambda m: rodada(m, base, cli_js), ordem)))
    return resultados


def corpo(conteudo: str) -> str:
    """Aviso de segundo plano ("Processo em segundo plano ...") traz o comando no cabecalho (1a linha); so o corpo conta.
    Resultado de primeiro plano nao tem cabecalho: vale o texto inteiro."""
    if conteudo.startswith("Processo em segundo plano"):
        return conteudo.split("\n", 1)[1] if "\n" in conteudo else ""
    return conteudo


def confere(r: dict, texto: str, instante: int, tolerancia: int, ausente: str | None, sucesso: bool = False) -> None:
    assert r["chamou"], "o modelo nao chegou a pedir a ferramenta"
    achado = next(((t, c) for t, c in r["log"] if texto in corpo(c)), None)
    assert achado is not None, f"nenhuma mensagem com {texto!r} no corpo; mensagens: {r['log'][-3:]}"
    t, conteudo = achado
    assert abs(t - instante) <= tolerancia, f"chegou em {t}s, esperado perto de {instante}s"
    if sucesso:
        cabecalho = conteudo.split("\n", 1)[0]
        assert "terminou." in cabecalho and "terminou com erro" not in cabecalho, cabecalho
    if ausente:
        assert ausente not in corpo(conteudo), conteudo[:400]


def test_primeiro_plano_bash_para_em_120(rodadas: dict) -> None:
    confere(rodadas["bash-frente"], TIMES_OUT_120, 120, 12, "fim-140")


def test_segundo_plano_bash_sem_timeout_termina_em_140(rodadas: dict) -> None:
    confere(rodadas["bash-fundo"], "fim-140", 140, 12, TIMES_OUT_120, sucesso=True)


def test_primeiro_plano_powershell_para_em_120(rodadas: dict) -> None:
    confere(rodadas["ps-frente"], "timed out after 120 seconds", 120, 12, "fim-140")


def test_segundo_plano_powershell_sem_timeout_termina_em_140(rodadas: dict) -> None:
    confere(rodadas["ps-fundo"], "fim-140", 140, 12, "timed out", sucesso=True)


def test_segundo_plano_com_timeout_5_vale_o_informado(rodadas: dict) -> None:
    confere(rodadas["bash-fundo-5"], "timed out after 5 seconds", 5, 8, None)


def test_primeiro_plano_com_timeout_5_vale_o_informado(rodadas: dict) -> None:
    confere(rodadas["bash-frente-5"], "timed out after 5 seconds", 5, 8, None)


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
