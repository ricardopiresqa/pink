# Lições do projeto

Uma linha por bug corrigido ou aprendizado que custou caro. Ler antes do código.

- 2026-12-04 · extensões (pink-agente.ts): /new e /resume recriam a instância da extensão; estado em variável de closure some no session_start seguinte -> o que precisa atravessar a troca de sessão vai no globalThis (com validade) ou na própria sessão
- 2026-12-04 · sessões de outros agentes: lista aberta por minutos deixa a data velha -> reler o mtime na hora de abrir ou excluir; no Cline a data vale pelo .json, não pela pasta
