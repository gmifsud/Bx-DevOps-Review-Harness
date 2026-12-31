# Bx

A desktop app for working with Azure DevOps, meant to replace its website for daily work. AI reviews run on a model you choose.

**Today** Bx can read the active pull requests of a project and send one to a model for review. Known limit: edited files are shown as deletions, so don't rely on reviews yet. Voting, applying fixes and merging are turned off.

## Start

Needs Node.js 22.12 or later.

```sh
npm ci
npm start
```

Settings opens on first start. You need:

- your organisation address, such as `https://dev.azure.com/your-organisation`
- a personal access token for that organisation, with read access to Code and to Project and Team
- a key for Anthropic, Google AI or OpenRouter, or the address of an OpenAI-compatible server such as Ollama or LM Studio

Tokens and keys are encrypted by the operating system and stay in the app's main process. Bx does not read `.env` files.

## Develop

| Command | What it does |
|---|---|
| `npm run dev` | Opens Bx with live reload |
| `npm test` | Runs the tests |
| `npm run lint` | Checks types and style |
| `npm run build` | Builds into `dist` |

`src/core` holds the rules and has no knowledge of Azure DevOps, AI providers or the screen. `src/shell` holds the adapters, settings and screen. `main.ts` connects them.
