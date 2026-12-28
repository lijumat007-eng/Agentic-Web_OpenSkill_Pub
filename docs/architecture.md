# Architecture

**The main idea: the AI suggests, plain code decides, and the buyer clicks.** Everything that matters for money or privacy is ordinary code that an AI can't change.

## The parts

| Part | What it does | Runs where | AI in it |
|---|---|---|---|
| Agent site (`site/`) | The chat page, with the agents, the rules and the order box | The buyer's browser | The buyer's own |
| Page without AI (`site/buy.html`) | The same shops and rules, with a list instead of a chat | The buyer's browser | None |
| Contract maker (`site/make.html`) | Makes a shop's files from a form and tries to break them | The shop owner's browser | None |
| Shop (`shops/`) | Publishes its files, gives prices, takes orders | Its own web address | None |
| Harbour's adviser | Two files that suggest a basket | The buyer's browser | The buyer's own |
| Harbour's own agent | Makes offers for bulk orders | Harbour's own server | None: plain code |
| Connector (`connector/`) | Lets an assistant the buyer already uses compare and prepare an order | Its own web address | None |

Each shop has its own address, so the browser treats it as a separate website, as a real shop would be.

## The agents

| Agent | Job | Can call |
|---|---|---|
| `shopping_agent` | Talks to the buyer, answers, prepares the order | Search, price, order and order status; `price_finder`; a shop's adviser |
| `price_finder` | Compares the shops | Find shops, search and price. **No order action** |
| A shop's adviser (`shop_adviser`) | Suggests a basket for an occasion and a budget | Nothing. It only answers |

The first two are described in [personal_shopper.hocon](../site/personal_shopper.hocon) and run in the contest's runtime. The adviser is on the shop's own website and is linked only after it has passed its checks.

**Why two agents of our own:** the one that reads every shop's texts can't order anything.

### When a shop has its own agent

A contract answers what a shop is willing to publish. Harbour also decides things it tells nobody: its lowest price, and how much stock it keeps for the counter. So its agent has to run on its own server and be there all the time. Only the answer comes out.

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

The format is in [the contract](contract-v0.2.md#the-shops-own-agent-agent).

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

**With the connector**, the buyer's own assistant does the comparing. It gets a one-time link to our approval page. The buyer opens it, types their details there and clicks. The assistant and the connector never receive those details ([more](connector.md)).

## How a shop is found

1. The site has a short list of shops, chosen by hand ([where it is made](../scripts/build.mjs)).
2. A shop owner can add up to three addresses for testing. The list is a cookie in their own browser. Our server reads it to unblock those addresses on their page, and doesn't store it.
3. For each shop, the page reads `/.well-known/poppy.json`, which leads to the contract. Without that file, it reads the contract at its usual address.

There is no search over the whole web. That is a limit, not a feature: see [honest limits](security.md#honest-limits).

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

## Hosting

Six small services on Google Cloud Run: the site, four shops and the connector, each limited to one running copy. Three shops are on the site's list; the fourth, Nila Fruits, is there for trying "add a shop". Orders and approval links are kept in Firestore for a day or two, without names, phone numbers or addresses. Details and commands: [deploy.md](deploy.md).

## The limit that shaped the design

Free AI plans allow only so much text a minute. A search and an order in one message has to stay under 30,000 characters over all its AI calls. It uses about 29,100 with the live web addresses, and a test fails if it goes over. Going over breaks nothing: a free plan makes the buyer wait, and the page counts down. That is why the instructions are short, why the page does the comparing, and why the adviser gets one short request.
