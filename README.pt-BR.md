<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-logo.png" alt="Logo do PINK" width="360">
</p>

<h3 align="center">Seus agentes. Seu fluxo. Um terminal.</h3>

<p align="center">
  O Pink é um agente de código open source para o terminal que também comanda os agentes que você já tem<br>
  (Claude Code, Codex, OpenCode e outros), com o login deles, enquanto o plano, o contexto e os arquivos alterados ficam na tela.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@thothdev/pink"><img src="https://img.shields.io/npm/v/@thothdev/pink?color=ff6eb4&label=npm" alt="versão no npm"></a>
  <a href="https://www.npmjs.com/package/@thothdev/pink"><img src="https://img.shields.io/npm/dm/@thothdev/pink?color=ff6eb4&label=downloads" alt="downloads por mês no npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-ff6eb4" alt="licença MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.19-ff6eb4" alt="Node.js 22.19 ou mais novo">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Português (Brasil)</b> · <a href="https://pink.thothdev.ia.br">Site</a>
</p>

```bash
npm install -g @thothdev/pink
```

<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-demo.gif" alt="O Pink fazendo uma tarefa: plano, edições com diff, um teste rodando e os arquivos alterados na coluna lateral" width="900">
</p>

<p align="center"><sub>Tela real do Pink (interface em inglês), gravada num projeto de demonstração com um modelo roteirizado.</sub></p>

## Por que o Pink

Agente de código no terminal costuma deixar você no escuro: o que ele está fazendo, o que alterou, quanto sobra de contexto e em que janela ficou a outra tarefa. E quem paga mais de um agente usa uma ferramenta para cada. O Pink junta isso numa tela.

- **Use os agentes que você já tem.** O Pink reconhece sozinho os agentes de código instalados no seu computador, sem configurar nada. `/agente claude`, `/agente codex`, `/agente opencode`... passa a conversa para um deles, com o login e o plano dele.
- **Veja o trabalho acontecendo.** Raciocínio, comandos e texto aparecem enquanto rodam; plano, arquivos alterados, contexto e cota ficam ao lado.
- **Sessões lado a lado.** Cada sessão é um processo. Se uma travar ou cair, as outras seguem, e uma marca mostra qual está esperando você.
- **Desfazer de verdade.** `/undo` volta a última mensagem, as respostas e as mudanças nos arquivos, sem mexer no índice, no stash ou nos commits do git.
- **Controle na sua mão.** Comando destrutivo pede confirmação; `.env`, chaves e `.git` são protegidos.

## Começo rápido

Precisa do Node.js 22.19 ou mais novo.

```bash
npm install -g @thothdev/pink
cd seu-projeto
pink
```

Na primeira vez, use `/login` ou defina uma chave como `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY`. Se quiser só comandar um agente que você já usa, digite `/agente` e escolha.

```bash
pink                                  # sessão interativa
pink -p "explique este repositório"   # resposta única
pink -c                               # continua a última sessão
pink --help
```

## Agentes suportados

O Pink procura estes comandos no `PATH`; o `/agente` lista só os que ele encontra.

| Agente | Comando procurado | Usa |
|---|---|---|
| Claude Code | `claude` | seu login e cota do Claude |
| Codex CLI | `codex` | seu login e cota do ChatGPT |
| OpenCode | `opencode` | os modelos e o login dele |
| Gemini CLI | `gemini` | seu login do Google |
| GitHub Copilot CLI | `copilot` | seu plano do Copilot |
| Qwen Code | `qwen` | a configuração dele |
| Cline | `cline` | a configuração dele |
| Goose | `goose` | a configuração dele |

O agente escolhido também recebe os servidores MCP, o `AGENTS.md` e as skills do Pink, e pode chamar o Pink de volta como ferramenta MCP (`pink_tarefa`). `/esforco` troca o nível de raciocínio quando o agente informa os níveis, e `/agente off` volta ao Pink.

<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-agents.png" alt="O menu /agente com os agentes que o Pink encontrou no computador" width="900">
</p>

## Provedores de modelo

O agente do próprio Pink usa os provedores herdados do Pi, entre eles Anthropic, OpenAI, Google Gemini, OpenRouter, DeepSeek, Mistral, Groq, xAI, Amazon Bedrock, Google Vertex AI, Azure OpenAI e GitHub Copilot, além de servidores locais ou próprios compatíveis com OpenAI, em `~/.pink/agent/models.json`.

