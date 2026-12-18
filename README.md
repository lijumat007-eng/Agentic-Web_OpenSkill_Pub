# OpenSkill Web

**A shop shouldn't need an AI agent to be agent-ready.** A shop publishes a small contract; a personal agent running in the visitor's browser finds it, checks it, and buys through typed calls instead of scraping web pages, asking the human before anything that spends money or shares personal data.

> Status: Phase 2, running on this computer; not online yet. Entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). See [PLAN.md](PLAN.md).

## Run it on your computer

No key and no internet needed: a scripted stand-in plays the AI model.

```powershell
node scripts/dev.mjs
```

Open http://dev.localhost:8080. The end-to-end checks run from the browser console: `(await import("/__dev/e2e.js")).runAll()`. Offline tests:

```powershell
node --test tests/
```

## Structure

| Folder | What goes there |
|---|---|
| `site/` | The public personal-agent website (manifest, network, pinned runtime, UI, lifecycle modules) |
| `shops/` | Demo shops: `fresh-fruits` (good), `shady-fruit` (bad) |
| `kit/` | Seller kit: product sheet → contract files, endpoint template, checker page |
| `bench/` | Benchmark: contract tools vs UI automation |
| `tests/` | Unit tests (`node --test`) |
| `docs/` | Notes, contract spec, architecture, security |

## Requirements

- Node.js 22 or newer
- For a real AI model: a key entered in the site's **⚙ AI model settings** (Groq for development). Keys stay in the browser and are never committed.

## Built on

The browser runtime from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), copied at a pinned commit.

## Licence

[Apache-2.0](LICENSE)
