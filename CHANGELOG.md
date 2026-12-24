# Changelog do Pink

O Pink é um fork do Pi (MIT, veja `LICENSE-PI.txt` e `NOTICE.md`). Aqui só entra o que mudou no Pink; a base de cada
versão está no campo `upstream` do `rebrand.json` do repositório.

## [1.0.124] - 2026-12-24

- Microfone (`/microfone instalar`): a instalação só começa onde há motor (Mac com Apple Silicon, Windows x64, Linux x64 ou arm64 com glibc) e com Node 22 ou mais novo; em outro caso o Pink avisa e não baixa nada. Os pacotes do motor saem do arquivo de versões travadas, conferidos pelo sha512 de cada um.
- Microfone: se a placa de vídeo derrubar o processo no modo "auto", o Pink marca a queda e usa a CPU até você rodar `/microfone instalar` de novo.
- Microfone: se outra janela do Pink já estiver instalando, a segunda avisa e não mexe em nada. No Windows, se o motor estiver em uso, o aviso manda fechar o Pink inteiro (`/sair-do-pink`) e rodar a instalação de novo.
- Microfone: as cópias antigas do motor são apagadas na instalação seguinte, quando têm mais de 2 horas. Se alguma pasta sobrar, o Pink diz qual é.
- Microfone: uma trava de instalação deixada por uma queda (vazia, ilegível ou com mais de 2 horas) não bloqueia mais a instalação. Uma segunda instalação enquanto outra roda na mesma janela avisa e não mexe em nada.
- Microfone: fechar o Pink enquanto o modelo carrega, sem queda, não conta como queda da placa de vídeo; na próxima abertura o ditado tenta a aceleração de novo.
- Microfone: no Windows, a instalação que passa do tempo limite encerra também o npm que ela abriu, e o erro do npm mostra só a linha de código, sem o conselho de ajuda nem o caminho do log.
- Texto vindo de um arquivo ou de uma página não abre mais a pergunta "Sair do Pink?": os caracteres de controle de 8 bits são removidos antes de chegar ao terminal.
- `alt+x` e `/sair-do-pink` com o Pink aberto sem a faixa de abas (`--sem-sessoes`, por exemplo) agora avisam que essa saída só existe com a faixa, em vez de não fazer nada.

## [1.0.123] - 2026-12-22

- O ditado do /microfone troca o modelo: o NVIDIA Parakeet sai e entra o Cohere Transcribe 2.0 Nano (Apache-2.0), lido pelo transcribe-cpp (MIT, o mesmo motor do Handy). Nos seis áudios de teste, o erro de palavras caiu de 10,0% para 6,3%. Na máquina com aceleração (Vulkan), cada frase leva de 0,1 a 0,3 s; sem ela, a CPU leva de 0,6 a 1,8 s. O sherpa-onnx fica só no detector de voz (VAD).
- Quem já tem o Parakeet: o Pink avisa na barra de ditado e no /microfone que há modelo novo. Para trocar, rode /microfone instalar: o modelo novo é conferido antes, e a pasta do Parakeet (~465 MB) só sai com o seu sim, na mesma pergunta. Se o Handy já baixou o Cohere, o Pink usa uma cópia desse arquivo, sem baixar de novo nem alterar o do Handy.
- A instalação conferida antes de trocar: se o download, o SHA-256 ou o npm falhar, a instalação anterior segue como estava (antes, o npm mexia no motor antes de o modelo ser conferido).

## [1.0.122] - 2026-12-22

- A faixa de abas: o espaço depois do × da aba aberta fica com o fundo do destaque, para o × não colar na borda. Esse espaço não fecha a aba.

## [1.0.121] - 2026-12-22

- A coluna de sessões à esquerda virou uma faixa de abas no topo, como no OpenCode: a conversa ganha a largura toda e a faixa tem uma linha fina embaixo, na cor do tema. Cada aba mostra o sinal de estado (giro, !, ?) e o nome; o × aparece só na aba aberta. A ordem é a de abertura, e responder não muda mais a aba de lugar. Arrastar uma aba para outra do mesmo grupo reordena, e a ordem volta ao reabrir o Pink. Quando não cabe tudo, a faixa mostra só parte das abas, com ‹N e N› para ir à vizinha.
- Os favoritos (☆/★) saíram.
- Cada aba usa a largura do próprio nome (teto de 22 colunas); só encolhe quando não cabe, e a aberta tem um espaço sem ação depois do ×.
- Sair do Pink não reabre mais sozinho: depois da confirmação, uma queda do processo na saída não reabre as sessões (a lista de abertas é mantida). Quedas fora da saída continuam reabrindo, como antes. A lista salva pela versão anterior reabre na mesma ordem.
- Saíram da tela o PT ES EN e o "sair do Pink". /idioma continua. Para sair do Pink, use alt+x ou /sair-do-pink: fecha todas as sessões e reabre na próxima vez, com a mesma confirmação de antes. /quit continua fechando só a sessão atual.

## [1.0.120] - 2026-12-21

- Enter com a lista de sugestões velha: se você digitou mais depois de a lista aparecer (por exemplo `/agente opencode fake/modelo` com o agente lento), o Enter agora envia o que está na caixa, em vez de trocar o texto pelo item da lista e perder o comando. Se a lista está em dia e o item já está completo (`/agente opencode fake/modelo`), o Enter também envia, em vez de só completar. Com a lista velha, Tab e clique não aplicam nada e a busca segue. Menções com `@` numa mensagem comum não mudam.

## [1.0.119] - 2026-12-21

- Comandos do modelo em segundo plano (bash e PowerShell) sem `timeout` não têm mais limite automático: rodam até acabar ou até ser parados. Corrige a 1.0.118, que cortava dev servers e watchers aos 120 segundos. Com `timeout`, vale o valor que você passou. O limite de 120 segundos em primeiro plano já valia para o PowerShell desde a 1.0.118, o que as notas daquela versão não citavam. O `!` digitado por você não muda.

## [1.0.118] - 2026-12-19

- Bash do modelo: sem `timeout`, o comando agora para em 120 segundos (antes podia esperar sem limite, e um `find /` travava a sessão). O modelo pode passar um `timeout` maior para builds e testes longos. O `!` digitado por você não muda.

## [1.0.117] - 2026-12-15

- Listas de escolha (/themes, /sessions e as outras) maiores que a tela agora rolam com ↑↓, seguindo o item marcado, em vez de ficar cortadas.

## [1.0.116] - 2026-12-15

- Lateral: com respiro, o horário, o ☆ e o × sobem uma linha (para a linha de cima do nome); o nome e o estado ficam com a largura toda.

## [1.0.115] - 2026-12-15

- Lateral: o horário e o ☆ × ganharam 2 colunas de folga à direita, sem encostar na borda (o × continua na coluna do último dígito do horário).

## [1.0.114] - 2026-12-15

- Lateral: o fechar virou × (menor) e ☆ × ficam colados à direita, o × na coluna do último dígito do horário.

## [1.0.113] - 2026-12-15

- Lateral: ☆ e ✕ quase colados (1 espaço entre eles); a área de clique de cada um continua grande.

## [1.0.112] - 2026-12-15

- Lateral: ☆ e ✕ ficaram mais perto um do outro.

## [1.0.111] - 2026-12-15

- Lateral: o ☆ e o ✕ perderam o quadrado de fundo; a área de clique continua grande.

## [1.0.110] - 2026-12-14

- Sessão que cai com o erro 0x80000003 (falha do Node) é reaberta sozinha, em vez de sumir da lateral.
- Lateral: fixar (☆) e fechar (✕) viraram botões grandes, de duas linhas de altura; o horário foi para a linha do estado.

## [1.0.109] - 2026-12-14

- A bolinha da lateral gira também quando o agente trabalha sozinho depois de responder (quando um subagente em 2º plano termina).

## [1.0.108] - 2026-12-14

- A tela do Pink se redesenha sozinha a cada 2 s e ao receber foco: não fica mais quebrada depois de queda e reabertura.

## [1.0.107] - 2026-12-14