## Funcionalidades

**Tela**
- Conversa e painel lateral a partir de 115 colunas de largura; abaixo disso, só a conversa. Sem a faixa de abas, as sessões voltam a uma coluna à esquerda a partir de 150.
- Conversa compacta: uma linha por leitura, edição e comando. `ctrl+o` abre a saída completa e o diff, `ctrl+t` abre o raciocínio.
- Coluna lateral com uso do contexto, plano, arquivos alterados, tokens da sessão, subagentes e a cota do Claude e do Codex.

**Trabalho**
- Agentes Build e Plano (`tab` com a caixa vazia). O Plano lê e planeja, pede confirmação para rodar comando e nunca edita.
- Subagentes, sozinhos, em paralelo ou em cadeia, também em segundo plano. Agentes próprios em `~/.pink/agent/agents/*.md`.
- Comandos em segundo plano, com aviso quando uma linha aparece na saída (`/processos`).
- `/review` faz uma revisão independente, só de leitura, do seu diff.
- `/loop` repete uma tarefa num intervalo ou no ritmo do agente.
- Perguntas com opções clicáveis, lista de tarefas e notificação do sistema quando a resposta termina em segundo plano.

**Conhecimento**
- Memória por projeto (`/memoria`), `AGENTS.md`, skills (`/skills`, `/skill-nova`) e regras por tipo de arquivo (`/regras`).
- `/context` mostra o que está ocupando o contexto.
- Erros do servidor de linguagem voltam depois das edições (TypeScript e Pyright, se instalados, em pasta confiável).

**Conexões**
- `/mcp` conecta servidores MCP.
- `web_search` e `web_fetch` funcionam sem chave extra.
- Sessões do Pink abertas na mesma máquina conversam entre si (`/sessoes`).

**Opcionais, desligados por padrão**
- `/microfone`: ditar em vez de digitar; a fala é transcrita no seu computador.
- `/tela ligar` (Windows x64): o agente vê as janelas e clica ou digita nelas. Todo clique pede o seu ok.
- `/sandbox ligar` (Windows): os comandos do agente só gravam dentro da pasta do projeto.

## Teclas e comandos

| Tecla / comando | O que faz |
|---|---|
| `ctrl+p` | Paleta de comandos |
| `tab` (caixa vazia) | Troca entre Build e Plano |
| `f2` / `shift+f2` | Próximo / anterior modelo |
| `ctrl+t` / `ctrl+o` | Abre o raciocínio / a saída completa |
| `ctrl+n` | Nova sessão |
| `/agente [nome] [modelo]` | Fala com um agente instalado; `/agente off` volta |
| `/esforco` | Esforço de raciocínio do agente ligado |
| `/undo` / `/redo` | Desfaz / refaz a última mensagem e os arquivos |
| `/sessions`, `/themes`, `/mcp` | Troca de sessão, tema, servidores MCP |
| `/tela`, `/microfone` | Acesso à tela, ditado |
| `/lateral` | Esconde ou mostra as colunas |
| `/sair-do-pink` | Sai do Pink: fecha todas as sessões e reabre na próxima vez (`alt+x`) |
| `/sugestao [texto]` | Abre uma ideia no GitHub |

## Exemplos

```text
> adicione Pix como forma de pagamento e rode os testes
> /agente codex            depois: revise o que você acabou de mudar
> /agente off
> /review main             revisão independente de tudo desde a main
> /loop 5m confira se o deploy terminou
> /undo                    os arquivos voltam junto
```

## Comparativo

Várias destas ferramentas não são concorrentes: o Pink roda elas para você.

