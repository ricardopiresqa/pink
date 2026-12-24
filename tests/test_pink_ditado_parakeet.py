# ruff: noqa: E501
"""Ditado, criterios 5 e 6 (tarefa de ditado, Pink).

5: quem tem o Parakeet antigo recebe o aviso (PT, ES, EN) e nada e apagado sem o ok: arquivos intactos antes, depois do
   aviso, depois de uma recusa, depois de uma falha, e so saem depois de uma instalacao conferida com removeOld=true.
6: o texto da instalacao cita o modelo e o motor novos nos tres idiomas; "Parakeet" so aparece onde fala da instalacao antiga.

Pasta temporaria, HF_HOME e PINK_CODING_AGENT_DIR isolados; rede proibida (fetcher falha ou devolve bytes de teste).
"""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MIC = (ROOT / "extensions" / "pink-microfone.ts").as_uri()  # a prova de falha aponta para uma copia mutada via PINK_MIC_TS
import os  # noqa: E402

MIC = os.environ.get("PINK_MIC_TS") or MIC

DRIVER = r"""
const [micUrl, home, hf, lang] = process.argv.slice(1);
const fs = await import("node:fs");
const path = await import("node:path");
const crypto = await import("node:crypto");
process.env.PINK_CODING_AGENT_DIR = home;
process.env.HF_HOME = hf;
process.env.PINK_LANG = lang;
const mic = await import(micUrl);
const out = { lang };
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const dirOld = path.join(mic.micDir({ PINK_CODING_AGENT_DIR: home }), "model");
for (const f of mic.OLD_MODEL_FILES) { fs.mkdirSync(dirOld, { recursive: true }); fs.writeFileSync(path.join(dirOld, f), "parakeet " + f); }
const snap = () => !fs.existsSync(dirOld) ? { SUMIU: true } : Object.fromEntries(fs.readdirSync(dirOld).sort().map((f) => { const p = path.join(dirOld, f); const st = fs.statSync(p); return [f, [st.size, st.mtimeMs, sha(fs.readFileSync(p))]]; }));
const oldAntes = snap();
out.oldPresente = mic.hasOldModel({ PINK_CODING_AGENT_DIR: home });

// o comando /microfone, como o Pink o registra
let handler;
mic.default({ registerCommand: (name, def) => { if (name === "microfone") handler = def.handler; }, on() {} });
const notes = [];
const confirms = [];
let answer = false;
const ctx = { ui: { notify: (text, level) => notes.push([text, level]), confirm: async (title, body) => { confirms.push([title, body]); return answer; } } };

await handler("status", ctx);
out.statusTexto = notes.at(-1)[0];
out.depoisDoAviso = JSON.stringify(snap()) === JSON.stringify(oldAntes);

answer = false;
await handler("instalar", ctx);  // recusa: confirm devolve false
out.confirmTitulo = confirms.at(-1)[0];
out.confirmCorpo = confirms.at(-1)[1];
out.recusaTexto = notes.at(-1)[0];
out.depoisDaRecusa = JSON.stringify(snap()) === JSON.stringify(oldAntes);

// instalacao direta, sem rede: falha, sucesso sem removeOld, sucesso com removeOld
const env = { PINK_CODING_AGENT_DIR: home, HF_HOME: hf };
const touch = (file) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, "x"));
const fakeNpm = (cmd, args, opts) => { for (const name of mic.ENGINE) touch(path.join(opts.cwd, "node_modules", name, "package.json")); touch(path.join(opts.cwd, "node_modules", "decibri", "models", "silero_vad.onnx")); return { status: 0 }; };
const bytes = Buffer.from("modelo de teste do ditado");
mic.MODEL.sha256 = sha(bytes);
const bodyOk = () => ({ ok: true, status: 200, body: ReadableStream.from((async function* () { yield new Uint8Array(bytes); })()) });
let fetched = 0;
const falha = async () => { fetched++; throw new Error("rede proibida"); };
out.falhaMsg = await mic.install({ env, fetcher: falha, sync: fakeNpm, probe: async () => {}, removeOld: true });
out.depoisDaFalha = JSON.stringify(snap()) === JSON.stringify(oldAntes);
out.semRedeNaFalha = fetched;
out.sucessoSemRemover = await mic.install({ env, fetcher: async () => bodyOk(), sync: fakeNpm, probe: async () => {}, removeOld: false });
out.depoisDoSucessoSemRemover = JSON.stringify(snap()) === JSON.stringify(oldAntes);
out.sucessoComRemover = await mic.install({ env, fetcher: async () => bodyOk(), sync: fakeNpm, probe: async () => {}, removeOld: true });
out.antigoSaiuNoSucesso = !fs.existsSync(dirOld);
console.log(JSON.stringify(out));
"""


