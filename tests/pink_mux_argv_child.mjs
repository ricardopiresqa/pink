// Filho falso do multiplexador (PINK_MUX_CLI) para o teste de execArgv: grava as opções do node que recebeu e sai.
import { appendFileSync } from "node:fs";

appendFileSync(process.env.PINK_FAKE_LOG, JSON.stringify({ execArgv: process.execArgv, args: process.argv.slice(2) }) + "\n");
process.exit(0);