- Agente com espaço no nome (ex.: Red XIII) passa a entrar como subagente no claude.
- Sessão fechada no × não volta a abrir, mesmo que o processo saia com erro ao fechar.
- Lateral: os cards ficam sempre grandes; quando não cabem, a lista rola com a roda do mouse.
- Lateral: fixar sessão (☆/★) e arrastar para reposicionar; fixadas ficam no topo, na ordem escolhida, e as demais sobem abaixo delas ao responder. Vale também depois de reabrir.

## [1.0.106] - 2026-12-13

- Sessão que cai continua reabrindo, mas não reenvia sozinha o pedido interrompido: avisa que caiu no meio de um pedido e é só mandar "continue".

## [1.0.105] - 2026-12-13

- Cada sessão reabre com o próprio agente e modelo (antes pegava o último escolhido em outra sessão).

## [1.0.104] - 2026-12-13

- A resposta que o claude dá sozinho (quando um subagente em segundo plano termina) aparece ao vivo no /agente.
- No /agente com o agente trabalhando, Ctrl+Enter envia a mensagem na hora (Enter continua enfileirando, Esc interrompe).

## [1.0.103] - 2026-12-13

- O raciocínio do claude aparece ao vivo no /agente (antes a tela ficava parada enquanto ele pensava).

## [1.0.102] - 2026-12-13

- A barra da caixa de texto e o estágio de implementação seguem o acento do tema enquanto o agente trabalha (antes rosa fixo).

## [1.0.101] - 2026-12-13

- A barra lateral de sessões usa o mesmo acento do chat no tema "system" e em terminal de 256 cores (antes caía no rosa fixo) e repinta quando o acento muda.

## [1.0.100] - 2026-12-12

- Tema único: a escolha em /themes vale em todas as sessões do mux. O estado fica num diretório privado (ACL só para o usuário no Windows), é limpo ao fechar e os diretórios parados são recolhidos na inicialização.
- O tema "system" também vale em todas as sessões: volta à sincronia com o sistema, sem gravar nada além do que o engine já grava.
- /agente claude: os agentes de MEUS AGENTES viram subagentes do claude (via --agents), roteados pelas regras do Pink; com o Thoth ligado, entram também os thoth-*. Nomes ambíguos ou inválidos são pulados e registrados em agentes.log.
- pink_tarefa aceita `edita` (padrão: só leitura). O codex roda em read-only sem edita e em workspace-write com edita.
- A triagem do Thoth é liberada ao filho claude; o nome do servidor MCP do Thoth pode ser ajustado em PINK_THOTH_MCP_NAME (padrão "thoth").
- O painel SUBAGENTES mostra a chamada direta a pink_tarefa, com início, sucesso ou falha.
- Skills de MEUS AGENTES valem no Pink nativo; nos modelos externos a resposta avisa que elas não foram aplicadas.
- Ctrl+Enter no /agente redesenha a fila na hora, como o Enter.
- Limites conhecidos: edita só é imposto no claude e no codex (no Pink nativo e no opencode, a tarefa roda com as permissões do agente); codex e opencode recebem a delegação só como orientação, sem garantia.

## [1.0.99] - 2026-12-11

- Tema: a troca também muda a lateral esquerda e as barras (divisória, confirmação e seletor).
- Lateral: a sessão que sobe na fila não volta ao lugar ao ser clicada; Esc não aparece mais como erro.
- /goal não pausa na retomada do vigia; o microfone para ao dar Enter; os subagentes em segundo plano encerram quando o processo fecha.
- Roteamento de subagentes: sem Thoth ou sem agente, vai o subagente comum; com agente, vai o agente; com Thoth e agente de mesmo nome, vale o do Pink; com Thoth, sem agente e com persona, vale a persona e cria a réplica em MEUS AGENTES.
- pink_tarefa aceita `agente` e usa o modelo, a reserva e as skills de MEUS AGENTES; modelos claude, codex e opencode rodam pelo CLI instalado, sem cair no LM Studio.

## [1.0.98] - 2026-12-11

- Lateral: a fila por aviso (concluiu, perguntou, errou) não volta ao lugar de antes ao clicar na sessão; ver a sessão só tira o destaque, e a sessão fica na posição até outra subir ou ela ser fechada. Dois avisos no mesmo milissegundo não empatam.
- Lateral com a cor do tema: a sessão ativa informa as cores do tema (accent, muted, borda, fundo, erro e claro/escuro) e a lateral do mux pinta o destaque, o card e a pergunta com elas; tema sem cor hex usa as cores padrão. A troca de tema (/themes) e o início da sessão atualizam.
- Achados da revisão da 1.0.97: o fechamento de Codex, ACP e Claude só encerra os subagentes da lateral do processo que está vivo; Esc deixa a rodada como "cancelada" (não "erro"); o vigia que cancela o OpenCode não pausa o /goal; o microfone só cria o VAD se a gravação ainda vale; o agente não fica "ocupado" para sempre se a rodada falhar antes de começar; o histórico do OpenCode lê até 600 mensagens (1.x) e não corta o par substituto; subagente de mesmo id não é trocado ao juntar o que chegou sozinho; "—", "·" e "[evidência]" não contam como prova no /goal; a conversa que mudou durante a leitura avisa em vez de sumir.

## [1.0.97] - 2026-12-11

- Ditado: com a gravação ligada, o Enter (ou o ctrl+enter, ou com o agente ocupado) envia e para a gravação; a caixa fica limpa e a transcrição que chega depois não volta para ela.
- Achados da revisão: o fim da rodada do /agente sai mesmo com erro no meio; o processo que fecha encerra os subagentes em segundo plano; rodada ok não marca subagente como falha; o Codex que morre antes de responder não prende a rodada.
- Histórico do OpenCode: linha grande fica com "…" (o par pedido/resposta não some) e só entram as partes de texto; a ordem das partes é determinística.
- /goal: placeholder ("<evidência>.", crases, parênteses, reticências) não conta como prova; espaços antes de META não zeram o veredito. Lateral: erro ou bloqueio já visto não sobe de novo.

## [1.0.96] - 2026-12-11

- /goal com /agente fecha pela última linha `META ATINGIDA` ou `META NÃO ATINGIDA` (placeholder não conta); erro do agente para a meta com aviso, e a rodada não cai no modelo do Pink.
- Subagentes em segundo plano: os encerrados saem da lateral e não voltam; os pendentes encerram quando o agente sai ou após o prazo de inatividade. Conversas repetidas alinham pela sequência, e o OpenCode lê o histórico numa consulta só.
- Lateral: ver a sessão limpa o aviso e a posição no topo; o fim da rodada chega ao motor mesmo com exceção no meio.

## [1.0.95] - 2026-12-11

- Subagentes em segundo plano (/agente, Claude, Codex e ACP) continuam na lateral depois do fim da mensagem, com o tempo correndo, até o aviso de fim; o que foi lançado não some mais quando o turno acaba. Esc, erro ou desligar o agente encerram os que ficaram.
- ctrl+enter com o agente trabalhando entra na fila como o Enter, sem interromper (só o Esc interrompe); a caixa mostra "esc interromper · enter ou ctrl+enter entram na fila".

## [1.0.94] - 2026-12-11

- Lateral em fila: a sessão que terminou, fez uma pergunta, pediu permissão ou deu erro sobe para o topo do grupo, a mais recente em cima (vale para Claude, Codex, OpenCode e o modelo do Pink). Ao abrir a sessão, o aviso some e ela volta ao lugar de antes.

## [1.0.93] - 2026-12-11

- Lateral e terminal: com um agente ligado (/agente), a sessão passa a mostrar "trabalhando" (bolinha girando) durante a rodada e volta ao normal ao terminar. Um "parou com erro" antigo não fica mais preso no "!" depois que o agente voltou a funcionar.

## [1.0.92] - 2026-12-11

- A conversa é a mesma entre o Pink e o próprio agente (Claude, Codex, OpenCode, Cline, Gemini): ao reabrir uma sessão do Pink que usa um agente, o que foi dito direto no agente (CLI, Desktop, outro Pink) depois do último pedido gravado volta para a tela. O histórico do OpenCode (banco) também aparece ao abrir pelo /resume.

