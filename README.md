# OpenSkill: shop contracts for personal agents

**A local shop doesn't need an AI agent. It needs a contract.** A shop publishes a small contract; a personal agent running in the visitor's browser finds it, checks it, and buys through typed calls instead of scraping web pages, asking the human before anything that spends money or shares personal data.

> Status: [online as a demo](https://openskill-agent-199289338663.asia-south1.run.app) since 2026-12-20, with two agents (`shopping_agent`, and `price_finder`, which compares but can't order) and three demo shops. Nothing is paid or delivered. The shops also publish the open standard files Poppy and OpenAPI, so other assistants can read them. A connector lets a buyer's own assistant shop here, with approval on our page. A bigger shop, Harbour Fruits, also publishes an optional adviser agent. [A page](https://openskill-agent-199289338663.asia-south1.run.app/make.html) makes a shop's contract from a form, and lets you try to break it. Entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). See [PLAN.md](PLAN.md).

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
| `shops/` | Demo shops: `fresh-fruits`, `harbour-fruits` and `nila-fruits` (good), `shady-fruit` (bad, never online) |
| `site/buy.html` | Shopping without AI or a key: pick fruit, compare the shops, approve ([details](docs/buy-page.md), [try it](https://openskill-agent-199289338663.asia-south1.run.app/buy.html)) |
| `connector/` | Lets a buyer's own assistant use the shops, with approval on our page ([details](docs/connector.md)). Online at `https://openskill-connector-199289338663.asia-south1.run.app/mcp` |
| `site/make.html` | The contract maker: fill in a form, get a shop's files, and try to break them ([details](docs/contract-maker.md), [try it](https://openskill-agent-199289338663.asia-south1.run.app/make.html)) |
| `tests/` | Unit tests (`node --test`) |
| `docs/` | Notes, contract spec, architecture, security |

## Requirements

- Node.js 22 or newer
- For a real AI model: a key entered in the site's **⚙ AI model settings** (Groq for development). Keys stay in the browser and are never committed.

## Built on

The browser runtime from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), copied at a pinned commit.

## Licence

[Apache-2.0](LICENSE)
