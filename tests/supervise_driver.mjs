// Reabertura automática do mux (Pink, card 1dfwh7kh4bu): supervise(argv, run, log, now) chama run(args, crashed) com
// crashed=false na primeira vez e true depois de cada queda reaberta. Run falso, relógio controlado, pasta temporária.
// Uso: node supervise_driver.mjs <pink root>
import { pathToFileURL } from "node:url";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const root = process.argv[2];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "supervise-"));
process.env.PINK_CODING_AGENT_DIR = path.join(scratch, "agent");
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const out = {};
const C0000005 = 0xc0000005; // violação de acesso: queda nativa (3221225477)

// queda, depois sai limpo: a primeira chamada é false, a reabertura é true
{
	const calls = [];
	const statuses = [C0000005, 0];
	const run = (args, crashed) => {
		calls.push({ crashed, args: [...args] });
		return statuses.shift();
	};
	const logs = [];
	const result = mux.supervise(["--um"], run, (text) => logs.push(text), () => 1000);
	out.crashThenOk = { result, crashed: calls.map((c) => c.crashed), secondArgs: calls[1]?.args ?? null, logs: logs.length };
}

// sem queda: nunca true
{
	const calls = [];
	const run = (args, crashed) => {
		calls.push(crashed);
		return 0;
	};
	out.noCrash = { result: mux.supervise(["--x"], run, () => {}, () => 1000), crashed: calls };
}

// saída comum (código 1): não é queda, não reabre
{
	const calls = [];
	const run = (args, crashed) => {
		calls.push(crashed);
		return 1;
	};
	out.plainExit = { result: mux.supervise(["--x"], run, () => {}, () => 1000), crashed: calls };
}

// quarta queda em 10 min: para de reabrir (limite de 3), o código volta; todas as reaberturas levam true
{
	const calls = [];
	const run = (args, crashed) => {
		calls.push(crashed);
		return C0000005;
	};
	out.limit = { result: mux.supervise(["--x"], run, () => {}, () => 1000), crashed: calls };
}

// a env que o run real põe: PINK_MUX_CRASHED só quando crashed; o restore só a usa com ela
out.envDir = process.env.PINK_CODING_AGENT_DIR;
process.stdout.write(JSON.stringify(out) + "\n");
