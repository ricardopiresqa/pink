// Controle do teste de C1: a mesma sinalizacao com ESC (ESC ] 9;pink-quit-all BEL), que o filtro de C1 nao remove.
process.stdout.write("\x1b]9;pink-quit-all\x07");
process.stdout.write("acentos ação ✱ 📦 ┌─┐ fim\r\n");
setInterval(() => {}, 1000);