## [1.0.91] - 2026-12-11

- /goal com um agente ligado (/agente): a rodada vai para o agente (Claude, Codex, opencode...) e não para o modelo do Pink, que podia estar fora do ar ("o provedor recusou o pedido"). O agente fecha cada rodada com a linha "META ATINGIDA: <evidência>" (ou "META NÃO ATINGIDA: ..."); com --check vale o código de saída do comando.

## [1.0.90] - 2026-12-11

- Claude, Codex e ACP (opencode, cline) agora se comportam igual com agente em segundo plano: a execução repinta a tela sozinha, sem esperar outra mensagem.

## [1.0.89] - 2026-12-11

- Agente em segundo plano (ex.: Tifa) aparece na lateral SUBAGENTES enquanto trabalha, e a execução do agente atualiza a tela sem precisar mandar outra mensagem.

## [1.0.88] - 2026-12-11

- Colar o caminho de uma imagem (com ou sem aspas) no campo mostra "[Image #1]" na hora, como no Claude Code; ao enviar, a imagem vai anexada ao modelo. Com um agente externo (/agente) o marcador volta a ser o caminho do arquivo, que o agente lê.

## [1.0.87] - 2026-12-11

- Lateral de sessões: as linhas de respiro em cima e embaixo de cada cartão agora levam a cor de fundo do cartão (na 1.0.86 ficavam sem cor e o cartão parecia só de 2 linhas).

## [1.0.86] - 2026-12-11

- Lateral de sessões: com altura de sobra, cada cartão ganha uma linha de respiro em cima e outra embaixo (4 linhas por sessão em vez de 2). Sem altura, volta ao cartão de 2 linhas e depois ao de 1.

## [1.0.85] - 2026-12-11

- Agente externo (/agente): o modelo aparece com o mesmo nome qualquer que seja a forma de escolher. "sonnet" e "claude-sonnet-5-5" mostram "claude · sonnet · medium" (idem opus e haiku).

## [1.0.84] - 2026-12-11

- Caminho de imagem colado na mensagem (com ou sem aspas, png, jpg, gif ou webp) vira anexo "[Image #1]", como no Claude Code: a imagem vai ao modelo e a mensagem mostra o marcador em vez do caminho. Com um agente externo ligado (/agente) o caminho segue como texto.

## [1.0.83] - 2026-12-11

- Queda 'Fatal error in , line 0 / unreachable code' (bug do V8 no Node 24): o mux agora liga sozinho o --no-maglev e o --max-opt=1 nas sessões, qualquer que seja o comando que abriu o Pink (antes só o pink24 tinha). PINK_V8_GUARD=0 desliga.
- Codex: a resposta de uma pergunta com espaço no começo ou no fim do texto não se perde mais.

## [1.0.82] - 2026-12-11

- /agente: as perguntas que o próprio agente faz (AskUserQuestion do Claude Code, request_user_input do Codex) aparecem clicáveis na janela do Pink, com "Outra resposta" para escrever, e a resposta volta ao agente. Antes ele recebia só um aprovado e seguia sem resposta.

## [1.0.81] - 2026-12-11

- Aprovação delegada: chave errada, pipe fora do ar ou resposta que não é uma decisão viram negação com erro, nunca aprovação. O agente passa a preferir a pergunta clicável do Pink ao AskUserQuestion.

## [1.0.80] - 2026-12-11

- /agente com o Claude Code: o que pede aprovação (editar arquivo, rodar comando, ler fora da pasta) agora é perguntado na janela do Pink, como no Claude Code nativo, em vez de recusado ("This PowerShell command contains multiple operations... requires approval"). Comandos encadeados (a && b) são aprovados de uma vez e a cadeia segue. "Permitir tudo" (/permissoes) continua valendo e não pergunta nada.

## [1.0.79] - 2026-12-11

- /agente com qualquer agente: o Codex também fica aberto entre as mensagens (mesmo processo e mesma conversa do começo ao fim), e o que ele responde sozinho aparece na conversa. Trocar o modelo não reabre o processo em nenhum: Claude Code e OpenCode trocam na hora, o Codex na próxima mensagem. Voltar ao modelo do Pink com o agente trabalhando não cancela: ele termina e o Pink assume, com a fila.

## [1.0.78] - 2026-12-11

- /agente: trocar o modelo no meio de uma execução não cancela mais. No Claude Code a troca é feita na hora, no mesmo processo (os workers seguem). Nos outros agentes, ou ao trocar de agente, a troca acontece quando a resposta atual termina, e as mensagens na fila vão para o novo.

## [1.0.77] - 2026-12-11

- /agente com o Claude Code: o processo fica aberto entre as mensagens, como no terminal. Antes cada mensagem abria um Claude Code novo, que fechava no fim da resposta e derrubava os workers em segundo plano ("a sessão reiniciou"). O que o agente responde sozinho, quando um worker termina, aparece na conversa. Esc interrompe só a resposta, sem matar os workers.

## [1.0.76] - 2026-12-11

- Mensagem na fila com o modelo do Pink mostra "> mensagem" e "└ Na fila", como no /agente, em vez de "Steering: ... / Alt+Q to edit all queued messages". A correção antiga só valia para uma cópia do motor que o Pink não usa.
- Arrastar para copiar sem a barra (1.0.72) passa a valer de verdade: estava na mesma cópia sem uso.

## [1.0.75] - 2026-12-11

- /agente: as perguntas do agente (Claude Code, Codex) com opções aparecem clicáveis na janela do Pink (ferramenta pink_pergunta), com "Outra resposta" para escrever. Antes o Claude Code no Pink não tinha como perguntar com opções e listava em texto.

## [1.0.74] - 2026-12-11

- Meus agentes rodam pelo Claude Code e pelo Codex instalados, com o login e a cota deles, sem /login no Pink: modelo "claude/sonnet", "claude/haiku" ou "codex/gpt-6.1-terra" no agente. Vale como subagente e na conversa direta; a reserva segue no mesmo programa.

## [1.0.73] - 2026-12-11

- Log de quedas: guarda as últimas 60 linhas da tela (eram 15). O erro fatal do motor do Node escreve a causa acima de umas 25 linhas de pilha, e com 15 ela ficava de fora.

## [1.0.72] - 2026-12-10

- Arrastar com o mouse para copiar leva só o texto: sai a barra rosa da sua mensagem (▌), o "●" da resposta e o recuo de 1 coluna das linhas da resposta. Tabelas e árvores com "│" ficam como estão.

## [1.0.70] - 2026-12-09

- Log de quedas: quando uma sessão cai sozinha, o `crash.log` (`~/.pink/agent`) guarda, além do código, as últimas 15 linhas da tela dela.
- Erro fatal do Node (memória esgotada) no Pink ou nas sessões deixa o relatório do Node em `~/.pink/agent`, para descobrir a causa da queda.

## [1.0.69] - 2026-12-09

- `/goal`: o limite de minutos agora corta também uma rodada travada no meio (antes só valia entre rodadas).
- `/automacao`: arquivo sem permissão de leitura não é mais tratado como lista vazia (nada é gravado por cima); antes de disparar, relê o arquivo para não repetir o que outra janela do Pink na mesma pasta já rodou; mensagem diz "sem permissão ou corrompida" em vez de só "corrompida".
- Aba do terminal: fechar ou derrubar uma sessão que trabalhava não mostra mais o ✳️; o relógio do círculo para quando a sessão encerra.
- Testes: os drivers do f50 e do layout carregam o `.ts` direto (os 42 erros antigos sumiram) e as expectativas foram atualizadas.

## [1.0.68] - 2026-12-08

- Aba do terminal: enquanto alguma sessão trabalha, o título mostra o mesmo círculo girando da lateral (`◜ Pink - pasta`); quando termina, mostra `✳️ Pink - pasta` até você voltar ao Pink (tecla, clique ou foco). Ao sair, a aba volta ao nome do shell.

## [1.0.67] - 2026-12-08

