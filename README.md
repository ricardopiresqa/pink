<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-logo.png" alt="PINK logo" width="360">
</p>

<h3 align="center">Your agents. Your workflow. One terminal.</h3>

<p align="center">
  Pink is an open-source AI coding agent for your terminal that also drives the agents you already have<br>
  (Claude Code, Codex, OpenCode and more) with their own login, while plan, context and changed files stay on screen.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@thothdev/pink"><img src="https://img.shields.io/npm/v/@thothdev/pink?color=ff6eb4&label=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@thothdev/pink"><img src="https://img.shields.io/npm/dm/@thothdev/pink?color=ff6eb4&label=downloads" alt="npm monthly downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-ff6eb4" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.19-ff6eb4" alt="Node.js 22.19 or newer">
</p>

<p align="center">
  <b>English</b> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="https://pink.thothdev.ia.br">Website</a>
</p>

```bash
npm install -g @thothdev/pink
```

<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-demo.gif" alt="Pink working on a task: plan, file edits with diffs, a test run and the changed files in the side column" width="900">
</p>

<p align="center"><sub>Real Pink screen, recorded on a demo project with a scripted model.</sub></p>

## Why Pink

Coding agents in a terminal tend to leave you guessing: what is it doing, what did it change, how full is the context, and which window had the other task. And if you pay for more than one agent, each lives in its own tool. Pink puts that in one screen.

- **Use the agents you already have.** Pink detects the coding agents installed on your machine, with nothing to configure. `/agente claude`, `/agente codex`, `/agente opencode`... hands the conversation to one of them, with its own login and plan.
- **See the work as it happens.** Reasoning, commands and text appear while they run; plan, changed files, context and quota stay on the side.
- **Run sessions side by side.** Each session is its own process. If one hangs or crashes, the others keep going, and a mark shows which one is waiting for you.
- **Undo for real.** `/undo` rolls back the last message, the replies and the file changes, without touching your git index, stash or commits.
- **Stay in control.** Destructive commands ask first; `.env`, keys and `.git` are protected.

## Quick start

Needs Node.js 22.19 or newer.

```bash
npm install -g @thothdev/pink
cd your-project
pink
```

On the first run, use `/login` or set an API key such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. If you only want to drive an agent you already use, type `/agente` and pick it.

```bash
pink                                # interactive session
pink -p "explain this repository"   # one-shot answer
pink -c                             # continue the last session
pink --help
```

## Supported agents

Pink looks for these on your `PATH`; `/agente` lists only the ones it finds.

| Agent | Command Pink looks for | Uses |
|---|---|---|
| Claude Code | `claude` | your Claude login and quota |
| Codex CLI | `codex` | your ChatGPT login and quota |
| OpenCode | `opencode` | its own models and login |
| Gemini CLI | `gemini` | your Google login |
| GitHub Copilot CLI | `copilot` | your Copilot plan |
| Qwen Code | `qwen` | its own setup |
| Cline | `cline` | its own setup |
| Goose | `goose` | its own setup |

The chosen agent also receives Pink's MCP servers, `AGENTS.md` and skills, and can call Pink back as an MCP tool (`pink_tarefa`). `/esforco` changes the reasoning level when the agent reports levels, and `/agente off` returns to Pink.

<p align="center">
  <img src="https://raw.githubusercontent.com/ricardopiresqa/pink/main/docs/images/pink-agents.png" alt="The /agente menu listing the agents Pink detected on the machine" width="900">
</p>

## Model providers

Pink's own agent works with many providers, including Anthropic, OpenAI, Google Gemini, OpenRouter, DeepSeek, Mistral, Groq, xAI, Amazon Bedrock, Google Vertex AI, Azure OpenAI and GitHub Copilot, plus local or self-hosted OpenAI-compatible servers through `~/.pink/agent/models.json`.

## Features

