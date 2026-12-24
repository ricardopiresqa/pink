# ruff: noqa: E501
"""Ditado, criterio 2: reaproveitar o modelo que o Handy ja baixou (tarefa de ditado, Pink).

Tudo em pasta temporaria: o cache do Handy e falso (HF_HOME isolado) e o hash esperado e trocado so no processo do driver
(MODEL.sha256 e exportado e mutavel). A rede e proibida: o fetcher conta chamadas e falha. Nunca toca na pasta real do Handy.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MIC = os.environ.get("PINK_MIC_TS") or (ROOT / "extensions" / "pink-microfone.ts").as_uri()  # a prova de falha aponta para uma copia mutada
REV = "e964315c3683c5c767418452ccce0819f455ac11"
FILE = "cohere-transcribe-2.0-nano-Q8_0.gguf"
REPO_DIR = "models--handy-computer--cohere-transcribe-2.0-nano-gguf"

DRIVER = r"""
const [micUrl, home, hfHome, sha, modo] = process.argv.slice(1);
const fs = await import("node:fs");
const path = await import("node:path");
const mic = await import(micUrl);
mic.MODEL.sha256 = sha;  // hash esperado do teste (so neste processo)
const env = { PINK_CODING_AGENT_DIR: home, HF_HOME: hfHome };
const handy = mic.handyCopy(env);
const out = { handy };
let fetched = 0;
const fetcher = async () => { fetched++; throw new Error("rede proibida nesta prova"); };
const touch = (file) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, "x"));
const fakeNpm = (cmd, args, opts) => { for (const name of mic.ENGINE) touch(path.join(opts.cwd, "node_modules", name, "package.json")); touch(path.join(opts.cwd, "node_modules", "decibri", "models", "silero_vad.onnx")); return { status: 0 }; };
out.msg = await mic.install({ env, fetcher, sync: fakeNpm, probe: async () => {} });
out.fetched = fetched;
out.installed = mic.installed(env);
out.modelo = path.join(mic.micDir(env), "cohere", mic.MODEL.file);
console.log(JSON.stringify(out));
"""


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _roda(home: Path, hf: Path, sha: str) -> dict:
    done = subprocess.run(["node", "--input-type=module", "-e", DRIVER, MIC, str(home), str(hf), sha, "x"],
                          capture_output=True, text=True, encoding="utf-8", timeout=180, check=False)
    assert done.returncode == 0, done.stderr[-1500:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def _cache_do_handy(hf: Path, data: bytes) -> Path:
    arquivo = hf / "hub" / REPO_DIR / "snapshots" / REV / FILE
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    arquivo.write_bytes(data)
    return arquivo


def _estado(arquivo: Path) -> tuple:
    st = arquivo.stat()
    return (st.st_size, st.st_mtime_ns, st.st_nlink, _sha(arquivo.read_bytes()))


def test_hash_certo_reaproveita_sem_rede_e_copia_sem_mexer_no_handy(tmp_path: Path) -> None:
    conteudo = b"modelo do handy - prova" * 1000
    hf, home = tmp_path / "hf", tmp_path / "pink"
    handy = _cache_do_handy(hf, conteudo)
    antes = _estado(handy)
    ino_antes = handy.stat().st_ino
    out = _roda(home, hf, _sha(conteudo))
    assert out["installed"] is True, out["msg"]
    assert out["fetched"] == 0, "nenhuma chamada de rede"
    assert _estado(handy) == antes, "arquivo do Handy: mesmos bytes, mesma data e mesma contagem de links"
    assert handy.stat().st_ino == ino_antes
    copia = Path(out["modelo"])
    assert copia.read_bytes() == conteudo
    assert copia.stat().st_ino != ino_antes, "o Pink tem uma COPIA (inode diferente), nao um link"
    assert copia.stat().st_nlink == 1


def test_arquivo_do_handy_com_hash_errado_nao_e_usado(tmp_path: Path) -> None:
    hf, home = tmp_path / "hf", tmp_path / "pink"
    handy = _cache_do_handy(hf, b"arquivo do handy corrompido")
    antes = _estado(handy)
    out = _roda(home, hf, _sha(b"o que o Pink espera"))
    assert out["fetched"] == 1, "com hash errado o Pink tenta baixar em vez de usar o arquivo do Handy"
    assert out["installed"] is False
    assert not Path(out["modelo"]).exists(), "nada do arquivo errado entrou no Pink"
    assert _estado(handy) == antes, "o arquivo do Handy continua como estava"


def test_sem_arquivo_do_handy_baixa_uma_vez(tmp_path: Path) -> None:
    hf, home = tmp_path / "hf", tmp_path / "pink"
    out = _roda(home, hf, _sha(b"qualquer"))
    assert out["fetched"] == 1
    assert out["installed"] is False