- Permissões: regras por regex (`bash(/^git (push|reset)/)`, com flags) e por parâmetro da chamada (`mcp__thoth__board_move(status=concluido*)`, `web_fetch(url=/evil\.com/)`), em allow, ask e deny. Regex inválida torna a regra inválida (sem tela, nada roda até corrigir). `bash(command=padrão)` vale como `bash(padrão)`.
- Permissões: `git -C pasta push` é lido como `git push`, então uma regra de `git push` não é contornada por opção antes do subcomando.

## [1.0.66] - 2026-12-08

- `/diff`: painel ao vivo com o que mudou na pasta, atualizado enquanto o agente trabalha.
- `/automacao` (ou `/automation`): tarefas agendadas que rodam enquanto o Pink estiver aberto (intervalo mínimo de 5 minutos, até 20 automações; se o Pink estava fechado na hora, roda uma vez ao reabrir).
- `/goal <condição> [--check "<comando>"]`: o agente continua até cumprir a meta; com `--check`, o comando decide.
- `/usage`: consumo de tokens e custo da sessão.
- `/worktree novo|status|sair`: trabalha num branch `pink/<nome>` isolado e volta com merge.
- Hooks novos: UserPromptSubmit, PreCompact, Notification e SubagentStop.

## [1.0.65] - 2026-12-08

- Resumo ao voltar: depois de 2 minutos ou mais fora do terminal ou da sessão, o Pink mostra uma nota com o que mudou (arquivos alterados, erros, subagentes e jobs que terminaram, se o agente terminou ou espera você). Não mostra nada se nada mudou. `/recap` mostra a qualquer hora. Só conta arquivos escritos pelas ferramentas de escrita e edição, não os alterados por comandos do shell.
- `/side` e `/btw`: pergunta rápida em paralelo, que não entra no histórico nem interrompe o turno. A resposta aparece num painel que o esc fecha. Uma por vez, com limite de 60 s.
- No mux, as sessões passam a receber o foco do terminal; uma sessão em segundo plano que termina avisa na hora, em vez de esperar 20 s.

## [1.0.64] - 2026-12-08

- Agente com modelo `opencode/…` também recebe as skills marcadas (antes só a conversa direta e a equipe recebiam).

## [1.0.63] - 2026-12-08

- Skills por agente: em MEUS AGENTES, o agente ganhou a opção "Skills do agente". Você marca (até 5) as skills já instaladas no Pink, e o agente passa a seguir o texto delas em todo pedido, na conversa direta e quando o líder da equipe o chama. Skill ausente ou grande demais vira aviso, sem quebrar o agente. A ferramenta `agente_criar` também aceita `skills`.

## [1.0.62] - 2026-12-08

- A barra do topo mostra o medidor de contexto (tokens e % da janela) sempre que cabe, também com o Pink pela metade da tela; sem espaço, o medidor encolhe antes de sumir.
- Clicar em um agente seu que está trabalhando em segundo plano não abre mais uma sessão vazia: mostra há quanto tempo ele trabalha e em quê. Passos ao vivo só existem para subagentes em primeiro plano.

## [1.0.61] - 2026-12-07

- Clique em MEUS AGENTES num agente que está trabalhando volta a abrir a janela ao vivo. Antes, com a sessão trocada ou recarregada, o atalho usava um contexto vencido e o erro sumia sem aviso; agora ele tenta de novo com a tela atual e, se ainda falhar, roda `/acompanhar`. O mesmo plano B vale para abrir a conversa de um agente.

## [1.0.60] - 2026-12-05

- Turno que termina sem texto de resposta não fica mais em silêncio: o Pink mostra um aviso "O turno terminou sem resposta" com o motivo quando ele é conhecido (erro do provedor, limite de tokens de saída, parou depois de chamar ferramenta, só raciocinou). Turno com resposta e turno interrompido por você não mostram aviso. No subagente, o agente principal continua recebendo `Status: blocked` com o motivo (resposta vazia), como desde a 1.0.57.

## [1.0.59] - 2026-12-05

- Pedido entre sessões tem estado: o `session_send` devolve um id e o pedido passa por na fila, rodando, concluído, falhou, interrompido ou cancelado. A ferramenta `session_request` consulta o estado (com o resultado ou o motivo) e `session_cancel` cancela o que ainda está na fila. Quando o pedido termina, a sessão que pediu recebe um aviso, sem abrir turno.
- Com `key`, reenviar o mesmo pedido à mesma sessão não roda de novo: devolve o estado ou o resultado que já existe.
- Pedido que estava rodando e perdeu o sinal de vida (a outra sessão fechou ou caiu, ou ficou 30 minutos sem nenhuma atividade) passa a interrompido e quem pediu é avisado; `PINK_BUS_IDLE_MIN` muda o tempo. Registros de pedido saem depois de 24 horas.

## [1.0.58] - 2026-12-05

- Modelo pequeno recebe menos ferramentas: com janela de contexto até 32768 (ou `PINK_TOOL_SEARCH=1`), o prompt leva só as essenciais (ler, comando, editar, escrever) e a `find_tools`, que devolve nome e assinatura das outras pelo termo e as carrega na hora. Ferramenta chamada com nome errado responde para usar a busca. Modelo grande fica como antes, e subagente também (já recebe a lista do agente); `PINK_TOOL_SEARCH=0` desliga e `PINK_TOOL_SEARCH_CTX` muda o limiar.

## [1.0.57] - 2026-12-05

- Subagente que falha não volta mais com o erro cru nem em silêncio: o agente principal recebe uma nota do Pink com `Status: blocked`, o motivo (contexto estourado, modelo fora do ar, resposta vazia, sem resposta, erro) e o último passo que o subagente fez, e decide se tenta outro modelo, outro agente ou avisa você. Vale para subagente único, em paralelo, em cadeia e em segundo plano.
- Subagente sem nenhuma mensagem por 30 minutos é encerrado pelo Pink e volta como `blocked`; `PINK_SUBAGENT_IDLE_MIN` muda o tempo (uma ferramenta que roda calada mais que isso também é cortada).

## [1.0.56] - 2026-12-05

- IA local aparece sozinha: ao abrir, o Pink pergunta ao LM Studio (`localhost:1234`) e ao Ollama (`localhost:11434`) quais modelos eles têm e registra cada um com a janela de contexto que o servidor informa (no LM Studio, a do modelo carregado; não carregado, o máximo até 131072). Modelo de visão aceita imagem; embeddings ficam de fora. O que está no `models.json` continua valendo (chave, cabeçalhos e modelos escritos à mão) e os detectados se somam. Sem servidor, nada muda. `PINK_LOCAL_AI=0` desliga; `LMSTUDIO_BASE_URL` e `OLLAMA_HOST` trocam o endereço.

## [1.0.55] - 2026-12-04

- Abrir pelo /resume uma sessão do Claude que está aberta em outro lugar não cria mais uma cópia sozinho: o Pink pergunta se é para continuar a mesma conversa ou abrir uma cópia (Esc = cópia, que não mistura mensagens).

## [1.0.54] - 2026-12-04

- O indicador de trabalhando na lateral volta a ser o círculo em linha girando (◜◠◝◞◡◟), a 150 ms; o círculo cheio e a bola foram descartados.

## [1.0.53] - 2026-12-04

- As telas do motor (confiar na pasta, /resume, configurações, login, modelo, mensagens de status e erro) aparecem no idioma do Pink: português, espanhol ou inglês. Os textos vêm de um dicionário aplicado no build, que falha se um texto mudar de lugar.
- Troca de idioma: PT · ES · EN no topo da lateral de sessões (um clique) ou `/idioma pt|es|en`. A escolha fica gravada, vale antes do idioma do Windows e passa para todas as sessões abertas em menos de um segundo; parte dos menus só muda ao reabrir o Pink.

- Sessão de outro agente aberta pelo /resume abre como sessão em andamento: editor embaixo, sem a caixa no meio da tela e sem o "Nova sessão iniciada".
- O indicador de trabalhando na lateral é um círculo cheio que gira (◐◓◑◒), bem maior que o arco de antes. (Na 1.0.54 virou uma bola.)
- "+ nova sessão" na lateral lista embaixo só as sessões que não estão abertas; sessão de agente aparece com o primeiro pedido em vez de "(sem mensagens)".