**Screen**
- Conversation and side panel from 115 columns of width; below that, only the conversation. Without the tab strip, sessions go back to a column on the left from 150.
- Compact transcript: one line per read, edit and command. `ctrl+o` opens the full output and diff, `ctrl+t` opens the reasoning.
- Side column with context usage, plan, changed files, session tokens, subagents and the Claude and Codex quota.

**Work**
- Build and Plan agents (`tab` on an empty box). Plan reads and plans, asks before running a command and never edits files.
- Subagents, alone, in parallel or in a chain, also in the background. Custom agents live in `~/.pink/agent/agents/*.md`.
- Background commands, with watching for a line in the output (`/processos`).
- `/review` runs an independent, read-only review of your diff.
- `/loop` repeats a task on an interval or at the agent's own pace.
- Questions with clickable options, a todo list, and a system notification when an answer finishes in the background.

**Knowledge**
- Per-project memory (`/memoria`), `AGENTS.md`, skills (`/skills`, `/skill-nova`) and rules by file type (`/regras`).
- `/context` shows what is filling the context window.
- Language server errors fed back after edits (TypeScript and Pyright, when installed, in trusted folders).

**Connections**
- `/mcp` connects MCP servers.
- `web_search` and `web_fetch` work without an extra key.
- Open Pink sessions on the same machine can message each other (`/sessoes`).

**Optional, off by default**
- `/microfone`: dictate instead of typing; speech is transcribed on your machine.
- `/tela ligar` (Windows x64): the agent can see your windows and click or type in them. Every click asks for your OK.
- `/sandbox ligar` (Windows): agent commands can only write inside the project folder.

## Keys and commands

Some command names are in Portuguese; the table says what they do.

| Key / command | What it does |
|---|---|
| `ctrl+p` | Command palette |
| `tab` (empty box) | Switch between Build and Plan |
| `f2` / `shift+f2` | Next / previous model |
| `ctrl+t` / `ctrl+o` | Open reasoning / full tool output |
| `ctrl+n` | New session |
| `/agente [name] [model]` | Talk to an installed agent ("agent"); `/agente off` returns |
| `/esforco` | Reasoning effort of the active agent |
| `/undo` / `/redo` | Undo / redo the last message and its file changes |
| `/sessions`, `/themes`, `/mcp` | Switch session, theme, MCP servers |
| `/tela`, `/microfone` | Screen access, dictation |
| `/lateral` | Hide or show the side columns |
| `/sair-do-pink` | Quit Pink: closes all sessions and reopens them next time (`alt+x`) |
| `/sugestao [text]` | Open an idea on GitHub |

## Examples

```text
> add Pix as a payment method and run the tests
> /agente codex            then: review what you just changed
> /agente off
> /review main             independent review of everything since main
> /loop 5m check if the deploy finished
> /undo                    the files go back too
```

## How it compares

Several of these tools are not competitors: Pink can run them for you.