| Ferramenta | Licença | Relação com o Pink | Roda dentro do Pink |
|---|---|---|---|
| [Pi](https://github.com/earendil-works/pi) | MIT | Base de onde o Pink saiu | não |
| [OpenCode](https://github.com/anomalyco/opencode) | MIT | Alternativa, também usável pelo Pink | `/agente opencode` |
| [Claude Code](https://github.com/anthropics/claude-code) | Proprietária | Complemento | `/agente claude` |
| [Codex CLI](https://github.com/openai/codex) | Apache-2.0 | Complemento | `/agente codex` |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli) | Apache-2.0 | Complemento | `/agente gemini` |
| [Goose](https://github.com/aaif-goose/goose) | Apache-2.0 | Alternativa, também usável pelo Pink | `/agente goose` |
| [Aider](https://github.com/Aider-AI/aider) | Apache-2.0 | Alternativa | não |

Se você quer um núcleo mínimo e extensível, use o próprio Pi. O Pink é para quem quer a tela, as sessões em paralelo e vários agentes no mesmo lugar.

## Configuração

- As configurações ficam em `~/.pink/agent/` (ou `$PINK_CODING_AGENT_DIR`) e em `.pink/` dentro do projeto.
- `permissions.json` guarda regras `allow` / `ask` / `deny`; `hooks.json` usa o formato do Claude Code.
- A interface segue o idioma do sistema (português, inglês, espanhol). Para forçar: `PINK_LANG=pt`.
- Sem a faixa de abas de sessões: `pink --sem-sessoes` ou `PINK_NO_MUX=1`.
- Visual simples: `PINK_NO_BUILTIN_UI=1 pink --tui-mode regular`.
- Cota: o Pink lê a cota de 5 horas e semanal do Claude e do Codex sem chamar modelo; sem resposta, mostra "sem leitura".
- O [Thoth](https://thothdev.ia.br) é um produto separado e opcional, de governança e memória. O Pink funciona por completo sem ele.

O esquema de cores para o Windows Terminal está no [README em inglês](README.md#configuration).

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Sem a faixa de abas de sessões | Falta o `node-pty`, que é opcional. Reinstale com `npm install -g --allow-scripts=node-pty @thothdev/pink`. |
| Uma sessão fechou sozinha | O Pink reabre. Os detalhes ficam em `~/.pink/agent/crash.log`; anexe as linhas num issue, depois de tirar o que for pessoal. |
| `/agente` não lista nada | O comando do agente não está no `PATH`. Rode-o uma vez no mesmo terminal para conferir. |
| Idioma errado na tela | Defina `PINK_LANG=pt`, `en` ou `es`. |

## Segurança e privacidade

O Pink não envia telemetria de instalação. Ele pergunta ao registro do npm se há versão nova (`PINK_SKIP_VERSION_CHECK=1` desliga) e lê a sua cota do Claude e do Codex nesses provedores. Fora isso, sai da sua máquina o que você envia ao provedor do modelo e às ferramentas que usa, como agentes externos, servidores MCP e busca na web.

Um agente roda comandos no seu computador: confira o que ele pede para fazer. Para relatar uma vulnerabilidade, veja [SECURITY.md](SECURITY.md).

## Documentação

[O que é próprio do Pink](docs/PINK.md) · [Mudanças por versão](CHANGELOG.md) · [O que mudou em relação ao Pi](NOTICE.md). O manual completo vem no pacote, na pasta `docs/`.

## Como contribuir

Bugs em [issues](https://github.com/ricardopiresqa/pink/issues) e ideias em [Discussions](https://github.com/ricardopiresqa/pink/discussions/categories/ideas). Para compilar e testar, veja [CONTRIBUTING.md](CONTRIBUTING.md). O Pink é um patch reproduzível (`rebrand.json`) sobre um pacote original fixado:

```bash
python -X utf8 build_pink.py --out out   # gera out/thothdev-pink-<versão>.tgz
npm install -g out/thothdev-pink-<versão>.tgz
```

## Créditos e licença

O Pink é um fork do [Pi](https://github.com/earendil-works/pi) (MIT, copyright (c) 2025 Mario Zechner): o loop do agente, os provedores, a interface de terminal, as sessões e a compactação vêm dele, com a interface, o tema e as extensões do Pink por cima. Licença MIT ([LICENSE](LICENSE)); a licença do projeto original está em [LICENSE-PI.txt](LICENSE-PI.txt), e o [NOTICE.md](NOTICE.md) lista o que mudou.

---

<p align="center">
  <code>npm install -g @thothdev/pink</code><br><br>
  Se o Pink ajudar, <a href="https://github.com/ricardopiresqa/pink">dê uma estrela</a>, acompanhe os lançamentos ou <a href="https://ko-fi.com/thothdev">apoie no Ko-fi</a>.
</p>
