// Filho falso para o teste pty (tests/test_pink_saida_pty_1124.py).
// Imprime U+009D "9;pink-quit-all" U+009C (teste do filtro de C1), texto com acentos, emoji e caixas, e fica vivo.
// Quando recebe "sair-do-pink" no stdin, responde com o sinal de sair do Pink (ESC ] 9;pink-quit-all BEL), como o Pink real.
process.stdout.write("\u009d9;pink-quit-all\u009c");
process.stdout.write("acentos ação ✱ 📦 ┌─┐ fim\r\n");
process.stdin.on("data", (d) => { if (String(d).includes("sair-do-pink")) process.stdout.write("\x1b]9;pink-quit-all\x07"); });
setInterval(() => {}, 1000);
