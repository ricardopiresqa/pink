# Lições do projeto

Uma linha por bug corrigido ou aprendizado que custou caro. Ler antes do código.

- 2026-12-04 · extensões (pink-agente.ts): /new e /resume recriam a instância da extensão; estado em variável de closure some no session_start seguinte -> o que precisa atravessar a troca de sessão vai no globalThis (com validade) ou na própria sessão
- 2026-12-04 · sessões de outros agentes: lista aberta por minutos deixa a data velha -> reler o mtime na hora de abrir ou excluir; no Cline a data vale pelo .json, não pela pasta
- 2026-12-05 · testes (conftest, f50_tui_probe): a detecção de IA local fez o LM Studio da máquina virar o modelo padrão do Pink nos testes de tela -> extensão que lê serviço da máquina vem desligada na suíte (PINK_LOCAL_AI=0) e o teste dela liga de propósito
- 2026-12-05 · pink-sessions-bus.ts: estado gravado por dois processos (remetente e destino) se sobrescreve e o remetente cortava destino vivo -> cada lado grava só o que é dele, estado final só aceita notified, e quem decide 'sem sinal de vida' é o próprio destino
- 2026-12-11 · roteamento de subagentes (pink-roteamento, pink-mcp-server): réplica e lookup usavam o snapshot antigo e um nome fixo (general) -> o agente roteado vai direto ao runner, sem nome fixo; o filho claude recebe --disallowedTools mcp__pink__pink_tarefa para não chamar o Pink de volta
- 2026-12-11 · pink_tarefa (pink-mcp-server): sem agente o pedido rodava o modelo padrão do Pink e ignorava o modelo, a reserva e as skills do agente padrão de MEUS AGENTES -> resolveSubagent("") devolve o agente padrão inteiro; claude/codex/opencode rodam pelo CLI instalado
- 2026-12-12 · tema da lateral (pink-ui themeHex, mux sidebarPalette): tema "system" no filho do mux pinta o accent por índice ANSI e o leitor só-truecolor mandava o rosa fixo, e só no session_start -> aceitar índice e reenviar quando o accent desenhado mudar
- 2026-12-13 · extensions/pink-external-agents.ts: claude -p manda thinking_delta vazio e a tela do /agente parecia travada -> lançar com --thinking-display summarized
- 2026-12-14 · tests/*_driver.mjs: imitador de external.ts sem export novo (steerClaude) deixou 81 testes em erro fora dos recortes rodados -> ao adicionar import, atualizar os imitadores e rodar a suíte inteira
- 2026-12-14 · pink-agente/mux: a resposta tardia mostrava "Trabalhando" sem avisar a lateral -> todo caminho que liga o widget de trabalho também emite o sinal do mux (pink:late_work)
- 2026-12-14 · mux crashRestarts: o "Fatal error" do V8 sai com 0x80000003, abaixo de 0xC0000000, e a sessão sumia sem reabrir -> conferir o código de saída do crash.log contra a faixa aceita
- 2026-12-19 · bash do modelo (rebrand.json): o runtime real está em dist/bundle/chunks/chunk-MM3LKT73.js, não em dist/core/tools/bash.js (esse é só fonte); patch no dist/core não pega -> achar o trecho no bundle com grep antes de escrever o replacement
- 2026-12-21 · tests/*_driver.mjs e fixtures: 145 testes ficaram sem rodar porque a pasta temporária não tinha o módulo novo que a extensão importa (pink-i18n-core.mjs, pink-roteamento.mjs) e porque o Node recusa TypeScript em .mjs -> ao criar import novo numa extensão, copiar o módulo nas fixtures; cópia de .ts vai como .mts e é apagada em finally
- 2026-12-21 · bash em segundo plano (extensions/pink-shell-bg.ts): o default de 120 s do bundle é global, então valia também para run_in_background e matava dev servers -> no ramo de segundo plano, pôr timeout alto quando o modelo não passou; o 120 s fica só no primeiro plano
