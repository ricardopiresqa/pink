// Título da aba do terminal (mux/pink.mjs, tabTitle): giro do círculo com sessão trabalhando, sessão parada,
// sessão encerrada, subagentes e jobs, e limpeza de caracteres de controle da pasta.
// Uso: node aba_titulo_driver.mjs <pink root>. Saída: uma linha JSON com o observado em cada cenário.
import { pathToFileURL } from "node:url";
import path from "node:path";

const root = process.argv[2];
const mux = await import(pathToFileURL(path.join(root, "mux", "pink.mjs")).href);
const out = {};
const sess = (over = {}) => ({ title: "x", working: false, attention: false, exited: false, ...over });
const glyph = (title) => title.charAt(0);
const CTRL = /[\u0000-\u001f\u007f-\u009f]/;

// 1. trabalhando: o círculo gira com os mesmos glifos da lateral (◜◠◝◞◡◟), a cada frame
const busy = [sess({ working: true })];
out.spin = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => glyph(mux.tabTitle(busy, f, "projeto")));
out.spin_same_as_sidebar = [0, 1, 2, 3, 4, 5].every((f) => glyph(mux.tabTitle(busy, f, "p")) === mux.icon(busy[0], f));
out.busy_title_frame0 = mux.tabTitle(busy, 0, "projeto");

// 2. parado: sem círculo
out.idle_title = mux.tabTitle([sess({})], 0, "projeto");
out.empty_sessions_title = mux.tabTitle([], 0, "projeto");

// 3. sessão encerrada não conta, mesmo com working ligado
out.exited_working_title = mux.tabTitle([sess({ working: true, exited: true })], 0, "projeto");
out.exited_mixed_title = mux.tabTitle([sess({ working: true, exited: true }), sess({})], 0, "projeto");
// uma encerrada e outra trabalhando: o círculo vale pela que trabalha
out.exited_and_busy_title = glyph(mux.tabTitle([sess({ working: true, exited: true }), sess({ working: true })], 0, "projeto"));

// 4. subagentes e jobs contam; encerrada com subagente não
out.subagents_glyph = glyph(mux.tabTitle([sess({ subagents: 2 })], 0, "projeto"));
out.jobs_glyph = glyph(mux.tabTitle([sess({ jobs: 1 })], 0, "projeto"));
out.program_working_glyph = glyph(mux.tabTitle([sess({ program: { state: "working" } })], 0, "projeto"));
out.exited_subagents_title = mux.tabTitle([sess({ subagents: 1, exited: true })], 0, "projeto");
out.exited_jobs_title = mux.tabTitle([sess({ jobs: 1, exited: true })], 0, "projeto");

// 5. pasta com controle: ESC, BEL, NUL, DEL e o C1 ST (\u009c) saem; o texto sobra, sem sequência
const dirty = "pa\u001b]0;evil\u0007sta\u0000\u007f\u009cX";
out.dirty_title = mux.tabTitle([sess({})], 0, dirty);
out.dirty_has_control = CTRL.test(out.dirty_title);
out.dirty_has_esc_or_bel = out.dirty_title.includes("\u001b") || out.dirty_title.includes("\u0007");

// 6. frame fora de faixa e pasta com quebra de linha
out.frame_wraps = glyph(mux.tabTitle(busy, 6, "p")) === glyph(mux.tabTitle(busy, 0, "p"));
out.newline_folder_has_control = CTRL.test(mux.tabTitle([sess({})], 0, "a\nb\r\nc"));

// 7. ✳️ de "terminou": só quando nada trabalha e done=true; com trabalho, o círculo continua
out.done_idle_title = mux.tabTitle([sess({})], 0, "projeto", true);
out.done_busy_glyph = glyph(mux.tabTitle(busy, 0, "projeto", true));
out.done_busy_has_check = mux.tabTitle(busy, 0, "projeto", true).includes("✳");
out.default_idle_title = mux.tabTitle([sess({})], 0, "projeto");
out.done_exited_only_title = mux.tabTitle([sess({ working: true, exited: true })], 0, "projeto", true);
out.done_empty_title = mux.tabTitle([], 0, "projeto", true);

// 8. tabBusy: a mesma regra de trabalho que move o círculo (encerrada não conta)
out.tabBusy_busy = mux.tabBusy(busy);
out.tabBusy_idle = mux.tabBusy([sess({})]);
out.tabBusy_exited = mux.tabBusy([sess({ working: true, exited: true })]);
out.tabBusy_subagents = mux.tabBusy([sess({ subagents: 1 })]);
out.tabBusy_empty = mux.tabBusy([]);

console.log(JSON.stringify(out));
