"""pink-gateway.ts: o provedor thoth do models.json ganha os modelos que o gateway informa (card 1dfwh7kh7q3)."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

EXT = Path(__file__).resolve().parents[1] / "extensions" / "pink-gateway.ts"
NODE = shutil.which("node")

DRIVER = """
import { pathToFileURL } from "node:url";
const m = await import(pathToFileURL(process.argv[2]).href);
const env = { PINK_CODING_AGENT_DIR: process.argv[3], THOTH_API_KEY: "segredo", ...JSON.parse(process.argv[5] || "{}") };
const calls = []; const seen = [];
const body = JSON.parse(process.argv[4]);
const fetchImpl = async (url, init) => { seen.push({ url, auth: init.headers.Authorization }); if (body === null) throw new Error("rede"); return { ok: body.ok !== false, json: async () => body }; };
await m.default({ registerProvider: (n, c) => calls.push([n, c]) }, { env, fetchImpl });
console.log(JSON.stringify({ calls, seen }));
"""


def run(models, body, env=None):
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        if models is not None:
            (d / "models.json").write_text(json.dumps(models))
        (d / "driver.mjs").write_text(DRIVER)
        out = subprocess.run([NODE, "--experimental-strip-types", str(d / "driver.mjs"), str(EXT), str(d), json.dumps(body), json.dumps(env or {})],
                             capture_output=True, text=True, timeout=60)
        assert out.returncode == 0, out.stderr[-500:]
        return json.loads(out.stdout.strip().splitlines()[-1])


CFG = {"providers": {"thoth": {"baseUrl": "https://gw.example/v1/", "apiKey": "${THOTH_API_KEY}", "headers": {"x-h": "1"}, "api": "openai-completions",
                               "models": [{"id": "thoth", "name": "thoth", "input": ["text", "image"]}]}}}


@pytest.mark.skipif(not NODE, reason="sem node")
def test_new_gateway_model_is_registered_with_the_known_capabilities_and_the_key_stays_a_reference():
    r = run(CFG, {"data": [{"id": "thoth"}, {"id": "thoth-pro"}]})
    (name, cfg), = r["calls"]
    assert name == "thoth" and [m["id"] for m in cfg["models"]] == ["thoth", "thoth-pro"]
    assert cfg["models"][1]["input"] == ["text", "image"] and cfg["apiKey"] == "${THOTH_API_KEY}"
    assert cfg["models"][1]["reasoning"] is True and cfg["headers"] == {"x-h": "1"}  # esforço ligado; cabeçalhos do provedor não se perdem
    assert r["seen"] == [{"url": "https://gw.example/v1/models", "auth": "Bearer segredo"}]


@pytest.mark.skipif(not NODE, reason="sem node")
@pytest.mark.parametrize("body", [{"data": [{"id": "thoth"}]}, {"data": "x"}, {"data": [{"id": "../x y"}]}, {"ok": False}, None])
def test_nothing_changes_when_the_gateway_adds_nothing_or_fails(body):
    assert run(CFG, body)["calls"] == []


@pytest.mark.skipif(not NODE, reason="sem node")
def test_no_provider_or_switched_off_does_nothing():
    assert run({"providers": {}}, {"data": [{"id": "thoth-pro"}]})["calls"] == []
    assert run(None, {"data": [{"id": "thoth-pro"}]})["calls"] == []
    assert run(CFG, {"data": [{"id": "thoth-pro"}]}, {"PINK_GATEWAY_MODELS": "0"})["calls"] == []
