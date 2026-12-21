"""Mux: a tela se refaz sozinha e roda sem autowrap (verificação do código, sem PTY)."""
import re
import unittest
from pathlib import Path

SRC = (Path(__file__).resolve().parents[1] / "mux" / "pink.mjs").read_text(encoding="utf-8")


class Redesenho(unittest.TestCase):
    def test_redesenha_por_tempo_e_no_foco(self):
        self.assertIn("setInterval(() => { if (!finished) { cache = []; schedule(); } }, 2000)", SRC)
        self.assertIn("if (outerFocus) { cache = []; schedule(); }", SRC)

    def test_autowrap_desligado_e_sempre_religado(self):
        self.assertIn(r"\x1b[?1049h\x1b[?7l", SRC)
        saidas = re.findall(r"[^\n]*\\x1b\[\?1049l[^\n]*", SRC)
        self.assertTrue(saidas)
        for linha in saidas:
            self.assertIn(r"\x1b[?7h", linha)
        self.assertIn(r'if (supervised && status) process.stdout.write("\x1b[?7h")', SRC)


if __name__ == "__main__":
    unittest.main()
