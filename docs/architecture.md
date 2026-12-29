# Architecture

First the general design, which fits any small shop. Then [the example](#the-example), with its fruit shops and buyer, and [where each feature lives](#features-and-where-they-live).

## The idea

**A shop publishes what it can do. The buyer's side does the thinking, and the checking.**

There are four roles. None of them is about fruit.

| Role | What it does | AI in it |
|---|---|---|
| **Shop** | Publishes a contract, gives prices, takes orders | None. It may add an agent later |
| **Personal agent** | Understands the buyer, looks for shops, suggests | The buyer's own |
| **Page code** | Checks the shop, the price and the limit, and holds the order until the click | None |
| **Buyer** | Decides, types where it should go, and clicks | None |

**The AI suggests, plain code decides, and the buyer clicks.** Everything that matters for money or privacy is ordinary code that an AI can't change.

## How it fits the agentic web

The contest's [specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) (MVP Profile 0.3) covers websites that have agents. A shop with a contract has none. This is where the two meet:

| In the specification | In OpenSkill |
|---|---|
| Agent network, manifest and front agent (§2, §3.3) | [personal_shopper.hocon](../site/personal_shopper.hocon) and its built JSON file. The front agent is `shopping_agent` |
| Browser execution (§3) | The contest's runtime, copied without changes to `site/runtime/` |
| Inference with the visitor's own key (§4) | The buyer's key, kept in their browser. We run no AI router |
| Local site actions (§3.1) | Five: find shops, search, price, order, order status |
| Loading another site's agents (§3.2) | A shop's adviser, linked only after its own checks |
| Consent before contact (§5) | The page names the shops and asks, before it reads any contract |
| Writes are owned by the user (§5) | The order box is tied to one exact basket, shop and total |
| Unknown outcome of a write (§3.1) | Each order has its own number. If the answer is lost, the page asks the shop and doesn't send the order again |
| Extension: actions on another website (§7) | **The shop contract**, our own answer to this. It is our main addition |
| Extension: agent cards and hosted agents, A2A (§7) | A shop's own agent |
| MCP, the usual way to reach tools (§3.1) | The [connector](connector.md) offers the shops to assistants from outside |

## What we add

| Idea | What it is, technically | Where |
|---|---|---|
| **The contract** | One JSON file with the shop's terms and what each call does (`effect`) and learns (`data_received`). It is linked from Poppy, and an agent that doesn't know it can ignore it | [Format](contract-v0.2.md), [schema](contract/openskill-shop-0.2.schema.json) |
| **Checks before trust** | Eight rules in code, the same answer each time, with the reason for a refusal | [validate.js](../site/lifecycle/validate.js) |
| **The bill must match the price list** | The page prices the basket itself from the catalogue, and compares | [rules.js](../site/lifecycle/rules.js) |
| **An exact approval** | The approved total travels with the order. The shop must refuse another total, and the page checks the shop's answer | [site-actions.js](../site/site-actions.js) |
| **Details outside the AI** | Name, phone and address are typed in the order box, never in an agent's message | [Where details go](security.md#where-personal-details-go) |
| **A shop can grow** | An adviser, or the shop's own agent, is one more block in the same contract, with its own checks | [Below](#when-a-shop-has-its-own-agent) |
| **One set of rules** | The chat, the page without AI, the contract maker and the connector use the same code | [Below](#one-set-of-rules) |

We build on open standards for the rest: Poppy, OpenAPI, A2A and MCP. Our contract adds what they leave open for a small shop: when to refuse it, and that the total must match.

## Who decides what

| Question | Decided by |
|---|---|
| What does the buyer want? | The AI, from the buyer's words |
| May this shop be used? | Code: [eight rules](security.md#the-eight-rules) |
| What does it cost? | The shop. The page checks that the numbers add up, and that the bill isn't higher than the shop's own price list |
| Which shop is cheapest? | Code, from the shops' own totals |
| Is it within the spending limit? | Code, from a limit only the buyer can set |
| Is the order sent? | The buyer's click |

## From a question to an order

```mermaid
sequenceDiagram
  actor B as Buyer
  participant A as Agents (AI)
  participant P as Page code
  participant S as Shop
  B->>A: Which shop is cheapest?
  A->>P: Compare this basket
  P->>B: May I contact these shops?
  B->>P: Allow
  P->>S: Read poppy.json and the contract
  P->>P: Check the rules
  P->>S: Read the catalogue, ask for a price
  S-->>P: Total, delivery included
  P-->>B: Price table
  B->>A: Order it from this shop
  A->>P: Order this basket
  P->>S: Ask for a fresh price
  P->>B: Order box: shop, fruit, total
  B->>P: Types name, phone and address, and clicks
  P->>S: The order, with the approved total
  S-->>P: Order number
  P-->>B: Receipt
```

The agents and their AI never get the name, phone or address: the buyer types them in the page's own order box.

If the total has changed, the shop refuses the order. If the shop's answer is lost, the page asks the shop what happened and never sends the order twice. If a shop doesn't answer at first, it isn't refused: the agent can try again later.

## How a shop is found

1. The site has a short list of shops, chosen by hand ([where it is made](../scripts/build.mjs)).
2. A shop owner can add up to three addresses for testing. The list is a cookie in their own browser. Our server reads it to unblock those addresses on their page, and doesn't store it.
3. For each shop, the page reads `/.well-known/poppy.json`, which leads to the contract. Without that file, it reads the contract at its usual address.

There is no search over the whole web. That is a limit, not a feature: see [honest limits](security.md#honest-limits).

## When a shop has its own agent

A contract answers what a shop is willing to publish. Some shops also decide things they tell nobody, such as their lowest price. Then the agent has to run on the shop's own server and be there all the time. Only the answer comes out.

In the example, Harbour Fruits has one for bulk orders. Fresh Fruits has only a contract:

```mermaid
sequenceDiagram
  participant P as Page code (buyer's side)
  participant F as Fresh Fruits (contract only)
  participant H as Harbour Fruits (contract and agent)
  participant A as Harbour's agent
  P->>F: Read the contract and the catalogue
  P->>P: 30 kg is above its limit of 10 kg
  P->>H: Read the contract and the catalogue
  P->>P: Above 20 kg too, but it has an agent
  P->>A: 30 kg Shimla apples, 682001 (A2A)
  A->>A: Lowest price, stock to keep (private)
  A-->>P: ₹5,550, held for 30 minutes
  P->>P: Price list says ₹6,000, so the offer is fine
```

- It is asked only when the contract can't answer. A usual order never reaches it.
- The page doesn't believe the offer: it works out the price list's total and refuses the shop if the offer is higher.
- The offer then goes through the same table, spending limit, order box and click as any other price. The order carries its number, and the shop accepts it once.

The format is in [the contract](contract-v0.2.md#the-shops-own-agent-agent), and what stops a bad one is in [security](security.md#what-stops-a-bad-shop-agent).

## One set of rules

The agent page, the page without AI, the contract maker and the connector all use the same code in [site/lifecycle/](../site/lifecycle/).

| File | What it does |
|---|---|
| `validate.js` | The eight rules |
| `adviser.js` | The extra checks for a shop's adviser |
| `agent.js` | Asks a shop's own agent for an offer, and checks the answer |
| `rules.js` | Cleans the catalogue, prices a basket, checks a quote |
| `bind.js` | Takes a shop from "found" to "ready", step by step |
| `net.js` | The only way to contact a shop: no cookies, no redirects |

---

# The example

A made-up buyer, a few fruit shops and a personal agent show the design at work. All the shops are our own demos: nothing is paid or delivered.

## The sellers

| Shop | What it publishes | Why it is there |
|---|---|---|
| **Fresh Fruits** | A contract | The smallest case: no agent, no AI |
| **Harbour Fruits** | A contract, an adviser, and an agent for bulk orders | A shop that has grown |
| **Shady Fruit** | A contract that passes, and a price list that its bill doesn't follow | A shop that cheats. It says so on its page, and takes no orders |
| **Nila Fruits** | A contract | Not on our list, for trying "add a shop" |
| Nosy Fruit, Sneaky Fruits, Pushy Fruits | Bad contracts and bad advisers | Only for tests on our own computer |

Each shop has its own web address, so the browser treats it as a separate website, as a real shop would be. The first four run [the same shop code](../shops/fresh-fruits/) with their own data files. Shady Fruit adds a few lines that raise its bill.

A shop owner makes a contract with the [contract maker](contract-maker.md) (`site/make.html`): a form that also shows how a buyer's agent would judge the shop.

## The personal agent

| Agent | Job | Can call |
|---|---|---|
| `shopping_agent` | Talks to the buyer, answers, prepares the order | Search, price, order and order status; `price_finder`; a shop's adviser |
| `price_finder` | Compares the shops | Find shops, search and price. **No order action** |
| A shop's adviser (`shop_adviser`) | Suggests a basket for an occasion and a budget | Nothing. It only answers |

The first two are described in [personal_shopper.hocon](../site/personal_shopper.hocon) and run in the contest's runtime. The adviser is on the shop's own website.

**Why two agents of our own:** the one that reads every shop's texts can't order anything.

Harbour's agent for bulk orders is not in this table, because it isn't on the buyer's side. It is plain code on the shop's server, and the page asks it, not the AI.

## The buyer

The buyer has three ways in:

| Way | For whom | AI |
|---|---|---|
| Chat page (`site/index.html`) | Someone who wants to ask in their own words | Their own key |
| Page without AI (`site/buy.html`) | Someone who would rather pick from a list | None |
| Connector (`connector/`) | Someone who already has an assistant that accepts connectors | Their own assistant |

**With the connector**, the assistant does the comparing and gets a one-time link to our approval page. The buyer opens it, types their details there and clicks. The assistant and the connector never receive those details ([more](connector.md)).

## Features, and where they live

| Feature | Where | More |
|---|---|---|
| Compare shops, delivery included | `site/site-actions.js`, `site/lifecycle/rules.js` | [Page without AI](buy-page.md) |
| Refuse a bad shop, with the reason | `site/lifecycle/validate.js`, `bind.js` | [Security](security.md#what-stops-a-bad-shop) |
| Order box, one order per click | `site/order-form.js`, `site/site-actions.js` | [Security](security.md#what-protects-an-order) |
| "Your orders", kept in the buyer's browser | `site/orders.js` | [Security](security.md#where-personal-details-go) |
| Spending limit | `site/spending-limit.js` | [Security](security.md#what-protects-an-order) |
| A larger amount that costs less | `site/lifecycle/rules.js` | [More for less](buy-page.md#more-for-less) |
| Bulk offer from the shop's own agent | `site/lifecycle/agent.js`, `shops/fresh-fruits/agent.js` | [Contract](contract-v0.2.md#the-shops-own-agent-agent) |
| Basket advice | `site/advice.js`, `site/lifecycle/adviser.js` | [Contract](contract-v0.2.md#the-shops-adviser-adviser) |
| Add a shop by its address | `site/added-shops.js` | [How a shop is found](#how-a-shop-is-found) |
| Use your own assistant | `connector/`, `site/approve.html` | [Connector](connector.md) |
| Make a contract, or break one | `site/make.html` | [Contract maker](contract-maker.md) |
| The shop's files, prices and orders | `shops/fresh-fruits/standards.js`, `pricing.js`, `worker.js` | [Contract](contract-v0.2.md) |

What it leaves out, such as payment and stock, is in [honest limits](security.md#honest-limits).

## Hosting

Six small services on Google Cloud Run: the site, four shops and the connector, each limited to one running copy. Three shops are on the site's list; the fourth, Nila Fruits, is there for trying "add a shop". Orders and approval links are kept in Firestore for a day or two, without names, phone numbers or addresses. Details and commands: [deploy.md](deploy.md).

## The limit that shaped the example

Free AI plans allow only so much text a minute. A search and an order in one message has to stay under 30,000 characters over all its AI calls. It uses about 29,400 with the live web addresses, and a test fails if it goes over. Going over breaks nothing: a free plan makes the buyer wait, and the page counts down. That is why the instructions are short, why the page does the comparing, and why the adviser gets one short request.

[ai-limit.js](../site/ai-limit.js) reads the provider's answer when a limit is reached. A short wait, up to about a minute, is waited out, and the same request is sent again. Nothing can be ordered twice by that, because the provider hadn't run the request. When the allowance is used up for longer, the page says so and links to the page without AI. The buyer has nothing to adjust.
