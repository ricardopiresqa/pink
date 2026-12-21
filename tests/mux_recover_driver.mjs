// Autorrecuperação do mux (1.0.42): crashRestarts, supervise. Importa mux/pink.mjs sem rodar o mux (não é o entry).
// Uso: node mux_recover_driver.mjs <caminho de mux/pink.mjs>
import { pathToFileURL } from "node:url";

const m = await import(pathToFileURL(process.argv[2]).href);
const out = {};
const MIN = 60_000;
const now = 1_000_000_000;
out.uncaught = m.UNCAUGHT_EXIT;
out.c70 = m.crashRestarts(70, undefined, [], now)?.length ?? null;
out.c1 = m.crashRestarts(1, undefined, [], now) ?? null;
out.c0 = m.crashRestarts(0, undefined, [], now) ?? null;
out.cAccess = m.crashRestarts(-1073741819, undefined, [], now)?.length ?? null; // 0xC0000005
out.cBreak = m.crashRestarts(0x80000003, undefined, [], now)?.length ?? null; // "Fatal error" do V8
out.cCtrlC =m.crashRestarts(-1073741510, undefined, [], now) ?? null; // 0xC000013A
out.cSignal = m.crashRestarts(0, 11, [], now)?.length ?? null; // SIGSEGV (11) com saída 0: sinal de falha conta
out.limitFull = m.crashRestarts(70, undefined, [now - MIN, now - 2 * MIN, now - 3 * MIN], now) ?? null; // 3 em 10 min: 4º recusa
out.limitOld = m.crashRestarts(70, undefined, [now - 11 * MIN, now - 12 * MIN, now - 13 * MIN], now)?.length ?? null; // antigos não contam

// supervise: 70 repetido até o 4º; devolve o status e reabre com laterArgs (sem a mensagem, mantém --model)
const argv = ["--model", "modelo-x", "faça o login"];
let calls = [];
let logs = [];
let t = now;
const seq = [70, 70, 70, 70];
const status = m.supervise(argv, (args) => { calls.push(args); return seq[calls.length - 1]; }, (text) => logs.push(text), () => t);
out.superviseStatus = status;
out.superviseCalls = calls.length;
out.superviseFirst = calls[0];
out.superviseRestartArgs = calls[1];
out.superviseLogs = logs.length;
out.superviseLogText = logs[0] ?? "";

// 0 e 1: devolve direto, sem log
calls = []; logs = [];
out.zero = m.supervise(argv, (args) => { calls.push(args); return 0; }, (text) => logs.push(text), () => now);
out.zeroCalls = calls.length; out.zeroLogs = logs.length;
calls = []; logs = [];
out.one = m.supervise(argv, (args) => { calls.push(args); return 1; }, (text) => logs.push(text), () => now);
out.oneCalls = calls.length; out.oneLogs = logs.length;

// 70 e depois 0: reabre uma vez e para na saída limpa
calls = []; logs = [];
const two = [70, 0];
out.recoverThenZero = m.supervise(argv, (args) => { calls.push(args); return two[calls.length - 1]; }, (text) => logs.push(text), () => now);
out.recoverCalls = calls.length; out.recoverLogs = logs.length;

// quedas espaçadas (mais de 10 min) não contam como laço: continua reabrindo
calls = []; logs = [];
t = now;
const spaced = [70, 70, 70, 70, 0];
out.spacedStatus = m.supervise(argv, (args) => { calls.push(args); return spaced[calls.length - 1]; }, (text) => logs.push(text), () => { t += 11 * MIN; return t; });
out.spacedCalls = calls.length;

process.stdout.write(JSON.stringify(out) + "\n");
