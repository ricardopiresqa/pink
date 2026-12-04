"""Textos do motor (Pi) traduzidos por dicionário (owner 2026-12-04, card 1dfwh7kj793).

O build não reescreve as telas uma a uma: os textos visíveis saem dos módulos de interface do pacote
(dist/modes/interactive e as telas de confiança), são achados no bundle que de fato roda (dist/bundle/chunks) e cada
ocorrência vira uma chamada ao dicionário, lida na hora em que o texto aparece:

    "Trust"                      ->  (globalThis.__pinkTr?.("Trust")??"Trust")
    `Trust parent folder (${p})` ->  (globalThis.__pinkTt?.("Trust parent folder ({0})",[p])??`Trust parent folder (${p})`)

Cada expressão do texto é avaliada uma vez. Fica de fora (e aparece no relatório) o texto que também é valor: comparado
(===, !==, case, includes), chave de objeto ou mensagem de erro lançada, que outro código pode conferir em inglês.

Uso:  python tools/i18n_motor.py inventario <pacote> <saida.json>   (o que o dicionário precisa cobrir)
      python tools/i18n_motor.py faltando <pacote> <dicionario.json> (texto visível sem tradução)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

SCREENS = ("dist/modes/interactive/**/*.js", "dist/core/project-trust.js", "dist/core/trust-manager.js")
SKIP_SCREENS = ("theme-tokens.js", "theme-schema.js")  # nomes de cor e esquema do tema, não frases
CHUNKS = "dist/bundle/chunks/*.js"

STRING = re.compile(r'"((?:[^"\\\n]|\\.){2,400})"')
TEMPLATE = re.compile(r"`((?:[^`\\]|\\.)*?)`", re.S)
HUMAN = re.compile(r"[A-Za-z]{2,}[ ,.:!?'][A-Za-z(][a-z]{1,}")  # "Resume Session (All)" também
# o texto é também valor: comparado, procurado ou chave; traduzir quebraria quem confere em inglês
VALUE_BEFORE = re.compile(r"(===|!==|==|!=|\bcase|\bincludes\(|\bstartsWith\(|\bendsWith\(|\bindexOf\(|\bhas\(|\bget\(|\bset\(|\bfrom|\bimport\(|\brequire\()\s*$")
VALUE_AFTER = re.compile(r"^\s*(===|!==|==|!=|\bin\b)")
KEY_AFTER = re.compile(r"^\s*:")  # chave de objeto só se vier depois de { ou , (depois de ? é o ternário)
THROWN = re.compile(r"(\bnew\s+\w*Error\(|\bthrow\s+)\s*$")
TAGGED = re.compile(r"[\w$)\]]\s*$")
KEYWORD_BEFORE = re.compile(r"\b(return|case|yield|await|typeof|in|of|else|throw|void|new|delete)\s*$")
LABEL_BEFORE = re.compile(r"(\b(label|title|hint|header|confirmLabel|cancelLabel|placeholder):|\bkeyHint\(\"[^\"]*\",)\s*$")


def tagged(source: str, at: int) -> bool:
    """Template com tag (fn`...`): não é texto de tela, e trocar mudaria o significado."""
    before = source[max(0, at - 12) : at]
    return bool(TAGGED.search(before)) and not KEYWORD_BEFORE.search(before)


def human(text: str, label: bool = False) -> bool:
    text = re.sub(r"^[\s\W_]+", "", text)  # "  No sessions…", "✓ New session started": o espaço ou símbolo da frente não conta
    # uma palavra só ("Trust", "Cancel") conta quando está num rótulo (label:, title:)
    words = bool(HUMAN.search(text)) or label and bool(re.fullmatch(r"[A-Za-z][a-z]{1,20}( [a-z]{1,20})?[.!?…,]?", text))
    return words and (text[:1].isupper() or label) and "\\x1b" not in text and "__pinkT" not in text and not re.search(r"https?://", text)


PINK_T_CALL = re.compile(r"__pinkT[rt]?\b(?:\?\.)?\(")  # os patches à mão e as trocas deste arquivo


def _call_end(source: str, start: int) -> int:
    """Fim de globalThis.__pinkT?.(...)??"..." a partir do __pinkT: parênteses contados fora das aspas."""
    i, depth, opened = start, 0, False
    while i < len(source):
        ch = source[i]
        if ch in "\"'`":
            i += 1
            while i < len(source) and source[i] != ch:
                i += 2 if source[i] == "\\" else 1
        elif ch == "(":
            depth, opened = depth + 1, True
        elif ch == ")":
            depth -= 1
            if opened and depth == 0:
                rest = source[i + 1 : i + 3]
                if rest == "??":
                    m = re.match(r'\?\?\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)', source[i + 1 :])
                    return i + 1 + (m.end() if m else 2)
                return i + 1
        i += 1
    return len(source)


def inside_pink_t(source: str, at: int) -> bool:
    """Já traduzido à mão por um patch do rebrand.json: argumento de __pinkT(...) ou o valor de reserva logo depois."""
    return any(_call_end(source, m.start()) > at for m in PINK_T_CALL.finditer(source, max(0, at - 1500), at))


def cooked(raw: str) -> str:
    return re.sub(r"\\(.)", lambda m: {"n": "\n", "t": "\t", "r": "\r"}.get(m.group(1), m.group(1)), raw)


def split_template(raw: str) -> tuple[list[str], list[str]] | None:
    """Partes literais e expressões de um template; None se uma expressão tem crase (template dentro de template)."""
    parts, exprs, i, depth, start = [], [], 0, 0, 0
    text = raw
    while i < len(text):
        if text[i] == "\\":
            i += 2
            continue
        if text.startswith("${", i):
            parts.append(text[start:i])
            j, depth = i + 2, 1
            while j < len(text) and depth:
                depth += {"{": 1, "}": -1}.get(text[j], 0)
                j += 1
            expr = text[i + 2 : j - 1]
            if "`" in expr or depth:
                return None
            exprs.append(expr)
            i = start = j
            continue
        i += 1
    parts.append(text[start:])
    return parts, exprs


def template_key(parts: list[str]) -> str:
    return "".join(cooked(part) + (f"{{{n}}}" if n < len(parts) - 1 else "") for n, part in enumerate(parts))


def screen_texts(package: Path) -> dict[str, str]:
    """{chave: tipo} dos textos visíveis nas telas (tipo: plain ou template)."""
    found: dict[str, str] = {}
    files = [f for pattern in SCREENS for f in package.glob(pattern) if f.name not in SKIP_SCREENS]
    for file in files:
        source = file.read_text(encoding="utf-8")
        for m in STRING.finditer(source):
            text = cooked(m.group(1))
            if human(text, bool(LABEL_BEFORE.search(source[max(0, m.start() - 20) : m.start()]))) and not inside_pink_t(source, m.start()):
                found.setdefault(text, "plain")
        for m in TEMPLATE.finditer(source):
            split = split_template(m.group(1))
            if not split or tagged(source, m.start()):
                continue
            parts, exprs = split
            if exprs and human(" ".join(parts)) and not inside_pink_t(source, m.start()):
                found.setdefault(template_key(parts), "template")
            elif not exprs and human(cooked(parts[0])):
                found.setdefault(cooked(parts[0]), "plain")
    return found


def _char(ch: str, quote: str) -> str:
    """Regex de um caractere como o bundle pode escrevê-lo (o esbuild troca não-ASCII por \\xHH ou \\uHHHH)."""
    if ch == "\n":
        return r"(?:\n|\\n)" if quote == "`" else r"\\n"
    if ch == quote or ch == "\\":
        return r"\\" + re.escape(ch)
    if ord(ch) > 0x7E:
        code = ord(ch)
        alts = [re.escape(ch), rf"\\u{code:04X}", rf"\\u{code:04x}", rf"\\u\{{{code:X}\}}"]
        if code <= 0xFF:
            alts += [rf"\\x{code:02X}", rf"\\x{code:02x}"]
        return "(?:" + "|".join(alts) + ")"
    if quote == "`" and ch == "$":
        return r"\\?\$"
    return re.escape(ch)


def _text(text: str, quote: str) -> str:
    return "".join(_char(ch, quote) for ch in text)


def _value(source: str, at: int, end: int) -> bool:
    before = source[max(0, at - 40) : at].rstrip()
    key = KEY_AFTER.match(source[end : end + 4]) and before[-1:] in ("{", ",")
    # vizinho de outros textos numa lista ("a",X,"b": palavras-chave, nomes de arquivo) ou caminho em join(...)
    listed = re.search(r"[\"'`]\s*,$", before) and re.match(r"\s*,\s*[\"'`]", source[end : end + 4])
    path_part = re.search(r"\bjoin\w*\([^()]*$", before)
    return bool(key or listed or path_part or VALUE_BEFORE.search(source[max(0, at - 30) : at]) or VALUE_AFTER.match(source[end : end + 12]) or THROWN.search(source[max(0, at - 40) : at]))


def _patterns(key: str, kind: str) -> list[re.Pattern]:
    if kind == "plain":
        return [re.compile(q + _text(key, q) + q) for q in ('"', "'", "`")]
    literal = re.split(r"\{\d+\}", key)
    return [re.compile("`" + r"\$\{((?:(?!`).)+?)\}".join(_text(part, "`") for part in literal) + "`", re.S)]


def _balanced(expr: str) -> bool:
    """Chaves fechadas sem nunca ficar negativo: uma ${...} não pode atravessar o fim de outra."""
    depth = 0
    for ch in expr:
        depth += {"{": 1, "}": -1}.get(ch, 0)
        if depth < 0:
            return False
    return depth == 0


def _occurrences(source: str, key: str, kind: str):
    """(início, fim, substituto) de cada ocorrência no chunk; substituto None = é valor (não traduzir)."""
    name = json.dumps(key, ensure_ascii=False)
    for pattern in _patterns(key, kind):
        for m in pattern.finditer(source):
            at, end = m.span()
            exprs = list(m.groups())
            if any("`" in expr or not _balanced(expr) for expr in exprs):
                continue
            if (m.group(0)[0] == "`" and tagged(source, at)) or inside_pink_t(source, at):
                continue
            if _value(source, at, end):
                yield at, end, None
            elif kind == "plain":
                yield at, end, f"(globalThis.__pinkTr?.({name})??{m.group(0)})"
            else:
                yield at, end, f"(globalThis.__pinkTt?.({name},[{','.join(exprs)}])??{m.group(0)})"


def inventory(package: Path) -> dict:
    """O que as telas mostram e onde está no bundle: {strings: {chave: {kind, files: {chunk: n}}}, excluded: {...}}."""
    texts = screen_texts(package)
    chunks = {f.name: f.read_text(encoding="utf-8") for f in package.glob(CHUNKS)}
    strings, excluded = {}, {}
    for key, kind in sorted(texts.items()):
        files, values = {}, 0
        for name, source in chunks.items():
            for _, _, replacement in _occurrences(source, key, kind):
                if replacement is None:
                    values += 1
                else:
                    files[name] = files.get(name, 0) + 1
        if values:
            excluded[key] = "valor (comparado, chave ou erro lançado)"
        elif not files:
            excluded[key] = "não está no bundle (tela fora do Pink ou texto montado de outro jeito)"
        else:
            strings[key] = {"kind": kind, "files": files}
    return {"strings": strings, "excluded": excluded}


class MotorI18nError(Exception):
    pass


def apply(package: Path, dictionary: dict) -> list[dict]:
    """Troca cada texto do dicionário no bundle; falha se a contagem por arquivo não for a esperada."""
    report = []
    chunks = {f.name: f for f in package.glob(CHUNKS)}
    sources = {name: file.read_text(encoding="utf-8") for name, file in chunks.items()}
    # textos simples antes dos templates: um texto dentro de ${...} é trocado primeiro e o template leva a troca junto
    entries = sorted(dictionary.get("strings", {}).items(), key=lambda item: item[1].get("kind") == "template")
    for key, entry in entries:
        for language in ("pt", "es"):
            if not entry.get(language):
                raise MotorI18nError(f"sem tradução {language}: {key!r}")
        holes = sorted(re.findall(r"\{\d+\}", key))
        if any(sorted(re.findall(r"\{\d+\}", entry[language])) != holes for language in ("pt", "es")):
            raise MotorI18nError(f"tradução perdeu ou inventou um {{n}}: {key!r}")
        for name, expected in entry.get("files", {}).items():
            source = sources.get(name)
            if source is None:
                raise MotorI18nError(f"{key!r}: arquivo {name} não existe no bundle")
            hits = [(at, end, new) for at, end, new in _occurrences(source, key, entry.get("kind", "plain")) if new]
            if len(hits) != expected:
                raise MotorI18nError(f"{key!r}: esperava {expected} em {name}, achou {len(hits)}")
            for at, end, new in sorted(hits, reverse=True):
                source = source[:at] + new + source[end:]
            sources[name] = source
            report.append({"id": "motor-i18n", "file": f"dist/bundle/chunks/{name}", "count": expected, "text": key[:60]})
    for name, file in chunks.items():
        file.write_text(sources[name], encoding="utf-8", newline="")
    return report


def missing(package: Path, dictionary: dict, allow: dict) -> list[str]:
    """Texto visível das telas que não está no dicionário nem na lista de exceções."""
    found = inventory(package)
    return sorted(key for key in found["strings"] if key not in dictionary.get("strings", {}) and key not in allow)


if __name__ == "__main__":
    command, package = sys.argv[1], Path(sys.argv[2])
    if command == "inventario":
        Path(sys.argv[3]).write_text(json.dumps(inventory(package), ensure_ascii=False, indent=1), encoding="utf-8")
    elif command == "faltando":
        data = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8"))
        print("\n".join(missing(package, data, data.get("allow", {}))))