## [1.0.52] - 2026-12-04

- Abrir pelo /resume uma sessão do Claude Code, Codex, Cline ou Gemini mostra na tela as últimas conversas dela (pedido e resposta); antes a sessão abria em branco, com o histórico só no agente.

## [1.0.51] - 2026-12-04

- O /resume mostra também as sessões do Claude Code, Codex, OpenCode, Cline e Gemini feitas na mesma pasta, com o nome do agente na frente.
- Escolher uma delas abre o Pink já no /agente daquele agente, continuando a conversa dele com todo o histórico. Sessão do Claude aberta agora em outro lugar continua numa cópia, sem os dois gravarem no mesmo arquivo.
- Excluir uma dessas sessões pede confirmação e a move para `~/.pink/agent/lixeira-externa` (a do OpenCode é exportada para lá antes de sair). Sessão em uso agora não é excluída.

## [1.0.50] - 2026-12-04

- Clicar no texto da caixa de digitar põe o cursor ali (antes só pelas setas).
- Clicar num dos MEUS AGENTES abre a sessão dele mesmo com a principal trabalhando (antes só aparecia "espere a resposta terminar").
- O círculo de "trabalhando" segue girando enquanto há subagente ou comando em 2º plano; o aviso de "terminou" vem quando o último acaba.
- O card da sessão pisca (âmbar quando terminou, rosa quando pergunta) até você abrir a sessão.

## [1.0.49] - 2026-12-03

- Cada sessão principal tem a sessão de cada agente seu: clicar nele em MEUS AGENTES abre essa sessão com o que ele fez como subagente, e você continua a conversa ali.
- O menu de modelos do `/agente` reaproveita a lista já buscada e avisa na conversa quando está buscando.
- A sessão principal conhece os seus agentes: pedir algo a "todos" chama cada um em paralelo, em vez de dizer que não dá.
## [1.0.48] - 2026-12-03

- A barra `▌` agora aparece também na sua mensagem durante a conversa com o `/agente` (Claude Code, Codex, OpenCode), onde ainda saía o `>`, na mesma altura da mensagem nativa.

## [1.0.47] - 2026-12-02

- Sua mensagem no histórico volta a ter a barra rosa `▌` na lateral (em vez do `>`), com o fundo do tema, para separar o que você escreveu do que o Pink respondeu.
- Mais destaque nas respostas, como no OpenCode: o **negrito** ganha a cor de aviso do tema, títulos e marcadores de lista ficam azuis e o código inline âmbar, nos 40 temas.

## [1.0.46] - 2026-12-01

- O `thoth-pro` e os outros modelos do gateway Thoth voltam a aparecer sozinhos: a extensão `pink-gateway.ts` estava no pacote, mas não era carregada.
- Menos quedas do Pink: erro de `EBUSY`/`EPERM` na limpeza do barramento entre sessões (Windows) e `EPIPE` ao escrever num agente externo ou num terminal que já fechou não derrubam mais o programa.

## [1.0.45] - 2026-11-30

- Com o provedor `thoth` o Pink não manda mais a memória do projeto (nome, dados pessoais) ao modelo: o gateway é compartilhado e o modelo tomava o nome do usuário por nome próprio. `PINK_MEMORY_SKIP_PROVIDERS` muda a lista.

## [1.0.44] - 2026-11-30

- Modelos que o gateway Thoth acrescenta (como o `thoth-pro`) já vêm com o seletor de esforço ligado (baixo, médio, alto); o gateway usa o esforço para escolher quantos modelos participam. Os cabeçalhos do provedor no `models.json` não se perdem ao registrar.

## [1.0.43] - 2026-11-30

- Os modelos do gateway Thoth aparecem sozinhos: ao abrir, o Pink pergunta ao provedor `thoth` do `models.json` quais modelos ele serve (`GET /v1/models`) e registra os novos, como o `thoth-pro`. Sem rede, nada muda. `PINK_GATEWAY_MODELS=0` desliga.
- Escolher no `/model` o modelo que já estava selecionado também desliga o agente externo (antes a caixa seguia dizendo "opencode · deepseek" com `Model: thoth` no topo).

## [1.0.40] - 2026-11-29

- O Pink registra em `~/.pink/agent/crash.log` quando abre e quando fecha (e o relatório do Node numa falha fatal). Se ele cair de novo sem deixar a linha de saída, sabemos que foi encerrado por fora.

## [1.0.39] - 2026-11-29

- "Permite tudo" não volta mais sozinho ao modo padrão quando o Pink recarrega as extensões (troca de sessão, /reload); vale até fechar o Pink ou trocar o modo, como o aviso diz.

## [1.0.38] - 2026-11-29

- `/agente`: quando o Claude Code ou o Codex avisam que a cota acabou (como texto da resposta), o Pink trata como falha: ponto "sem cota" e aviso acima da caixa.
- Novo `/efeitos`: completo, reduzido (sem animação) ou simples (sem animação e sem cor); fica salvo.
- Revisão do Renoir: o ponto antes do modelo só aparece com problema e com texto curto; modo plano em lavanda e "permite tudo" em magenta; o subagente trabalhando gira um arco (não repete o giro da etapa) e voltou o espaço antes do nome; o anel gira também com o agente parado; o aviso do limite do ChatGPT usa o mesmo aviso acima da caixa; "ctrl+enter envia agora" igual na caixa e na fila.

## [1.0.37] - 2026-11-29

- Ponto de conexão com o provedor antes do modelo (verde quando responde; com problema mostra a causa: cota ou limite esgotado, sem acesso, sem conexão, pedido recusado) e aviso curto acima da caixa quando a resposta falha, a conversa é compactada ou a compactação falha. Vale no Pink e no `/agente`.
- A barra da caixa muda de cor com o modo: âmbar (pergunta tudo), azul (plano), vermelho (permite tudo); no padrão continua rosa.
- Subagente trabalhando ganha um ícone girando no lugar da bolinha parada.

## [1.0.36] - 2026-11-29

- Mensagem na fila, como no Claude Code: embaixo dela aparece "└ Na fila · ctrl+enter envia agora" no `/agente` (interrompe o agente e manda a fila) e "└ Na fila · entra no próximo passo" no modelo logado. O texto da fila do modelo logado saiu do inglês.

## [1.0.35] - 2026-11-29

- As etapas ficam alinhadas com as linhas de ferramenta logo abaixo (um espaço a menos à esquerda).

## [1.0.34] - 2026-11-29

- Enquanto trabalha, só a etapa atual anima e traz o tempo e os tokens; a linha "Trabalhando" de baixo saiu (modelo logado e `/agente`).
- A etapa mostra só o nome; o comando ou arquivo fica na linha da ferramenta, sem repetir.
- Comando que termina com código de saída diferente de 0 aparece com "erro" e a etapa fica com ✗, também no `/agente` (OpenCode e ACP mandam "Exit code" no texto).

## [1.0.33] - 2026-11-29

- Reabrir uma sessão com conversa só do `/agente` abre direto na conversa, com a caixa de digitar embaixo, em vez da tela inicial.

## [1.0.32] - 2026-11-28

- Valem nos modelos logados e no `/agente`: rastro das etapas do trabalho com ícones animados, fechamento "Pronto · operações · tempo · tokens" e a barra da caixa pulsando enquanto o agente trabalha.
- O resultado de comando (e de ferramenta com erro) aparece preso ao comando com `⎿`, com as últimas linhas e "N linhas ocultas".
- Pedido de permissão vem numa caixa com moldura.
- ↑ e ↓ trazem as mensagens já enviadas, também depois de reabrir o Pink.
- Tela inicial: logo em degradê com uma faixa de luz ao abrir, caixa mais limpa; a barra de baixo mostra o modo e o modelo.
- Cores com recuo para terminais de 256 e 16 cores e versão legível em tema claro (`PINK_COLORS` força; `PINK_REDUCED_MOTION` para as animações).

