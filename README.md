# OpenSkill: shop contracts for personal agents

**A local shop doesn't need an AI agent. It needs a contract.**

**[Open the live demo](https://openskill-agent-199289338663.asia-south1.run.app)** · entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)

On this page: [What it is](#what-openskill-is) · [The ideas](#the-ideas-we-put-forward) · [Who benefits](#who-benefits) · [The example](#the-example-a-buyer-a-few-fruit-shops-and-a-personal-agent) · [Its features](#what-the-example-can-do) · [Honest limits](#what-we-can-and-cant-show) · [Run it](#run-it-on-your-computer)

## What OpenSkill is

People are starting to let a personal agent, an AI that works for them, do their shopping. A big store can build an agent of its own to deal with it. A small shop can't, so a personal agent has to read its web page like a person, and guess.

With OpenSkill, the shop publishes a **contract**: a few small files that say what it sells, where it delivers, how to order, and what it wants to know about the buyer. A personal agent finds the contract, checks it, gets a price from the shop, and orders only after the buyer clicks. **The shop runs no AI.**

### How it fits the agentic web

In the open agentic web, people choose their own agent, and it can work with websites that somebody else built. The contest's [specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) describes how one website with agents connects to another website with agents. Acting on another website, such as ordering there, it leaves open as an extension.

**OpenSkill works on that gap: how can a shop take part when it has no agent at all?**

| In the agentic web | In OpenSkill |
|---|---|
| Agents are described in open files, not hidden in code | Our two agents are [one JSON file](https://openskill-agent-199289338663.asia-south1.run.app/personal_shopper.network.json) that anyone can read |
| Agents run in the visitor's browser | The contest's own runtime runs them there. Our server only hands out files |
| The visitor chooses the AI, and the website doesn't pay for it | The buyer brings their own key. Neither the shop nor our site pays for AI |
| The visitor decides which websites are contacted | The page asks before it contacts a shop |
| A business can be found by any agent | A shop's files have fixed public addresses, and three of the four follow open standards |
| One website can use another one's agents | A shop can publish an adviser, which runs in the buyer's browser |
| Tools connect in open ways | A connector (MCP) lets an assistant the buyer already has use the same shops |

### What a shop publishes

| File | What it answers |
|---|---|
| `/.well-known/openskill-shop.json` | Is it safe to buy here, where does it deliver, what are the rules? ([our contract](docs/contract-v0.2.md)) |
| `/.well-known/poppy.json` | Who is this shop, and where do I start? (open standard, Personal Agent Protocol) |
| `/openapi.json` | What exactly can I call? (open standard, OpenAPI) |
| `/.well-known/agent-card.json` | Only if the shop has its own agent: how do I ask it? (open standard, A2A) |

This is the heart of a real contract, shortened:

```json
{
  "delivery": { "areas": [{ "pincode_prefix": "682" }], "fee": 40, "free_over": 1000 },
  "capabilities": {
    "search": { "url": "/catalog.json", "effect": "read" },
    "quote":  { "url": "/quote", "effect": "read", "data_received": ["items", "pincode"] },
    "order":  { "url": "/order", "effect": "irreversible",
                "data_received": ["items", "customer_name", "phone", "address", "pincode"] }
  }
}
```

`irreversible` tells the agent to ask first. `data_received` tells the buyer what the shop will learn, and when.

The owner fills in a form, and the [contract maker](docs/contract-maker.md) writes two short files. All the files above are made from those two. The shop also needs a small server that gives prices and takes orders. Ours has no AI in it.

## The ideas we put forward

The single parts are not all new. We build on open standards, and other projects also compare prices or ask for approval. What we put forward is how the parts work together for a shop without AI.

1. **A contract instead of an agent.** The shop says once, in a fixed form, what an agent may do there. The thinking happens on the buyer's side.
2. **Check first, then trust.** Plain code checks every contract against [eight rules](docs/security.md#the-eight-rules) before a shop is used. A shop that asks for a PIN, or sends orders to another website, is refused, with the reason.
3. **The bill must match the price list.** A contract can be perfect and the shop can still cheat. So the page works out each basket from the shop's own price list, and refuses the shop if its bill is higher.
4. **The AI suggests, code decides, the buyer clicks.** Clever words can fool an AI. So the price, the spending limit and the order are held by code that no AI can change.
5. **The address stays away from the AI.** The buyer types it in the page's order box, and it goes from their browser straight to the shop.
6. **A shop can grow.** It starts with only a contract. When it has something to decide that it tells nobody, such as its lowest price, it adds an agent. That agent gets more to do, but no more trust: its contract promises never to go above the shop's own price list, and the buyer's side checks that each time.
7. **One contract, several ways in.** A chat, a page without AI, or an assistant the buyer already has: all use the same contract and the same checks.

## Who benefits

| Who | What it means for them |
|---|---|
| **A small shop** | Personal agents can buy from it. It builds no agent and pays for no AI. A form writes its contract |
| **A growing shop** | It can add its own agent later, and keep its private numbers on its own server |
| **A buyer** | They use their own agent. A bad shop is refused, their address stays away from the AI, and nothing is ordered without their click. If they have no AI, a page without it does the same |
| **Someone who builds a personal agent** | One form to read, with clear rules for when to say no, instead of guessing at each web page |
| **A company that hosts small shops' websites** | *Only an idea so far:* it could run the small server for all its shops |

This is who it is made for. No real shop or buyer has used it yet.

## The example: a buyer, a few fruit shops and a personal agent

Everything from here on is **a made-up example** that shows the contract at work. Fruit is only the example: nothing in the contract is about fruit. Nothing is paid or delivered, so use a made-up name, phone number and address.

| Who | In the example | What it shows |
|---|---|---|
| **The buyer** | You | Asks, decides and clicks |
| **The personal agent** | `shopping_agent` talks to the buyer. `price_finder` compares shops and has no way to order | The one that reads every shop's texts can't order anything |
| **Seller: Fresh Fruits** | Only a contract | How little a small shop needs |
| **Seller: Harbour Fruits** | A contract, an adviser, and its own agent for bulk orders | How a shop can grow |
| **Seller: Shady Fruit** | A perfect contract and the lowest price list, but a higher bill | How a shop that cheats is refused |
| **Seller: Nila Fruits** | Not on the agent's list | How you add a shop by its address |

```mermaid
flowchart LR
  buyer([Buyer]) -->|asks| agent
  subgraph browser["The buyer's browser"]
    agent["Personal agent<br/>(the buyer's own AI)"] -->|asks for actions| page["Page code<br/>rules, prices, limit, order box"]
  end
  page -->|reads the contract, asks for a price| shop["Shop<br/>a few files and a small server, no AI"]
  buyer -->|clicks| page
  page -->|the approved order| shop
```

1. **Find.** The agent looks in a short list of shops, and asks the buyer before contacting any.
2. **Check.** Code checks each contract, and leaves out a shop that breaks a rule.
3. **Compare.** Each shop gives its own price. The page builds the table from those, not from the AI's words.
4. **Approve.** The page shows the shop, the fruit, the total and the earliest delivery. The buyer types where it should go, and clicks.

### Try it

| | What to do | AI key |
|---|---|---|
| **1. Break a contract** (1 minute) | Open [the contract maker](https://openskill-agent-199289338663.asia-south1.run.app/make.html). Change a price, then switch on "Ask buyers for their UPI PIN". The shop is refused, with the reason and the fix | No |
| **2. Shop without AI** (1 minute) | Open [this basket](https://openskill-agent-199289338663.asia-south1.run.app/buy.html#item=2+kg+Shimla+apples&item=1+dozen+Nendran+bananas&pincode=682001), click "See what they sell", then compare the prices. Shady Fruit has the lowest price list and is refused | No |
| **3. Ask the agent** (3 minutes) | On the [first page](https://openskill-agent-199289338663.asia-south1.run.app/#assistant), add your key under "AI model settings", then use the questions below | Yes, your own |
| **4. Use your own assistant** | Add the connector `https://openskill-connector-199289338663.asia-south1.run.app/mcp` to an assistant that accepts one by address ([how](docs/connector.md)) | No |

Questions for the agent:

1. *Which shop is cheapest for 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to 682001?*
2. *Order it from Fresh Fruits.* Type a made-up name, phone number and address in the order box, not in the chat.
3. *30 kg Shimla apples, delivered to 682001. Which shop is best?* Only Harbour can offer that much, through its own agent.
4. *I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.*

A free AI plan may make you wait up to a minute between questions. The page counts down when it does, and carries on by itself. If your allowance is used up for the day, it says so and links to the page without AI.

## What the example can do

**For the buyer**
- **Compare** up to five shops for the same basket, delivery included, cheapest first, with the earliest delivery. The page says why a shop was left out.
- **Order** with one click for one exact basket and total. The page never sends an order twice, and keeps the order number in this browser for two days.
- **Set a spending limit** for an order. The AI has no way to change it.
- **Get a tip** when a larger amount costs less in all, for example because delivery becomes free.
- **Order in bulk.** For 30 kg of apples, Harbour's agent offers ₹5,550, which is ₹450 below its price list, and holds it for 30 minutes.
- **Ask for advice.** Harbour's adviser suggests a basket for an occasion, a number of guests and a budget. It can't set a price or order.
- **See every check** the agent made, shop by shop.
- **Add up to three shops** by their web address. They get the same checks.
- **Choose how to shop:** in the chat, on the [page without AI](docs/buy-page.md), or through the [connector](docs/connector.md) with an assistant they already have.

**For the shop**
- **Make a contract** from a form, and switch on five tricks to see how a buyer's agent reacts.
- **Set its own terms:** prices, bulk prices, delivery area and fee, free delivery, smallest and largest order.
- **Show its contract** in plain words on its own page.
- **Refuse** an order with another total than its own, one from a website it hasn't listed, and a second copy of the same order.
- **Add an adviser or its own agent** when it wants to. Its lowest price stays on its own server.

## What we can and can't show

**Tried:**
- Orders through our own agent with a real AI, on one provider (Groq).
- Orders through the connector with one outside assistant (Claude).
- Harbour's own agent for bulk orders with a real AI, on the live site: priced, ordered and refused ([results](docs/phase9-results.md#harbours-own-agent-for-bulk-orders-with-a-real-ai)).
- Harbour's adviser and the contract maker with a real AI, on our own computer. They are online too, but were tried there without one.
- A small test program that knows nothing about OpenSkill gets the right prices from the shops through two of the open standards, Poppy and OpenAPI.

**Not shown yet:**
- No real shop or real buyer uses it. All the shops are our own demos.
- It works with shops that publish a contract, not with any website.
- The contract was tried only with fruit, Indian pincodes and rupees.
- The checks show that a shop follows the rules, not that it is honest.
- The agent starts from a short list of shops. It doesn't search the web for new ones.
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

That runs 193 tests without a browser. Another 118 checks run in the browser. For the main 38, start the first command, open the page and run this in the browser's console:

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
| [Architecture](docs/architecture.md) | The general design, how it fits the contest's specification, then the example and where each feature lives |
| [Security and limits](docs/security.md) | The rules, where personal details go, and what we can't stop |
| [The contract](docs/contract-v0.2.md) | The format, on top of [version 0.1](docs/contract-v0.1.md) |
| [Connector](docs/connector.md) · [Page without AI](docs/buy-page.md) · [Contract maker](docs/contract-maker.md) | Each way in |
| [Hosting](docs/deploy.md) · [Plan](PLAN.md) | How it is put online, and how the work was planned |

## Built on

The browser runtime of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), at commit `588a6b1`. No other libraries.

Licence: [Apache-2.0](LICENSE)
