// Servidor ACP falso (JSON-RPC por linha, como o opencode acp) para o teste da cadeia de reserva do runExternal.
// FAKE_ACP_BAD: modelos que falham na escolha (session/set_config_option devolve erro).
// FAKE_ACP_LIMIT: modelos que dão limite grátis: o turno termina sem erro no ACP e grava provider.free-limit no banco
//   (FAKE_ACP_DB, tabela session_message), como o opencode faz.
// FAKE_ACP_TEXT_MODEL + FAKE_ACP_TEXT: o modelo indicado responde esse texto (aviso de limite em texto).
import readline from "node:readline";
import { createRequire } from "node:module";

const bad = new Set(String(process.env.FAKE_ACP_BAD ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const limit = new Set(String(process.env.FAKE_ACP_LIMIT ?? "").split(",").map((s) => s.trim()).filter(Boolean));
// cada processo é uma sessão nova (como o opencode): o erro gravado numa tentativa não cai na seguinte
const sessionId = process.env.FAKE_ACP_SESSION ?? `fake-${process.pid}-${Date.now()}`;
let model = process.env.FAKE_ACP_START ?? "opencode/big-pickle";
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

function recordLimit(text) {
	const file = process.env.FAKE_ACP_DB;
	if (!file) return;
	const { DatabaseSync } = (createRequire(import.meta.url))("node:sqlite");
	const db = new DatabaseSync(file);
	db.exec("CREATE TABLE IF NOT EXISTS session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)");
	const seq = db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM session_message").get().n;
	const now = Date.now();
	db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(`m-${seq}`, sessionId, seq, "assistant", now, now, JSON.stringify({ error: { type: "provider.free-limit", message: text } }));
	db.close();
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
	let req;
	try {
		req = JSON.parse(line);
	} catch {
		return;
	}
	if (req.id === undefined) return;
	const reply = (body) => send({ jsonrpc: "2.0", id: req.id, ...body });
	switch (req.method) {
		case "initialize":
			return reply({ result: { protocolVersion: 1, agentCapabilities: {} } });
		case "session/new":
			// FAKE_ACP_OPTIONS: modelos disponíveis (listModels); vazia = sem lista
			const options = String(process.env.FAKE_ACP_OPTIONS ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((value) => ({ value, name: value }));
			return reply({ result: { sessionId, configOptions: [{ id: "model", category: "model", currentValue: model, options }] } });
		case "session/set_config_option": {
			const value = String(req.params?.value ?? "");
			if (bad.has(value)) return reply({ error: { message: `modelo ${value} indisponível (fake)` } });
			model = value;
			return reply({ result: { configOptions: [] } });
		}
		case "session/prompt": {
			if (bad.has(model)) return reply({ error: { message: `falha simulada com ${model}` } });
			let text = `OK de ${model}`;
			if (limit.has(model)) recordLimit("Free usage limit reached");
			if (process.env.FAKE_ACP_TEXT_MODEL === model) text = process.env.FAKE_ACP_TEXT ?? text;
			send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
			return reply({ result: { stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1 } } });
		}
		default:
			return reply({ result: {} });
	}
});
