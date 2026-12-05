"""pink-local-ai.ts: LM Studio e Ollama detectados ao abrir, com a janela de contexto do servidor (card 1dfwh7kj9v6)."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

EXT = Path(__file__).resolve().parents[1] / "extensions" / "pink-local-ai.ts"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(not NODE, reason="sem node")

# routes: url -> corpo JSON; url ausente = recusa de conexão (servidor fora)
DRIVER = """
import { pathToFileURL } from "node:url";
const m = await import(pathToFileURL(process.argv[2]).href);
const routes = JSON.parse(process.argv[4]);
const env = { PINK_CODING_AGENT_DIR: process.argv[3], ...JSON.parse(process.argv[5]) };
const calls = []; const seen = [];
const fetchImpl = async (url, init) => {
  seen.push([url, init.body ?? null]);
  const key = init.body ? url + " " + JSON.parse(init.body).model : url;
  if (!(key in routes)) throw new Error("ECONNREFUSED");
  const body = routes[key];
  return { ok: body !== "500", status: 500, json: async () => body };
};
await m.default({ registerProvider: (n, c) => calls.push([n, c]) }, { env, fetchImpl });
console.log(JSON.stringify({ calls: Object.fromEntries(calls), n: calls.length, seen }));
"""

LMS = "http://localhost:1234/api/v0/models"
OLL = "http://localhost:11434/api/tags"
SHOW = "http://localhost:11434/api/show"
LMS_BODY = {"data": [
    {"id": "qwen4-35b-a3b", "type": "vlm", "state": "loaded", "max_context_length": 1048576, "loaded_context_length": 131072},
    {"id": "tiny-llm", "type": "llm", "state": "not-loaded", "max_context_length": 32768},
    {"id": "huge-llm", "type": "llm", "state": "not-loaded", "max_context_length": 1048576},
    {"id": "text-embedding-nomic", "type": "embeddings", "state": "loaded", "max_context_length": 2048},
]}


def run(routes, models=None, env=None):
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        if models is not None:
            (d / "models.json").write_text(json.dumps(models))
        (d / "driver.mjs").write_text(DRIVER)
        out = subprocess.run([NODE, "--experimental-strip-types", str(d / "driver.mjs"), str(EXT), str(d), json.dumps(routes), json.dumps(env or {})],
                             capture_output=True, text=True, timeout=60)
        assert out.returncode == 0, out.stderr[-500:]
        return json.loads(out.stdout.strip().splitlines()[-1])


def by_id(cfg):
    return {m["id"]: m for m in cfg["models"]}


def test_lmstudio_models_get_the_server_context_and_vlm_takes_images_without_models_json():
    r = run({LMS: LMS_BODY})
    cfg = r["calls"]["lmstudio"]
    assert cfg["baseUrl"] == "http://localhost:1234/v1" and cfg["api"] == "openai-completions" and cfg["apiKey"] == "lm-studio"
    ms = by_id(cfg)
    assert list(ms) == ["qwen4-35b-a3b", "tiny-llm", "huge-llm"]  # embeddings fora
    assert ms["qwen4-35b-a3b"]["contextWindow"] == 131072 and ms["qwen4-35b-a3b"]["input"] == ["text", "image"]
    assert ms["tiny-llm"]["contextWindow"] == 32768 and ms["tiny-llm"]["input"] == ["text"]
    assert ms["huge-llm"]["contextWindow"] == 131072  # não carregado: máximo com teto
    assert ms["qwen4-35b-a3b"]["maxTokens"] == 16384 and ms["qwen4-35b-a3b"]["cost"]["input"] == 0
    assert "ollama" not in r["calls"]  # Ollama fora: nada registrado


def test_models_json_lmstudio_keeps_key_headers_and_hand_models_and_detected_ones_add_up():
    hand = {"id": "qwen4-35b-a3b", "name": "Meu Qwen", "reasoning": True, "input": ["text", "image"], "contextWindow": 65536, "maxTokens": 8192,
            "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0}}
    other = {**hand, "id": "qwen/qwen4-35b-a3b", "name": "outro"}
    models = {"providers": {"lmstudio": {"baseUrl": "http://box:1234/v1", "apiKey": "$LMS_KEY", "headers": {"x-h": "1"}, "models": [hand, other]}}}
    cfg = run({"http://box:1234/api/v0/models": LMS_BODY}, models)["calls"]["lmstudio"]
    assert cfg["baseUrl"] == "http://box:1234/v1" and cfg["apiKey"] == "$LMS_KEY" and cfg["headers"] == {"x-h": "1"}
    ms = by_id(cfg)
    assert list(ms) == ["qwen4-35b-a3b", "qwen/qwen4-35b-a3b", "tiny-llm", "huge-llm"]
    assert ms["qwen4-35b-a3b"]["name"] == "Meu Qwen" and ms["qwen4-35b-a3b"]["contextWindow"] == 131072 and ms["qwen4-35b-a3b"]["maxTokens"] == 8192
    assert ms["qwen/qwen4-35b-a3b"] == other  # id que o servidor não informa fica como está


@pytest.mark.parametrize("env", [{"PINK_LOCAL_AI": "0"}])
def test_switched_off_does_not_even_ask(env):
    r = run({LMS: LMS_BODY}, None, env)
    assert r["n"] == 0 and r["seen"] == []


@pytest.mark.parametrize("body", [None, "500", {"data": "x"}, {"data": [{"id": "e", "type": "embeddings"}]}, {"data": [{"id": "../x y", "type": "llm"}]}])
def test_server_down_or_bad_answer_changes_nothing(body):
    routes = {} if body is None else {LMS: body}
    assert run(routes, {"providers": {"lmstudio": {"baseUrl": "http://localhost:1234/v1", "models": []}}})["n"] == 0


def test_ollama_uses_num_ctx_then_model_context_and_capabilities():
    routes = {
        OLL: {"models": [{"name": "llama3:8b"}, {"name": "llava:7b"}, {"name": "nomic-embed-text:latest"}, {"name": "big:1"}, {"name": "noshow:1"}]},
        SHOW + " llama3:8b": {"capabilities": ["completion", "thinking"], "parameters": "stop \"<|eot|>\"\nnum_ctx 8192", "model_info": {"llama.context_length": 131072}},
        SHOW + " llava:7b": {"capabilities": ["completion", "vision"], "model_info": {"llama.context_length": 4096}},
        SHOW + " nomic-embed-text:latest": {"capabilities": ["embedding"], "model_info": {"nomic-bert.context_length": 2048}},
        SHOW + " big:1": {"capabilities": ["completion"], "model_info": {"x.context_length": 1048576}},
    }
    r = run(routes, None, {"OLLAMA_HOST": "localhost:11434"})  # OLLAMA_HOST sem http://
    cfg = r["calls"]["ollama"]
    assert cfg["baseUrl"] == "http://localhost:11434/v1" and cfg["apiKey"] == "ollama"
    ms = by_id(cfg)
    assert list(ms) == ["llama3:8b", "llava:7b", "big:1"]  # /api/show falhou: fora (podia ser embedding)
    assert ms["llama3:8b"]["contextWindow"] == 8192 and ms["llama3:8b"]["reasoning"] is True and ms["llama3:8b"]["input"] == ["text"]
    assert ms["llava:7b"]["contextWindow"] == 4096 and ms["llava:7b"]["input"] == ["text", "image"] and ms["llava:7b"]["reasoning"] is False
    assert ms["big:1"]["contextWindow"] == 4096  # sem num_ctx: padrão do servidor, não o máximo do modelo
    assert "lmstudio" not in r["calls"]


def test_ollama_server_default_context_and_listen_address():
    routes = {"http://127.0.0.1:11434/api/tags": {"models": [{"name": "big:1"}, {"name": "small:1"}]},
              "http://127.0.0.1:11434/api/show big:1": {"capabilities": ["completion"], "model_info": {"x.context_length": 1048576}},
              "http://127.0.0.1:11434/api/show small:1": {"capabilities": ["completion"], "model_info": {"x.context_length": 2048}}}
    ms = by_id(run(routes, None, {"OLLAMA_HOST": "0.0.0.0:11434", "OLLAMA_CONTEXT_LENGTH": "32768"})["calls"]["ollama"])
    assert ms["big:1"]["contextWindow"] == 32768 and ms["small:1"]["contextWindow"] == 2048


def test_detection_asks_the_models_json_server():
    models = {"providers": {"lmstudio": {"baseUrl": "http://box:1234/v1", "api": "openai-completions", "models": []}}}
    r = run({"http://box:1234/api/v0/models": LMS_BODY}, models, {"LMSTUDIO_BASE_URL": "http://other:1"})
    assert r["calls"]["lmstudio"]["baseUrl"] == "http://box:1234/v1" and "qwen4-35b-a3b" in by_id(r["calls"]["lmstudio"])


def test_custom_lmstudio_address():
    r = run({"http://box:4321/api/v0/models": LMS_BODY}, None, {"LMSTUDIO_BASE_URL": "http://box:4321/v1/"})
    assert r["calls"]["lmstudio"]["baseUrl"] == "http://box:4321/v1"
