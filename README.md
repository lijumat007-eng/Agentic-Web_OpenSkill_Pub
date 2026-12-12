# OpenSkill Web

**A shop shouldn't need an AI agent to be agent-ready.** A shop publishes a small contract; a personal agent running in the visitor's browser finds it, checks it, and buys through typed calls instead of scraping web pages, asking the human before anything that spends money or shares personal data.

> Status: early setup (Phase 0). Entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). See [PLAN.md](PLAN.md).

## Planned structure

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
- An LLM key, entered in the site's **⚙ AI model settings** (Google AI Studio / Gemini by default for development). Keys stay in the browser and are never committed.

## Built on

The browser runtime from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), copied at a pinned commit.

## Licence

[Apache-2.0](LICENSE)
