# The shop contract, v0.2

The file a shop publishes, so that a personal agent can buy from it while the shop runs no AI. It is the core of OpenSkill ([how it fits together](architecture.md)). The format is for any small shop. The fruit shops named here are only our example.

Everything in [v0.1](contract-v0.1.md) still applies. v0.2 adds three optional things: a largest order, an adviser (since 2026-12-24) and the shop's own agent (since 2026-12-28). It also adds the standard files other agents look for. A shop on v0.1 keeps working unchanged. Schema: [openskill-shop-0.2.schema.json](contract/openskill-shop-0.2.schema.json).

```json
{
  "openskill_shop": "0.2",
  "delivery": { "min_order": 100, "max_order": 5000 }
}
```

(Only the new or related fields are shown.)

- **`delivery.max_order`**: the largest order, in rupees of items, without delivery. The shop MUST refuse a larger basket with the code `above_maximum`. It can't be below `min_order`.

An agent refuses a contract where any of them is written wrongly, under the rule "Readable contract".

`group_orders`, for a group-buying feature set aside on 2026-12-23, was removed on 2026-12-24, because nothing used it.

## The shop's adviser (`adviser`)

```json
{ "adviser": { "url": "/adviser/harbour_adviser", "about": "Suggests a basket for an occasion, a number of guests and a budget." } }
```

A shop may publish an adviser. The shop runs no AI: it publishes two files, and the buyer's agent runs them on the buyer's own AI.

- **`url`** (required): a path on the shop's own site. The last part is the network's name; its folder holds `agent-manifest.json` and `<name>.network.json`. An address on another site refuses the whole shop, under "Uses only its own site".
- **`about`**: one line, at most 200 characters.

**What a buyer's agent MUST do**
1. Read the contract again before each use, and get the buyer's OK, showing the exact words that will be given to the adviser.
2. Refuse the adviser if it is anything but one agent made of words: no tools, code, page actions, other websites or links, more than one agent, any field it doesn't know, more than 3,000 characters, or talk of a password or PIN. **The shop itself can still be used.**
3. Run the files it checked, never a second copy.
4. Give it no name, phone, address, pincode or email.
5. Take back only item ids and amounts from the shop's catalogue, and ask the shop for the price. The adviser's other words are not passed on.

The rules are in [adviser.js](../site/lifecycle/adviser.js), the page's part in [advice.js](../site/advice.js), and Harbour's files are made from its own catalogue by [adviser.js](../shops/fresh-fruits/adviser.js).

## The shop's own agent (`agent`)

```json
{
  "agent": {
    "protocol": "a2a",
    "url": "/a2a",
    "card_url": "/.well-known/agent-card.json",
    "about": "Makes offers for bulk orders, above our usual limits.",
    "data_received": ["items", "pincode"],
    "never_above_price_list": true,
    "offer_minutes": 30
  }
}
```

A contract answers everything a shop is willing to publish. Some answers a shop wants to work out itself, from things it tells nobody: its lowest price, or how much it keeps for the counter. For those it can run an agent of its own, on its own server, that gives out only the answer.

**The contract is enough to start with. The agent is for later, and a buyer's agent can use both kinds of shop.**

- **`protocol`**: `a2a`, the open Agent2Agent protocol, version 1.0.
- **`url`** and **`card_url`**: where the agent answers, and its Agent Card. Both on the shop's own site.
- **`data_received`**: all it may be told. Only `items` and `pincode` are allowed.
- **`never_above_price_list`**: MUST be `true`. An offer's total, with delivery, is never higher than the shop's own price list and delivery rules give.
- **`offer_minutes`**: how long the shop keeps to an offer, 5 to 1440.

**How it is asked:** `SendMessage` with one data part, `{"items": [{"id": "shimla-apples", "quantity": 30}], "pincode": "682001"}`. The answer's data part is an offer:

```json
{ "ok": true, "offer_id": "O-…", "lines": [{ "id": "shimla-apples", "quantity": 30, "unit_price": 185, "line_total": 5550 }],
  "subtotal": 5550, "delivery_fee": 0, "total": 5550, "currency": "INR", "made_at": "…", "valid_until": "…" }
```

or `{"ok": false, "code": "no_offer"}`. An offer may go above an item's `max` and above `max_order`. Stock and delivery area still hold. To accept it, the order carries the `offer_id` as its `quote_id`. The shop MUST then charge exactly that total, for exactly those items and that pincode, once.

**What a buyer's agent MUST do**
1. Ask the shop's agent only when the contract can't answer, which is above the usual limits. A usual order never reaches it.
2. Send it nothing about the buyer.
3. Work out the price list's total itself. **If the offer is higher, refuse the shop**, like a bill that is too high.
4. Not use an offer that is for other items or amounts, doesn't add up, or holds for less time than promised.
5. Take only the numbers. The agent's words are not passed on.

The checks are in [agent.js](../site/lifecycle/agent.js). The shop's side is in [agent.js](../shops/fresh-fruits/agent.js): plain code, not an AI, so nobody can talk it into telling. Harbour Fruits uses it, with its limits in a file that only its own server reads.

The Agent Card lists this contract as an A2A extension, so an agent that starts from the card finds the rules too.

## The standard files

All are made from the contract, by [standards.js](../shops/fresh-fruits/standards.js), so they can't disagree with it.

| File | Standard | What it says |
|---|---|---|
| `/.well-known/poppy.json` | Personal Agent Protocol (Poppy) 1.0 | Who the shop is, that it needs no sign-in, and where its API description and contract are |
| `/openapi.json` | OpenAPI 3.1 | Each call, what it takes and what it returns |
| `/.well-known/agent-card.json` | A2A 1.0 | Only for a shop with its own agent: what it does and where it answers |

The contract is a Poppy extension, named `openskill-agent-199289338663.asia-south1.run.app/shop-contract`, version `1`, with one field: `url`, the contract's address on the shop's own site. Poppy requires such a name to start with a domain its author controls, so the name must change if that address is ever given up.

## How our agent reads a shop

1. It reads `/.well-known/poppy.json`. If there is none, or it can't be read, or its version isn't 1.x, the agent reads the contract at its usual address, as in v0.1.
2. It refuses the shop when the file speaks for another domain, gives an address without HTTPS, or puts the API or the contract on another website.
3. It reads the contract, at the address in the extension if there is one, and checks all eight rules.

**A correct `poppy.json` never makes a shop trusted.** It says who a shop is, not whether it is safe. Nosy Fruit, a test shop, has a perfect one, and is still refused for what its contract asks.

**A correct contract isn't the end of it either.** The shop's quote must not be higher than its own catalogue and delivery rules ([v0.1 §9](contract-v0.1.md)). Shady Fruit passes all eight rules and is refused there.

**Stricter or different from Poppy, on purpose**
- Poppy allows a shop's API on another host. Our agent refuses that, because it promises the visitor that details go only to the shop's own site.
- Poppy asks agents to follow redirects. Our page doesn't: it may contact only the addresses on its list. A shop that redirects is read as one without the file.
