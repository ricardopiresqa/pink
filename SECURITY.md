# Security policy

## Supported versions

Only the latest version published on npm (`@thothdev/pink`) receives fixes.

## Reporting a vulnerability

Please do not open a public issue. Use **Report a vulnerability** on the [Security tab](https://github.com/ricardopiresqa/pink/security) of this repository, with the version, the steps to reproduce and the impact. Remove any key, token or private data from what you send.

## What to keep in mind

Pink is a coding agent: it reads files and runs commands on your computer with your user's permissions.

- Destructive commands ask for confirmation, and edits to `.env`, key files and `.git` are blocked by default. These are guard rails, not a security boundary.
- `/sandbox` (Windows) limits where agent commands can write. It is off by default.
- External agents (`/agente`), MCP servers, hooks, skills and project rules run or instruct code: only use the ones you trust, and only trust folders you know.