## [1.0.29] - 2026-11-28

- Nos modelos logados no Pink e no `/agente`: ao lançar subagentes, o chat mostra o bloco "N subagentes lançados" com o nome e a tarefa de cada um, sem ficar escondido no resumo.

## [1.0.28] - 2026-11-28

- `/agente opencode`: subagente que o OpenCode lança sozinho, depois da resposta, volta a aparecer na lista, e o que está trabalhando não aparece mais como pausado.
- `/agente`: o trabalho que o agente faz depois do fim do turno sai num bloco só; antes cada passo virava um bloco repetindo o nome do agente e o modelo.

## [1.0.27] - 2026-11-28

- `/agente` (OpenCode e outros ACP): a resposta que o agente manda depois do fim do turno (subagente ou comando em segundo plano que terminou) agora aparece no chat; antes era descartada e o agente parecia ter parado. Pedidos de permissão nesse intervalo continuam sendo perguntados.

## [1.0.26] - 2026-11-28

- `web_search` usa o servidor wigolo local (`127.0.0.1:3333`) quando ele está no ar; sem ele, ou se a resposta não for dele, segue no DuckDuckGo como antes. Nada novo para configurar.

## [1.0.25] - 2026-11-27

- Comando com argumento já completo (`/modo plano`, `/modo tudo`, `/themes <nome>`...) roda com um Enter; antes o Enter só aceitava a sugestão e o texto ia para o chat.
- Testes de tela dos comandos com `/` (`tests/test_pink_slash_commands.py`).

## [1.0.24] - 2026-11-27

- `/permissoes` agora abre um menu: permitir tudo, só confirmar o perigoso (padrão), perguntar tudo ou ver as regras. Antes só mostrava um aviso e parecia não fazer nada.
- Novo modo "permitir tudo" (também `/modo tudo`): nada pede confirmação, nem comando destrutivo nem arquivo protegido; só as regras `deny` que você escreveu continuam bloqueando. Vale também para os agentes do `/agente` (o Claude Code roda com `bypassPermissions`). Pede confirmação ao ligar, aparece como "Build (permite tudo)" e não entra no ciclo do `alt+m`.

## [1.0.23] - 2026-11-27

- A coluna de sessões e o seletor de sessão seguem o idioma (português, espanhol ou inglês), como o resto do Pink; o "erro" das linhas de comando também.

## [1.0.22] - 2026-11-27

- Com o `/agente` ligado, ALTERAÇÕES lista os arquivos que ele editou (já durante a resposta) e SESSÃO mostra os tokens e o modelo dele, não os do modelo do Pink.

## [1.0.21] - 2026-11-27

- Enquanto trabalha, a tela mostra o que está acontecendo (pensamento, comandos e ferramentas, texto que vai chegando), do mesmo jeito para o `/agente` (Claude Code, Codex, OpenCode), modelo de provedor logado e modelo local.
- `/agente`: o texto e o pensamento do Claude Code aparecem enquanto chegam, e o comando do Codex aparece quando começa, não só quando termina.

## [1.0.20] - 2026-11-27

- Novo `/esforco`: troca o esforço do agente ligado pelo `/agente` sem abrir outra conversa; mostra os níveis do modelo e avisa quando o agente não informa nenhum.

## [1.0.19] - 2026-11-27

- `/resume`, `/settings`, `/tree` e outros comandos sem opções, quando digitados com um texto depois, não são mais enviados ao modelo: o Pink avisa.
- Excluir sessão agora pergunta na própria linha.
- A lista de sessões mostra o nome em vez de "(sem mensagens)".
- Comandos sem ficar no escuro: o espaço depois do comando (e de cada nível, como em /agente <agente> <modelo>) abre as
  opções; /loop, /review, /themes, /modo, /processos e /subagentes sugerem o que vale, com descrição.
- Argumento errado diz o que vale em vez de fazer outra coisa calado (/memoria, /microfone, /sandbox, /tela,
  /processos, /subagentes, /themes, /review, /session-open e os comandos sem opções, como /context e /notificacoes).
- Avisos de "nada para mostrar" ou "não instalado" dizem o que fazer (/agente, /review, /sessoes, /sessions, /todos).
- /skill-nova avisa o que está fazendo.

## [1.0.18] - 2026-11-27

- Subagentes aparecem enquanto trabalham: na lateral eles não somem mais quando a coluna está cheia, e no /agente o
  subagente em segundo plano do Claude fica na lista até terminar de verdade (no Codex, interrompidos também saem).
- O rótulo mostra só o nível de esforço ("Sonnet 5.5 · medium").
- A cota do Claude e do Codex não precisa mais do Thoth.
- Os itens do Thoth só aparecem com um MCP dele configurado no Pink; sem ele fica só uma linha apontando thothdev.ia.br.
- Sessão que cai reabre sozinha (no máximo 3 vezes em 10 min). Isso não corrige a causa da queda.
- Aviso quando a conta ChatGPT bate o limite de Subscription Sharing.

## [1.0.17] - 2026-11-26

- Esc com o /agente trabalhando interrompe o agente. Antes o Esc ia para o Pi, que não sabe do /agente: dois Esc abriam a
  árvore da conversa, voltavam a sessão para antes do pedido (a resposta ficava num galho sem ele e o /resume parecia
  vazio) e punham o prompt inteiro de volta na caixa.

## [1.0.16] - 2026-11-26

- Esc com o /agente preso (ex.: opencode esperando um subagente que nunca abre) agora encerra o agente de verdade: no
  Windows o Pink matava só o cmd do npm e o opencode.exe seguia vivo, segurando o "Trabalhando" para sempre.
- O "Trabalhando" avisa quando o agente fica 3 min sem mandar nada: "sem resposta há 32m · esc interrompe".
- Esc com texto na caixa limpa a caixa primeiro (como no Claude Code); o próximo Esc interrompe.
- Na tela dividida, quando o rótulo e as dicas não cabem juntos, as dicas ficam embaixo alinhadas à esquerda, sem o
  recuo solto.

## [1.0.15] - 2026-11-26

- /agente funciona como um modelo logado:
  - a sessão é gravada já na primeira mensagem ao agente e aparece na lista com o seu pedido como título (antes uma
    sessão só com o agente não ia para o disco e sumia se o Pink fechasse);
  - o fim de cada resposta do agente faz o mesmo que o do modelo do Pink: título automático, coluna de sessões
    atualizada, círculo do pink mux, sessão lembrada pelo mux, notificação e hook Stop;
  - /undo desfaz também o último pedido ao agente e os arquivos que ele mudou (a conversa interna do agente não volta).
- Trocar entre o modelo do Pink e o /agente continua de onde o outro parou, nos dois sentidos: o agente recebe o que
  aconteceu na conversa desde a última resposta dele, e ir para o agente com o modelo respondendo para o modelo e passa
  o pedido ao agente.
- Os subagentes do /agente seguem a mesma regra dos do Pink: com a lateral ligada, só nela; sem ela, embaixo da caixa.
- ctrl+enter funciona no Windows Terminal (o Pink pergunta ao Windows se o ctrl está apertado, como já fazia com o
  shift).

## [1.0.14] - 2026-11-25

- /agente opencode: os subagentes dele voltam a aparecer (o Pink olhava o transporte "acp" em vez do nome do agente).
- Uma linha vazia entre o "Trabalhando" e a caixa também no modelo do Pink, como já era com o /agente.
- Trocar o modelo do Pink com o agente trabalhando derruba o agente na hora e o novo modelo continua o pedido, com o
  que o agente já fez na conversa. Antes os dois trabalhavam ao mesmo tempo.
- Com o /agente trabalhando, o círculo da sessão gira na lateral do pink mux.

## [1.0.13] - 2026-11-25

- Subagentes: na tela cheia ficam na coluna da direita, abaixo da SESSÃO; fora dela (modo regular ou terminal
  estreito), embaixo da caixa de digitar, como no Claude Code. Vale para os do Pink, do DAG do Thoth e do /agente.

## [1.0.12] - 2026-11-25