| Tool | License | Relationship with Pink | Runs inside Pink |
|---|---|---|---|
| [Pi](https://github.com/earendil-works/pi) | MIT | Pink is a fork of Pi | no |
| [OpenCode](https://github.com/anomalyco/opencode) | MIT | Alternative, also usable from Pink | `/agente opencode` |
| [Claude Code](https://github.com/anthropics/claude-code) | Proprietary | Complement | `/agente claude` |
| [Codex CLI](https://github.com/openai/codex) | Apache-2.0 | Complement | `/agente codex` |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli) | Apache-2.0 | Complement | `/agente gemini` |
| [Goose](https://github.com/aaif-goose/goose) | Apache-2.0 | Alternative, also usable from Pink | `/agente goose` |
| [Aider](https://github.com/Aider-AI/aider) | Apache-2.0 | Alternative | no |

Pink is for people who want the screen, the parallel sessions and several agents in one place.

## Configuration

- Settings live in `~/.pink/agent/` (or `$PINK_CODING_AGENT_DIR`) and in `.pink/` inside the project.
- `permissions.json` holds `allow` / `ask` / `deny` rules; `hooks.json` uses the Claude Code format.
- The interface follows your system language (English, Português, Español). Force it with `PINK_LANG=en`.
- No session tab bar: `pink --sem-sessoes` or `PINK_NO_MUX=1`.
- Plain look: `PINK_NO_BUILTIN_UI=1 pink --tui-mode regular`.
- Quota: Pink reads the Claude and Codex 5-hour and weekly quota without calling a model; when there is no answer it says "no reading".
- [Thoth](https://thothdev.ia.br) is a separate, optional product for governance and memory. Pink works fully without it.

<details>
<summary><b>Pink colors in Windows Terminal</b></summary>

Pink uses your terminal's background. For the dark `#100d13` of the screenshots, add this scheme to `"schemes"` in Windows Terminal's `settings.json` and pick **Pink** under Profile → Appearance → Color scheme.

```json
{
    "name": "Pink",
    "background": "#100D13",
    "foreground": "#F2EDF4",
    "cursorColor": "#FF6EB4",
    "selectionBackground": "#49243D",
    "black": "#17131B",
    "red": "#E05555",
    "green": "#8DE0B1",
    "yellow": "#F0C487",
    "blue": "#6AA6F8",
    "purple": "#B7A4FF",
    "cyan": "#56C2C9",
    "white": "#D7CEDB",
    "brightBlack": "#6B6170",
    "brightRed": "#FF6E8A",
    "brightGreen": "#A8F0C6",
    "brightYellow": "#FFD9A3",
    "brightBlue": "#8FBCFF",
    "brightPurple": "#FF9BCE",
    "brightCyan": "#7FDDE3",
    "brightWhite": "#F2EDF4"
}
```

</details>

## Troubleshooting

| Symptom | What to do |
|---|---|
| No session tab bar | The optional `node-pty` is missing. Reinstall with `npm install -g --allow-scripts=node-pty @thothdev/pink`. |
| A session closed by itself | Pink reopens it. Details are in `~/.pink/agent/crash.log`; attach the relevant lines to an issue, after removing anything private. |
| `/agente` lists nothing | The agent's command is not on `PATH`. Run it once in the same terminal to confirm. |
| Wrong interface language | Set `PINK_LANG=en`, `pt` or `es`. |

## Security and privacy

Pink sends no install telemetry. It does ask the npm registry whether a newer version exists (`PINK_SKIP_VERSION_CHECK=1` turns that off) and reads your Claude and Codex quota from those providers. Beyond that, what leaves your machine is what you send to your model provider and to the tools you use, such as external agents, MCP servers and web search.

An agent runs commands on your computer: review what it asks to do. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Documentation

[What is specific to Pink](docs/PINK.md) (in Portuguese) · [Changelog](CHANGELOG.md) (in Portuguese) · [What this fork of Pi changes](NOTICE.md) (in Portuguese). The full manual ships with the package, in its `docs/` folder.

## Contributing

Bug reports go to [issues](https://github.com/ricardopiresqa/pink/issues) and ideas to [Discussions](https://github.com/ricardopiresqa/pink/discussions/categories/ideas). To build and test, see [CONTRIBUTING.md](CONTRIBUTING.md). Pink is a reproducible patch (`rebrand.json`) over a pinned upstream package:

```bash
python -X utf8 build_pink.py --out out   # builds out/thothdev-pink-<version>.tgz
npm install -g out/thothdev-pink-<version>.tgz
```

## Credits and license

Pink is a fork of [Pi](https://github.com/earendil-works/pi) (MIT, copyright (c) 2025 Mario Zechner): the agent loop, providers, terminal UI, sessions and compaction come from it, with Pink's own interface, theme and extensions on top. License: MIT ([LICENSE](LICENSE)); the upstream license is in [LICENSE-PI.txt](LICENSE-PI.txt), and [NOTICE.md](NOTICE.md) lists what changed.

---

<p align="center">
  <code>npm install -g @thothdev/pink</code><br><br>
  If Pink helps you, <a href="https://github.com/ricardopiresqa/pink">star the repository</a>, watch the releases, or <a href="https://ko-fi.com/thothdev">support it on Ko-fi</a>.
</p>
