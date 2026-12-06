# Lições do projeto

Uma linha por bug corrigido ou aprendizado que custou caro. Ler antes do código.

- 2026-12-04 · extensões (pink-agente.ts): /new e /resume recriam a instância da extensão; estado em variável de closure some no session_start seguinte -> o que precisa atravessar a troca de sessão vai no globalThis (com validade) ou na própria sessão
- 2026-12-04 · sessões de outros agentes: lista aberta por minutos deixa a data velha -> reler o mtime na hora de abrir ou excluir; no Cline a data vale pelo .json, não pela pasta
- 2026-12-05 · testes (conftest, f50_tui_probe): a detecção de IA local fez o LM Studio da máquina virar o modelo padrão do Pink nos testes de tela -> extensão que lê serviço da máquina vem desligada na suíte (PINK_LOCAL_AI=0) e o teste dela liga de propósito
- 2026-12-05 · pink-sessions-bus.ts: estado gravado por dois processos (remetente e destino) se sobrescreve e o remetente cortava destino vivo -> cada lado grava só o que é dele, estado final só aceita notified, e quem decide 'sem sinal de vida' é o próprio destino
