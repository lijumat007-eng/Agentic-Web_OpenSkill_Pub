# The shop contract, v0.2

Everything in [v0.1](contract-v0.1.md) still applies. v0.2 adds three optional things, a largest order, rules for group orders and (since 2026-12-24) the shop's own agent, and the standard files other agents look for. A shop on v0.1 keeps working unchanged. Schema: [openskill-shop-0.2.schema.json](contract/openskill-shop-0.2.schema.json).

```json
{
  "openskill_shop": "0.2",
  "delivery": { "min_order": 100, "max_order": 5000 },
  "group_orders": { "accepted": true, "cut_off": "18:00+05:30" }
}
```

(Only the new or related fields are shown.)

- **`delivery.max_order`**: the largest order, in rupees of items, without delivery. It applies to every order, not only group orders. The shop MUST refuse a larger basket with the code `above_maximum`. It can't be below `min_order`.
- **`group_orders.accepted`** (required inside `group_orders`): whether the shop is happy for several people to put their orders together into one. Without `group_orders`, an agent MUST NOT assume so.
- **`group_orders.cut_off`**: the time each day, with its time zone, after which a group order waits for the next day's round. It is information for people; the shop doesn't refuse later orders.

`group_orders` was added for a group-buying feature that was set aside on 2026-12-23. It stays as optional information, and nothing of ours uses it.

An agent refuses a contract where any of these is written wrongly, under the rule "Readable contract".

## The shop's own agent (`adviser`)

```json
{ "adviser": { "url": "/adviser/harbour_adviser", "about": "Suggests a basket for an occasion, a number of guests and a budget." } }
```

A shop may publish an agent that gives advice. The shop runs no AI: it publishes two files, and the buyer's agent runs them on the buyer's own AI.

- **`url`** (required): a path on the shop's own site. The last part is the network's name; its folder holds `agent-manifest.json` and `<name>.network.json`. An address on another site refuses the whole shop, under "Uses only its own site".
- **`about`**: one line, at most 200 characters.

**What a buyer's agent MUST do**
1. Read the contract again before each use, and get the buyer's OK, showing the exact words that will be given to the adviser.
2. Refuse the adviser if it is anything but one agent made of words: no tools, code, page actions, other websites or links, more than one agent, any field it doesn't know, more than 3,000 characters, or talk of a password or PIN. **The shop itself can still be used.**
3. Run the files it checked, never a second copy.
4. Give it no name, phone, address, pincode or email.
5. Take back only item ids and amounts from the shop's catalogue, and ask the shop for the price. The adviser's other words are not passed on.

The rules are in [adviser.js](../site/lifecycle/adviser.js), the page's part in [advice.js](../site/advice.js), and Harbour's files are made from its own catalogue by [adviser.js](../shops/fresh-fruits/adviser.js).

## The standard files

Both are made from the contract, by [standards.js](../shops/fresh-fruits/standards.js), so they can't disagree with it.

| File | Standard | What it says |
|---|---|---|
| `/.well-known/poppy.json` | Personal Agent Protocol (Poppy) 1.0 | Who the shop is, that it needs no sign-in, and where its API description and contract are |
| `/openapi.json` | OpenAPI 3.1 | Each call, what it takes and what it returns |

The contract is a Poppy extension, named `openskill-agent-199289338663.asia-south1.run.app/shop-contract`, version `1`, with one field: `url`, the contract's address on the shop's own site. Poppy requires such a name to start with a domain its author controls, so the name must change if that address is ever given up.

## How our agent reads a shop

1. It reads `/.well-known/poppy.json`. If there is none, or it can't be read, or its version isn't 1.x, the agent reads the contract at its usual address, as in v0.1.
2. It refuses the shop when the file speaks for another domain, gives an address without HTTPS, or puts the API or the contract on another website.
3. It reads the contract, at the address in the extension if there is one, and checks all eight rules.

**A correct `poppy.json` never makes a shop trusted.** It says who a shop is, not whether it is safe. Shady Fruit has a perfect one, and is still refused for what its contract asks.

**Stricter or different from Poppy, on purpose**
- Poppy allows a shop's API on another host. Our agent refuses that, because it promises the visitor that details go only to the shop's own site.
- Poppy asks agents to follow redirects. Our page doesn't: it may contact only the addresses on its list. A shop that redirects is read as one without the file.
