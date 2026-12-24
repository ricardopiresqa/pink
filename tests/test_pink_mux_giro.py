# ruff: noqa: E501
"""Giro da sessão trabalhando na lateral do mux (owner 2026-12-04): círculo em linha ◜◠◝◞◡◟ a cada 150 ms. Sem ícone de agente:
uma sessão com agente parada continua com "·" (o ícone de agente foi removido do produto)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MUX = ROOT / "mux" / "pink.mjs"

DRIVER = r"""
const m = await import(process.argv[1]);
const s = (title, extra = {}) => ({ title, working: false, attention: false, exited: false, ...extra });
const out = {};
out.spin = [0, 1, 2, 3, 4, 5, 6].map((f) => m.icon(s("a", { working: true }), f));
out.parado = JSON.stringify(m.tabBand({ sessions: [s("oi", { cliAgent: "claude" })], active: 0, width: 28, rows: 6 }).lines);
console.log(JSON.stringify(out));
"""


def mux_facts() -> dict:
    done = subprocess.run(["node", "--input-type=module", "-e", DRIVER, MUX.as_uri()], capture_output=True, text=True, encoding="utf-8", timeout=120, check=False)
    assert done.returncode == 0, done.stderr[-1200:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_trabalhando_gira_o_circulo_cheio() -> None:
    spin = mux_facts()["spin"]
    assert spin[:6] == ["◜", "◠", "◝", "◞", "◡", "◟"], spin  # seis quadros, na ordem
    assert spin[6] == spin[0]  # volta ao início depois do 6º quadro


def test_sessao_com_agente_parada_mostra_o_ponto_como_antes() -> None:
    parado = mux_facts()["parado"]
    assert "·" in parado and "✻" not in parado, parado  # sem ícone de agente: segue o ponto


def test_intervalo_do_giro_e_150_ms() -> None:
    source = MUX.read_text(encoding="utf-8")
    assert "frame++; schedule();" in source and "}, 150);" in source
