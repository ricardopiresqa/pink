# ruff: noqa: E501
"""Card 1dfwh7kja90 - turno que termina sem resposta (extensions/pink-notify.ts, silentTurn) e subagente vazio.

O driver roda o modulo do pacote construido no Node (type stripping), com um pi falso que guarda os handlers e um ctx
que registra ui.notify. Nenhum modelo e chamado: as mensagens do assistente sao montadas no formato do pi.

# criterio 1 - turno que termina sem texto mostra aviso visivel, com o motivo quando conhecido
Funcionalidade: aviso de turno sem resposta
  Cenario: execucao sem mensagem do assistente (so mensagens de extensao)
    Dado que a execucao termina so com a mensagem do usuario
    Entao nenhum aviso (nao e turno que falhou; erro de provedor chega como assistente com stopReason "error")
  Cenario: ctx.ui.notify que lanca
    Dado que a tela lanca ao mostrar o aviso, com foco fora e a notificacao do sistema ativa
    Entao o agent_settled nao lanca e a notificacao do sistema sai uma vez
  Cenario: erro do provedor
    Dado que a ultima mensagem tem stopReason "error" e errorMessage "Free usage limit reached"
    Entao o aviso diz "erro do provedor: Free usage limit reached."
  Cenario: limite de tokens de saida
    Dado que a ultima mensagem tem stopReason "length" e nenhum texto
    Entao o aviso diz "o limite de tokens de saída acabou antes do texto."
  Cenario: parou depois de chamar ferramenta
    Dado que a ultima mensagem tem uma parte toolCall e nenhum texto
    Entao o aviso diz "parou depois de chamar ferramenta, sem texto final."
  Cenario: so raciocinou
    Dado que a ultima mensagem tem so uma parte thinking
    Entao o aviso diz "o modelo só raciocinou e terminou sem texto."
  Cenario: resto (texto so com espacos)
    Dado que a ultima mensagem tem texto vazio ou so espacos
    Entao o aviso diz "o modelo terminou sem texto."

# criterio 3 - turno normal com resposta nao mostra aviso
  Cenario: texto na ultima mensagem
    Dado que a ultima mensagem tem texto "pronto"
    Entao nenhum aviso
  Cenario: texto com erro depois
    Dado que a ultima mensagem tem texto e stopReason "error"
    Entao nenhum aviso (o texto ja foi mostrado)
  Cenario: interrompido pela pessoa
    Dado que a execucao termina com stopReason "aborted" e sem texto, e o agent_settled chega com aborted true
    Entao nenhum aviso
  Cenario: aborted sem o flag no agent_settled
    Dado que a ultima mensagem tem stopReason "aborted" e sem texto
    Entao nenhum aviso (silentTurn devolve undefined)

# nova tentativa automatica
  Cenario: erro seguido de tentativa com resposta
    Dado que o agent_end traz erro, depois agent_start, agent_end com texto e agent_settled
    Entao nenhum aviso
  Cenario: erro seguido de tentativa sem texto
    Dado que a tentativa tambem termina com erro, sem texto
    Entao o aviso traz o motivo da ultima tentativa

# sem interface
  Cenario: sem hasUI nao ha aviso
    Dado que ctx.hasUI e false e o turno termina sem texto
    Entao nenhum aviso

# criterio 2 - subagente nunca fica em silencio
  Cenario: subagente nao registra o aviso do turno (PINK_SUBAGENT)
    Dado que PINK_SUBAGENT esta definido
    Entao nenhum handler e registrado e nenhum aviso sai
  Cenario: subagente sem texto vira Status: blocked com resposta vazia
    Dado que o subagente termina com exitCode 0 e sem mensagens
    Quando blockedNote e chamado com stopReason "empty"
    Entao a nota traz "Status: blocked" e "resposta vazia: o subagente terminou sem texto"

# criterio 4 - versao e changelog
  Cenario: versao 1.0.60 no rebrand.json, no pacote e no CHANGELOG
    Entao as tres versoes batem e "## [1.0.60]" esta no CHANGELOG.md
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tests")]

from test_f50 import built, cli, package_dir  # noqa: E402, F401 - fixtures do pacote construido

DRIVER = r"""
import fs from "node:fs";
import path from "node:path";
const [notifyUrl, bgUrl, root] = process.argv.slice(1);
const notify = await import(notifyUrl);
const bg = await import(bgUrl);
const t = 1000000;
const out = {};
const asst = (stopReason, content = [], errorMessage) => ({ role: "assistant", stopReason, content, errorMessage });
const text = (s) => ({ type: "text", text: s });
const end = (...messages) => ["agent_end", { messages }];
const run = async (steps, { hasUI = true, env = {} } = {}) => {
  const pink = { handlers: {}, on(e, f) { this.handlers[e] = f; }, registerCommand() {} };
  const calls = [];
  notify.notifyExtension(pink, {
    env: { PINK_CODING_AGENT_DIR: root, PINK_LANG: "pt", ...env },
    read: () => { throw new Error("sem arquivo"); }, write() {}, mkdir() {}, out: { write() {} }, run() {}, platform: "linux", now: () => t,
  });
  const ctx = { cwd: root, mode: "print", hasUI, ui: { notify: (message, level) => calls.push({ message, level }) } };
  for (const [name, arg] of steps) {
    if (name === "agent_settled") await pink.handlers.agent_settled?.(arg ?? {}, ctx);
    else await pink.handlers[name]?.(arg ?? {}, ctx);
  }
  return { calls, handlers: Object.keys(pink.handlers) };
};
const plain = ["agent_start"];
out.sem = await run([plain, end({ role: "user", content: "oi" }), ["agent_settled", {}]]);
out.erro = await run([plain, end(asst("error", [], "Free usage limit reached")), ["agent_settled", {}]]);
out.limite = await run([plain, end(asst("length")), ["agent_settled", {}]]);
out.ferramenta = await run([plain, end(asst("toolUse", [{ type: "toolCall", name: "read", arguments: {} }])), ["agent_settled", {}]]);
out.raciocinio = await run([plain, end(asst("stop", [{ type: "thinking", thinking: "hmm" }])), ["agent_settled", {}]]);
out.vazio = await run([plain, end(asst("stop", [text("   ")])), ["agent_settled", {}]]);
out.texto = await run([plain, end(asst("stop", [text("pronto")])), ["agent_settled", {}]]);
out.textoComErro = await run([plain, end(asst("error", [text("parcial")], "boom")), ["agent_settled", {}]]);
out.abortadoFlag = await run([plain, end(asst("aborted")), ["agent_settled", { aborted: true }]]);
out.abortadoSemFlag = await run([plain, end(asst("aborted")), ["agent_settled", {}]]);
out.retryOk = await run([plain, end(asst("error", [], "rate limit")), ["agent_start"], end(asst("stop", [text("agora foi")])), ["agent_settled", {}]]);
out.retryFalha = await run([plain, end(asst("error", [], "rate limit")), ["agent_start"], end(asst("error", [], "de novo"))  , ["agent_settled", {}]]);
out.semUi = await run([plain, end(asst("stop", [])), ["agent_settled", {}]], { hasUI: false });
out.subagente = await run([plain, end(asst("stop", [])), ["agent_settled", {}]], { env: { PINK_SUBAGENT: "1" } });
// notify que lanca: o aviso nao derruba o fim do turno, e a notificacao do sistema sai (foco fora, PowerShell falso)
{
  const pink = { handlers: {}, on(e, f) { this.handlers[e] = f; }, registerCommand() {} };
  const runs = [];
  let terminalInput;
  notify.notifyExtension(pink, {
    env: { PINK_CODING_AGENT_DIR: root, PINK_LANG: "pt" }, read: () => { throw new Error("sem arquivo"); }, write() {}, mkdir() {}, out: { write() {} },
    run: (cmd, args) => runs.push(cmd), platform: "win32", now: () => t,
  });
  const ctx = { cwd: root, mode: "tui", hasUI: true, ui: { onTerminalInput: (f) => { terminalInput = f; }, notify: () => { throw new Error("tela fechando"); } } };
  await pink.handlers.session_start({}, ctx);
  terminalInput("\x1b[O"); // foco fora
  await pink.handlers.agent_start({}, ctx);
  await pink.handlers.agent_end({ messages: [{ role: "assistant", stopReason: "error", content: [], errorMessage: "boom" }] }, ctx);
  let threw = false;
  try { await pink.handlers.agent_settled({}, ctx); } catch { threw = true; }
  out.notifyThrows = { threw, systemCalls: runs.length };
}
// execucao sem mensagem de assistente: nenhum aviso
out.semAssistente = await run([plain, end({ role: "user", content: "oi" }), ["agent_settled", {}]]);