- Comandos com opções: o Tab no nome (/microf + Tab) completa e já mostra as opções; Enter sem nada abre um menu
  (/microfone, /tela, /sandbox, /memoria, /processos, /subagentes). /agente e /modo seguem como eram.
- /microfone falar e /microfone parar: ditar sem clicar no botão, que só aparece na tela cheia.
- Sem a coluna da direita (modo regular ou terminal estreito), os subagentes do Pink e do DAG do Thoth aparecem acima da
  caixa enquanto rodam; uma linha vazia separa o "Trabalhando" da caixa de digitar.
- As personas do Thoth (instaladas pelo thoth-client) viram subagentes do Pink pelo nome curto: tifa, cloud, vincent...

## [1.0.11] - 2026-11-25

- /agente como o OpenCode: o trabalho antes da resposta vira uma linha "+ 2 comandos, 3 pensamentos" que abre com
  clique; cada "+ Pensou · 5.3s" abre e mostra o raciocínio. Ctrl+T abre o de todas.
- /agente: as mensagens na fila ficam em cima do "Trabalhando", com uma linha vazia até a caixa. Ctrl+Enter interrompe
  o agente e manda na hora, junto com a fila. A caixa mostra "esc interromper · ctrl+enter enviar agora".
- Permissão pedida pelo agente (opencode e os outros ACP) diz o que ele quer fazer: tipo, comando, arquivos e motivo.
  As opções aparecem como "Sim / Não".
- As personas do DAG do Thoth (`thoth-client dag run`) aparecem em SUBAGENTES enquanto ele roda: quem está rodando,
  esperando, pronto ou falhou (o Thoth grava `.thoth/dag/live.json`).
- /agente: os subagentes de todos os agentes aparecem em SUBAGENTES, rodando, pausado, pronto ou falhou: Claude Code
  (Task/Agent), Codex (spawnAgent) e os ACP (opencode, cline, gemini, qwen, goose, copilot). No opencode, o Pink lê
  também as sessões filhas no banco dele (só leitura), e os de segundo plano seguem na lista depois da resposta. Sem a
  lateral (terminal estreito), a lista fica acima da caixa.
- SUBAGENTES passou para o fim da lateral, abaixo da SESSÃO.
- A lista de comandos não some mais no meio da palavra (digitando /resume, ela sumia no "/resu").

## [1.0.10] - 2026-11-24

- Microfone opcional, como no Claude e no Codex desktop: `/microfone instalar` (com o seu ok, ~530 MB uma vez) põe o
  mesmo modelo do OpenBot, NVIDIA Parakeet TDT 0.6B v3, rodando local com o sherpa-onnx. Na tela cheia, a caixa de
  digitar ganha o botão "◉ falar": a fala aparece ao vivo na caixa, e "‖ pausar", "■ parar" (o texto fica na caixa)
  e "➤ enviar" (manda ao agente). O áudio não sai da máquina; sem instalar, nada muda.
- Inclui tudo da 1.0.9 (a 1.0.9 também está no npm).

## [1.0.9] - 2026-11-24

- COTA: quando o uso do plano não chega, a lateral diz o motivo (`thoth-client` fora do PATH, antigo, lento ou com
  resposta inválida) em vez de só "sem dado do plano"; um aviso impresso antes do JSON não quebra mais a leitura.
- THOTH: sem o Thoth instalado, a seção mostra uma apresentação curta com o site (thothdev.ia.br).
- Versão nova: ao abrir, o Pink avisa quando há versão mais nova no npm e diz para rodar `pink update` (com o Pink
  fechado); o link do changelog leva ao CHANGELOG no GitHub. `PINK_SKIP_VERSION_CHECK=1` desliga a consulta.
- `/agente`: a mensagem enviada enquanto o agente trabalha aparece em cinza acima da caixa, como no Claude Code, no
  lugar do aviso "Na fila"; ela some quando é enviada.
- `/agente` com opencode e outros agentes ACP: cada passo da partida (initialize, session/new, modelo) tem prazo de
  2 min e percebe o agente morto; um agente travado (ex.: um MCP que não abre na máquina) vira erro em vez de
  "Trabalhando" sem fim, e o Esc solta.
- Caixa de digitar: linha vazia também embaixo do rótulo ("Build · modelo"), como a do OpenCode.
- `/agente`: reabrir a mesma sessão do Pink (`/sessions`, `pink -c`) e escolher o mesmo agente continua a conversa
  dele (claude `--resume`, codex `thread/resume`, opencode e ACP `session/load`); sessão nova do Pink começa do zero.

## [1.0.8] - 2026-11-24

- Publicada no meio do trabalho, com só parte das mudanças acima; use a 1.0.9.

## [1.0.7] - 2026-11-24

- `/agente`: os menus de agente, modelo e esforço têm busca, como o `/model` (digite para filtrar, setas, Enter, Esc).
- `/agente` com opencode e outros agentes ACP: o agente já liga e abre a sessão quando é escolhido; a primeira mensagem
  não espera a partida a frio (19 s → 8 s no teste com o opencode).

## [1.0.6] - 2026-11-24

- `/agente`: ferramentas seguidas viram uma linha de resumo, como no Claude Code (`→ tela · 26 ações: click ×6, ...`,
  `→ Leu a.ts ×2`).
- Pink nativo: a tela tem nome próprio no grupo de ferramentas (`Usou a tela (26 ações), leu 1 arquivo`).
- A 1.0.5 ficou presa no npm (staged) e não foi publicada; o que estava nela vem nesta.

## [1.0.5] - 2026-11-24

- `/agente`: escolha do esforço (`/agente codex gpt-5.5 high`, ou o menu depois do modelo) no Claude e no codex; o
  opencode não tem esforço.
- `/agente`: mensagem enviada enquanto o agente trabalha entra na fila e vai quando ele terminar (`/agente off` descarta).
- `/agente`: as chamadas da tela dizem o que fizeram (`→ tela · click 120, 340`, `→ tela · type_text "RTX 5070 Ti"`) e
  ferramentas seguidas ficam juntas, sem linha em branco.
- `/agente` com codex: a tela do Pink e o `pink_tarefa` têm até 16 min por chamada (o padrão do codex, 60 s, estourava
  com a confirmação esperando a pessoa).
- Contorno da `/tela`: fica aceso enquanto o agente trabalha e apaga quando ele termina (antes apagava 4 s depois de
  cada ação e piscava).
- A ferramenta de tela pede ao agente que siga até terminar o pedido, sem parar depois de uma ação.

## [1.0.4] - 2026-11-24

- `/tela`: no pedido de confirmação, "Sim, e não perguntar de novo para o msedge.exe" libera aquele programa até
  `/tela desligar` (terminais seguem pedindo sempre, com a segunda confirmação). O título da janela sai com acento
  ("páginas", não "p�ginas").
- Contorno da `/tela`: por dentro da janela e só no monitor dela (por fora, a janela maximizada ficava só com a borda de
  baixo, ainda mais com dois monitores); na captura da tela inteira, um contorno em cada monitor.

## [1.0.3] - 2026-11-24

- `/agente`: só uma linha em branco entre o pedido e a resposta do agente (eram três).
- `/agente` com opencode e os outros agentes ACP: o programa do agente fica aberto entre as mensagens. Só a primeira
  demora (~15 s para subir e abrir a sessão); as seguintes levam ~2 a 4 s. Fecha no `/agente off`, ao trocar de agente,
  ao cancelar, se der erro e ao sair do Pink.
- "Trabalhando… (6s · ↓ 306 tokens)", com parênteses como no Claude Code, colado na caixa (sem a linha em branco entre
  os dois), no Pink e no `/agente`.
- `/agente`: o agente usa a tela do Pink pela ferramenta `pink_tela` (MCP do Pink): vale a tela que você ligou com
  `/tela ligar`, e cada clique ou digitação pede confirmação na janela do Pink. Antes ele ia pelo `pink_tarefa`, que roda
  outro Pink com a tela desligada. A linha da ferramenta mostra o nome dela (ex.: `→ pink_tela`), não `→ execute`.

## [1.0.2] - 2026-11-24