def _roda(home: Path, hf: Path, lang: str) -> dict:
    done = subprocess.run(["node", "--input-type=module", "-e", DRIVER, MIC, str(home), str(hf), lang],
                          capture_output=True, text=True, encoding="utf-8", timeout=180, check=False)
    assert done.returncode == 0, done.stderr[-1500:]
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def resultados(tmp_path_factory: pytest.TempPathFactory) -> dict:
    base = tmp_path_factory.mktemp("ditado-parakeet")
    return {lang: _roda(base / lang / "pink", base / lang / "hf", lang) for lang in ("pt", "es", "en")}


CASOS = {
    "pt": {"status": "Há um modelo novo", "recusa": "Instalação cancelada.", "corpo": "Parakeet antigo", "titulo": "Instalar o microfone do Pink?"},
    "es": {"status": "Hay un modelo nuevo", "recusa": "Instalación cancelada.", "corpo": "Parakeet antiguo", "titulo": "¿Instalar el micrófono de Pink?"},
    "en": {"status": "There is a new model", "recusa": "Installation cancelled.", "corpo": "old Parakeet", "titulo": "Install Pink's microphone?"},
}


@pytest.mark.parametrize("lang", ["pt", "es", "en"])
def test_criterio_5_aviso_no_idioma_e_arquivos_intactos(resultados, lang):
    r = resultados[lang]
    assert r["oldPresente"] is True, "a instalacao antiga existe no teste"
    assert CASOS[lang]["status"] in r["statusTexto"], r["statusTexto"]
    assert r["depoisDoAviso"] is True, "o aviso nao mexe em nada"
    assert r["confirmTitulo"] == CASOS[lang]["titulo"]
    assert CASOS[lang]["corpo"] in r["confirmCorpo"], "a pergunta de instalar avisa que o antigo sai so depois do sim"
    assert CASOS[lang]["recusa"] in r["recusaTexto"]
    assert r["depoisDaRecusa"] is True, "a recusa nao apaga nada"


@pytest.mark.parametrize("lang", ["pt", "es", "en"])
def test_criterio_5_falha_e_sucesso_sem_ok_nao_apagam(resultados, lang):
    r = resultados[lang]
    assert r["semRedeNaFalha"] == 1, "a falha veio do download (rede proibida)"
    assert r["depoisDaFalha"] is True, "falha da instalacao nao apaga o Parakeet, mesmo com removeOld"
    assert r["depoisDoSucessoSemRemover"] is True, "sucesso sem removeOld nao apaga o Parakeet"


@pytest.mark.parametrize("lang", ["pt", "es", "en"])
def test_criterio_5_so_sai_depois_da_instalacao_conferida(resultados, lang):
    assert resultados[lang]["antigoSaiuNoSucesso"] is True


@pytest.mark.parametrize("lang", ["pt", "es", "en"])
def test_criterio_6_texto_cita_modelo_e_motor_novos(resultados, lang):
    corpo = resultados[lang]["confirmCorpo"]
    for termo in ("Cohere Transcribe 2.0 Nano", "transcribe-cpp", "sherpa-onnx-node", "decibri", "Apache-2.0", "MIT"):
        assert termo in corpo, f"{termo} falta no texto ({lang})"
    assert "Parakeet" in corpo  # so no trecho da instalacao antiga
    sem_o_trecho_antigo = corpo.replace(CASOS[lang]["corpo"], "")
    assert "Parakeet" not in sem_o_trecho_antigo, "o nome antigo so aparece onde fala da instalacao anterior"