out.blocked = bg.blockedNote({ agent: "scout", task: "x", exitCode: 0, messages: [], stderr: "", stopReason: "empty" });
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def silent_facts(package_dir: Path, tmp_path_factory: pytest.TempPathFactory) -> dict:
    node = shutil.which("node")
    assert node, "node not found"
    work = tmp_path_factory.mktemp("pink-silent")
    ext = package_dir / "extensions"
    sub = package_dir / "examples" / "extensions" / "subagent"
    for name in ("pink-notify.ts", "pink-i18n.ts", "pink-i18n-core.mjs"):
        shutil.copyfile(ext / name, work / name)
    shutil.copyfile(sub / "background.ts", work / "background.ts")
    root = tmp_path_factory.mktemp("pink-silent-root")
    done = subprocess.run(
        [node, "--input-type=module", "-e", DRIVER, (work / "pink-notify.ts").as_uri(), (work / "background.ts").as_uri(), str(root)],
        capture_output=True, text=True, encoding="utf-8", timeout=300, check=False, stdin=subprocess.DEVNULL,
    )
    assert done.returncode == 0, done.stderr[-800:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def _msgs(facts: dict, key: str) -> list[str]:
    return [c["message"] for c in facts[key]["calls"]]


PREFIX = "O turno terminou sem resposta: "


def test_execucao_sem_mensagem_do_assistente_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["sem"]["calls"] == []
    assert silent_facts["semAssistente"]["calls"] == []


def test_notify_que_lanca_nao_derruba_o_turno_nem_a_notificacao_do_sistema(silent_facts: dict) -> None:
    assert silent_facts["notifyThrows"] == {"threw": False, "systemCalls": 1}


def test_criterio_1_erro_do_provedor_mostra_a_mensagem(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "erro") == [PREFIX + "erro do provedor: Free usage limit reached."]


def test_criterio_1_limite_de_tokens_de_saida(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "limite") == [PREFIX + "o limite de tokens de saída acabou antes do texto."]


def test_criterio_1_parou_depois_de_chamar_ferramenta(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "ferramenta") == [PREFIX + "parou depois de chamar ferramenta, sem texto final."]


def test_criterio_1_so_raciocinou(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "raciocinio") == [PREFIX + "o modelo só raciocinou e terminou sem texto."]


def test_criterio_1_texto_so_com_espacos_cai_no_resto(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "vazio") == [PREFIX + "o modelo terminou sem texto."]


def test_criterio_3_turno_com_texto_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["texto"]["calls"] == []


def test_criterio_3_texto_seguido_de_erro_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["textoComErro"]["calls"] == []


def test_criterio_3_interrompido_pela_pessoa_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["abortadoFlag"]["calls"] == []
    assert silent_facts["abortadoSemFlag"]["calls"] == []  # silentTurn ja devolve undefined para aborted


def test_nova_tentativa_com_resposta_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["retryOk"]["calls"] == []


def test_nova_tentativa_sem_texto_avisa_com_o_motivo_da_ultima(silent_facts: dict) -> None:
    assert _msgs(silent_facts, "retryFalha") == [PREFIX + "erro do provedor: de novo."]


def test_sem_interface_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["semUi"]["calls"] == []


def test_criterio_2_subagente_nao_registra_nada_e_nao_avisa(silent_facts: dict) -> None:
    assert silent_facts["subagente"] == {"calls": [], "handlers": []}


def test_criterio_2_subagente_vazio_vira_status_blocked(silent_facts: dict) -> None:
    note = silent_facts["blocked"]
    assert "Status: blocked" in note and "resposta vazia: o subagente terminou sem texto" in note


def test_criterio_4_versao_batendo_em_rebrand_pacote_e_changelog(silent_facts: dict, package_dir: Path) -> None:
    spec = json.loads((ROOT / "rebrand.json").read_text(encoding="utf-8"))
    version = spec["package_json"]["set"]["version"]
    assert version == "1.0.60"
    built_pkg = json.loads((package_dir / "package.json").read_text(encoding="utf-8"))
    assert built_pkg["version"] == version
    assert f"## [{version}]" in (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
