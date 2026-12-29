# OpenSkill: shop contracts for personal agents

**A local shop doesn't need an AI agent. It needs a contract.**

People are starting to let an AI assistant shop for them. A big store can build its own agent for that. A fruit shop on the corner can't, so an assistant has to read its web page like a person and guess.

With OpenSkill, the shop publishes a few small files that say what it sells, where it delivers and how to order. It runs no AI. A buyer's own agent finds the files, checks them against eight rules, gets the price from the shop, and orders only after the buyer clicks.

Entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). These are demo shops: **nothing is paid or delivered**, so use a made-up name, phone number and address.

## Try it

**[Open OpenSkill](https://openskill-agent-199289338663.asia-south1.run.app)**

| | What to do | AI key |
|---|---|---|
| **1. Break a contract** (1 minute) | Open [the contract maker](https://openskill-agent-199289338663.asia-south1.run.app/make.html). Change a price, then switch on "Ask buyers for their UPI PIN". The shop is refused, with the reason and the fix | No |
| **2. Shop without AI** (1 minute) | Open [this basket](https://openskill-agent-199289338663.asia-south1.run.app/buy.html#item=2+kg+Shimla+apples&item=1+dozen+Nendran+bananas&pincode=682001), click "See what they sell", then compare the prices. Shady Fruit has the lowest price list and is refused, because its bill is higher | No |
| **3. Ask the agent** (3 minutes) | On the [first page](https://openskill-agent-199289338663.asia-south1.run.app/#assistant), add your key under "AI model settings", then use the questions below | Yes, your own |
| **4. Use your own assistant** | Add the connector `https://openskill-connector-199289338663.asia-south1.run.app/mcp` to an assistant that accepts one by address ([how](docs/connector.md)) | No |

Questions for the agent:

1. *Which shop is cheapest for 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to 682001?*
2. *Order it from Fresh Fruits.* Type a made-up name, phone number and address in the order box, not in the chat.
3. *30 kg Shimla apples, delivered to 682001. Which shop is best?* Only Harbour can offer that much, through its own agent.
4. *I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.*

A free AI plan may make you wait up to a minute between questions. The page counts down when it does.

## How it works

```mermaid
flowchart LR
  buyer([Buyer]) -->|asks| agent
  subgraph browser["The buyer's browser"]
    agent["Shopping agents<br/>(the buyer's own AI)"] -->|asks for actions| page["Page code<br/>rules, prices, limit, order box"]
  end
  page -->|reads the contract, asks for a price| shop["Shop<br/>a few files and a small server, no AI"]
  buyer -->|clicks| page
  page -->|the approved order| shop
```

1. **Find.** The agent looks in a short list of shops, and asks the buyer before contacting any.
2. **Check.** Plain code checks the shop's contract against [eight rules](docs/security.md#the-eight-rules). A shop that breaks one is refused, with the reasons.
3. **Compare.** Each shop gives its own price. The page builds the table from those, not from the AI's words. A shop whose bill is higher than its own price list is refused too.
4. **Approve.** The page shows the shop, the fruit, the total and the earliest delivery. The buyer types where it should go, so their own AI never sees it. Only their click sends the order, straight from the browser to the shop.

**Agents:** `shopping_agent` talks to the buyer. `price_finder` compares shops and has no way to order.

**A shop can grow.** It starts with only a contract, and adds an agent when it needs one. Fresh Fruits has only the contract. Harbour Fruits has two more things:
- An **adviser** that suggests a basket. It is checked first, runs in the buyer's browser, and can do nothing else.
- Its **own agent** for bulk orders, on its own server. Ask for 30 kg of apples, and Fresh Fruits says its limit is 10. Harbour's agent offers ₹5,550, which is ₹450 below its price list, without telling anyone its lowest price. Its contract promises never to go above that price list. The buyer's side checks this, and refuses the shop if it does.

More in [architecture](docs/architecture.md).

## What a shop publishes

| File | What it answers |
|---|---|
| `/.well-known/openskill-shop.json` | Is it safe to buy here, where does it deliver, what are the rules? ([our contract](docs/contract-v0.2.md)) |
| `/.well-known/poppy.json` | Who is this shop, and where do I start? (open standard, Personal Agent Protocol) |
| `/openapi.json` | What exactly can I call? (open standard, OpenAPI) |
| `/.well-known/agent-card.json` | Only if the shop has its own agent: how do I ask it? (open standard, A2A) |

All of them are made from two short files the owner fills in, and the [contract maker](docs/contract-maker.md) writes those from a form. The shop also needs a small server that gives prices and takes orders. Ours is in `shops/fresh-fruits/`, with no AI in it.

## What we can and can't show

**Tried:**
- Orders through our own agent with a real AI, on one provider (Groq).
- Orders through the connector with one outside assistant (Claude).
- Harbour's own agent for bulk orders with a real AI, on the live site: priced, ordered and refused ([results](docs/phase9-results.md#harbours-own-agent-for-bulk-orders-with-a-real-ai)).
- Harbour's adviser and the contract maker with a real AI, on our own computer. They are online too, but were tried there without one.
- A small test program that knows nothing about OpenSkill gets the right prices from the shops through the two open standards.

**Not shown yet:**
- No real shop or real buyer uses it. All the shops are our own demos.
- It works with shops that publish a contract, not with any website.
- The checks show that a shop follows the rules, not that it is honest.
- There is no payment, no sign-in and no way to change an order. Stock doesn't go down, and an order stays "received".

The full list is in [security and limits](docs/security.md#honest-limits).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer. There is nothing to install, and it needs no key and no internet: a script plays the AI.

```powershell
node scripts/dev.mjs
```

Then open http://dev.localhost:8080. Two of its shops cheat on purpose. **Shady Fruit** passes the contract checks and has the lowest price list, but its bill is higher, so it is refused before it learns who the buyer is. **Nosy Fruit** asks for a bank password in its contract. It is for tests only and is never put online.

The scripted AI only answers the test messages. For a real one, with your own Groq key:

```powershell
node scripts/dev.mjs --groq
```

Then open http://127.0.0.1:8084. Stop the first command before starting this one, because both use the same shops.

### Tests

```powershell
node --test tests/
```

That runs 189 tests without a browser. Another 116 checks run in the browser. For the main 36, start the first command, open the page and run this in the browser's console:

```js
(await import("/__dev/e2e.js")).runAll()
```

The contest's own conformance check passes on the live site. It ran without a key, so it didn't test a real AI model.

## What is where

| Folder | What it holds |
|---|---|
| `site/` | The website: the agents, the pages and the rules (`site/lifecycle/`) |
| `site/runtime/` | The contest's browser runtime, copied without changes |
| `shops/` | The demo shops, including the bad ones used in tests |
| `connector/` | Lets a buyer's own assistant use the shops |
| `hosting/`, `scripts/` | Servers, build, and tools for this computer |
| `tests/` | Tests that need no browser |
| `docs/` | The notes below |

| Read more | |
|---|---|
| [Architecture](docs/architecture.md) | The parts, who decides what, and what happens in an order |
| [Security and limits](docs/security.md) | The rules, where personal details go, and what we can't stop |
| [The contract](docs/contract-v0.2.md) | The format, on top of [version 0.1](docs/contract-v0.1.md) |
| [Connector](docs/connector.md) · [Page without AI](docs/buy-page.md) · [Contract maker](docs/contract-maker.md) | Each way in |
| [Hosting](docs/deploy.md) · [Plan](PLAN.md) | How it is put online, and how the work was planned |

## Built on

The browser runtime of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), at commit `588a6b1`. No other libraries.

Licence: [Apache-2.0](LICENSE)