- `/agente`: a conversa fica igual à do Pink: "> oi", "+ Pensou", "→ Rodou: ...", "→ Leu ...", "●" e o rodapé
  "opencode · big-pickle · 7s · ↓ 49 tokens"; "Trabalhando · 2s · ↓ 0 tokens" acima da caixa, como o do Pink.
- `/agente` + espaço lista `off` e os agentes instalados; `/agente codex ` lista os modelos dele.
- Agentes ACP (opencode e outros): o comando e o arquivo de cada ferramenta, o pensamento e o modelo de verdade aparecem.

## [1.0.1] - 2026-11-23

- `/agente`: aparece "<agente> trabalhando · Ns" embaixo da caixa enquanto o agente responde; com um agente ligado, o
  primeiro item do menu é "Voltar ao Pink" (o mesmo que `/agente off`); as mensagens aparecem como "Você → opencode" e
  "opencode · modelo", em vez dos tipos crus `[pink-agente-pedido]` e `[pink-agente]`.
- README em inglês, com o logo e a tela.
- `/sugestao [texto]` abre a página de ideias do Pink (GitHub Discussions), com o texto como título. Doação pelo Ko-fi
  (`npm fund @thothdev/pink` e o botão Sponsor do GitHub).

## [1.0.0] - 2026-11-23

Primeira versão pública: código aberto (MIT) em https://github.com/ricardopiresqa/pink e pacote `@thothdev/pink` no npm. As
versões abaixo (`1.4.0-pink.N`, com o número do Pi 1.4.0 de base) eram internas.

- Agentes instalados (Claude Code, Codex e os que falam ACP: opencode, cline, copilot, qwen, goose, gemini) como subagentes e
  no `/agente <nome> [modelo]`, que passa a sessão a eles com continuidade, as regras, as skills e os MCPs do Pink, e o
  próprio Pink como MCP (`pink_tarefa`).

## [1.4.0-pink.13] - 2026-11-17

- O logo e o resumo da sessão voltaram a aparecer ao sair (`/quit`, Ctrl+C duas vezes). Desde a lateral de sessões, a
  sessão roda num terminal virtual e o fechamento sumia junto com ele; agora a lateral o imprime no terminal real.
  Sair pelo menu da lateral ou pelo × também mostra: a lateral pede `/quit` à sessão e só encerra à força se ela não
  sair em 4 segundos.
- `tools/importar_claude.py`: converte uma sessão do Claude Code numa sessão do Pink (a conversa principal, com as
  compactações viradas em resumo do Pink; o raciocínio do Claude e os subagentes ficam fora).

## [1.4.0-pink.12] - 2026-11-17

- Web nativa, sem MCP: com modelo da OpenAI o Pink liga a busca do próprio provedor, como o Codex e o Claude Code
  (`PINK_WEB_HOSTED=0` desliga). Para qualquer modelo há `web_search` (DuckDuckGo, sem chave) e `web_fetch` (lê a
  página como texto, só http/https, até 40 mil caracteres, 20 s de limite), pelo codemode. O conteúdo da página vem
  marcado como dado de fora; sem rede ou com o buscador pedindo verificação, o erro é claro.

## [1.4.0-pink.11] - 2026-11-17

- Notificação do sistema quando o Pink termina e a janela está sem foco, como o Claude Code e o Codex: toast no Windows,
  aviso no macOS e no Linux (notify-send ou OSC 777). O foco vem do próprio terminal (Windows Terminal, iTerm2, kitty,
  WezTerm, Ghostty); terminal que não informa foco só avisa pedido de 20 s ou mais. `/notificacoes` liga e desliga
  (fica salvo) e `PINK_NOTIFY=0` desliga.
- `/undo` volta os arquivos também depois de reabrir a sessão: o ponto de restauração de cada mensagem fica salvo na
  sessão (o índice, o stash e os commits do projeto continuam intocados). Só vale no mesmo repositório da pasta atual.
- Hooks: a saída do `SessionStart` agora entra no prompt de sistema da sessão (antes ia como mensagem solta depois do
  pedido, e o modelo podia ignorar).

## [1.4.0-pink.10] - 2026-11-17

- Pergunta com opções nativa (como AskUserQuestion, request_user_input e question): a ferramenta `questionnaire` vem
  ligada, com uma ou várias perguntas, opções numeradas e "Escrever outra resposta", tela em português. Sem tela (`-p`,
  json) devolve erro na hora, não trava. É o exemplo `examples/extensions/questionnaire.ts` do Pi, carregado por padrão.
- Permissões nativas: antes de comando destrutivo (rm -r, Remove-Item -Recurse, rd /s, push forçado, reset --hard,
  sudo, baixar e executar script…) o Pink pergunta "Permitir uma vez / nesta sessão / Negar"; sem tela, recusa e diz o
  motivo ao modelo. Não edita `.env`, `.git`, chaves nem as próprias regras e hooks. Regras próprias `allow`/`ask`/`deny`
  em `~/.pink/agent/permissions.json` e, em pasta confiável, `.pink/permissions.json` (ex.: `"deny": ["bash(curl*)"]`);
  `/permissoes` mostra o que vale. É uma rede de segurança, não um sandbox: gravar pelo bash e comando ofuscado escapam.
- Hooks configuráveis no formato do Claude Code: `~/.pink/agent/hooks.json` e, em pasta confiável, `.pink/hooks.json`,
  com `PreToolUse` (saída 2 ou `{"decision":"block"}` bloqueia), `PostToolUse` (saída 2 manda o stderr ao modelo),
  `SessionStart` (stdout vira contexto) e `Stop`. Timeout por hook; `/hooks` lista o que está ligado.

## [1.4.0-pink.9] - 2026-11-16

- Subagentes nativos, como no Claude Code, no OpenCode e no Codex: a ferramenta `subagent` vem ligada. Cada subagente
  roda num processo `pink` à parte, com contexto próprio e as ferramentas dele (inclusive MCP), sozinho, em paralelo
  (até 8, 4 de cada vez) ou em cadeia (`{previous}` passa a saída adiante). O agente `general` (modelo e ferramentas da
  sessão) existe sempre; outros agentes ficam em `~/.pink/agent/agents/*.md` (`name`, `description`, `tools`, `model`)
  e, em pasta confiável, em `.pink/agents/`. Fora de pasta confiável os do projeto só rodam com confirmação na tela.
  Subagente não abre outro subagente. É o exemplo `examples/extensions/subagent` do Pi, carregado por padrão.

## [1.4.0-pink.8] - 2026-11-15

- O Google Antigravity (1.4.0-pink.7) saiu do Pink: o Google desativou o serviço na conta de teste por violação dos Termos (HTTP 403 TOS_VIOLATION). O provedor `google` volta a ser o embutido (chave do AI Studio).

## [1.4.0-pink.6] - 2026-11-15

- Ferramentas opcionais pelo `/ferramentas`, todas desligadas por padrão: Ponytail (vem junto), RTK, Headroom e
  graphify (usados só se estiverem instalados na máquina).
- Skills só das pastas do Pink: `~/.agents/skills` e `.agents/skills`, que são de outros agentes, ficam de fora.
- Tempo e tokens de cada pedido no rodapé da resposta (`6m 44s · ↓ 6.4k tokens`).
- Comandos `/` descritos em português; saiu o `/changelog`.
- Sem Radius e sem `/bug`; nome Pink em tudo que a pessoa e o modelo veem.
- Subcomandos pelo lançador, retomar sessão de qualquer pasta, cota do Claude e do Codex, lista de MCPs recolhível
  e temas extras.
- Lateral esquerda com várias sessões ao mesmo tempo; nova sessão escolhe a pasta.

## [1.4.0-pink.3] - 2026-10-29

- Layout em três colunas adaptativo, barra rosa, sessões com horário, apagar sessão, blocos compactos e rodapé por
  resposta.
- Lateral do Thoth.

## [1.4.0-pink.1] - 2026-10-13

- Primeira versão do Pink: nome, tema rosa, lateral no estilo do OpenCode, pensamento recolhível, logo e resumo da
  sessão ao sair.
