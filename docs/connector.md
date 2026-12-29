# The connector: your own assistant as the buyer

One of the three ways to shop in [our example](architecture.md#the-buyer).

It lets any assistant that speaks the Model Context Protocol (MCP) use our shops. The assistant compares and prepares; the buyer approves on our page. Built 2026-12-22, online since 2026-12-23 at `https://openskill-connector-199289338663.asia-south1.run.app/mcp`.

```
Your assistant ──MCP──► connector ──► shops' catalogues and quotes
      │                    │ one-time link (basket and total only)
      ▼                    ▼
   shows link ──► you ──► our approval page ──► the shop (your order and details)
```

## Tools

| Tool | What it does |
|---|---|
| `find_shops` | Lists the shops, with the safety check's result |
| `search_products` | What they sell |
| `compare_prices` | The same basket at every shop, delivery included, how soon each can deliver, and [a larger amount that costs less](buy-page.md#more-for-less), if there is one |
| `prepare_order` | Makes a one-time approval link. Orders nothing |
| `order_status` | Waiting, declined, expired, or the shop's own order number |

For more than a shop's usual largest order, the price may be an [offer from the shop's own agent](contract-v0.2.md#the-shops-own-agent-agent). The answer then has `agent_offer`: how far it is below the price list, and for how many minutes it holds.

`compare_prices` also returns `shopping_page`, a link to our [page without AI](buy-page.md) with the basket filled in. It is optional, for a buyer who would rather look and order alone.

The thinking happens in the buyer's own assistant: the connector contains no AI. There is no tool, and no code in the connector, that places an order.

## What keeps it safe

- **The order goes from the buyer's browser straight to the shop.** The connector never receives a name, phone or address, and refuses such fields.
- **The link** holds only a random reference. It works once, for 10 minutes, for one exact basket and total. Of two clicks at the same moment, one wins. Links are kept for a day, so the assistant can ask what happened.
- **The page checks everything again:** the shop's contract, a fresh quote, the total the assistant was told, and the spending limit saved in that browser.
- **One set of trust rules.** The connector runs the site's own code (`site/lifecycle/`), so Shady Fruit, whose bill is higher than its price list, is refused here too. A shop that needs a person's review is left out.
- **Only our page** may read or decide a link from a browser. The page itself can reach only the listed shops and the connector, and no AI provider.

## Limits

- **Whoever holds the link can approve it.** There is no sign-in, so the link proves only that someone opened it. An assistant that can browse could open it too; the instructions tell it not to, and the page asks for details it isn't given, but nothing technical stops it.
- The spending limit applies only in the browser where it was set.
- No sign-in for assistants either: anyone with the address can compare and prepare. Limits: 120 calls a minute for each caller, 30 links a minute in all.
- The shops see the connector's address instead of the buyer's when it asks for prices, so all its users together share each shop's limit of 120 calls a minute. Enough for a demo, not for many buyers.
- Tried with our own test client and, on 2026-12-23, with Claude, on this computer and through the online address (see Tests). No other assistant yet.

## Run it on this computer

`node scripts/dev.mjs` starts the site, the demo shops and the connector (`http://localhost:8087/mcp`). Then:

- **Neutral test assistant**, without AI: `node scripts/neutral-assistant.mjs http://localhost:8087/mcp "2 kg Shimla apples, 1 dozen Nendran bananas" 682001 --wait`
- **Claude Desktop**: Settings → Developer → Edit Config, add the entry below next to anything already there, with your own path to this folder, start `dev.mjs`, then quit Claude completely and open it again. If Claude starts first, it reports "The OpenSkill connector is not running". Keep `dev.mjs` running in its own PowerShell window, because quitting Claude also stops servers it started.

```json
{
  "mcpServers": {
    "openskill": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["C:\\PATH\\TO\\Agentic-Web_OpenSkill\\connector\\stdio.mjs", "http://localhost:8087/mcp"]
    }
  }
}
```

## Protocol

MCP 2026-07-28 (stateless), and 2025-11-25 and 2025-06-18 for older assistants. Tools only, JSON answers, no streams, no npm packages. Read from the [specification](https://modelcontextprotocol.io/specification/2026-07-28) on 2026-12-22.

## Use it online

In Claude: Settings → Connectors → add a custom connector with the address `https://openskill-connector-199289338663.asia-south1.run.app/mcp`, no sign-in. Tried 2026-12-23. If the entry for this computer is still set up, turn one of the two off, because both offer the same tools.

## How it was put online (2026-12-23)

One Cloud Run service, `openskill-connector`, with its own limited account, and one Firestore collection, `approval_links`, with automatic deletion on `expires_at`. The assistant's site is redeployed with the approval page; the shops need no change. Build with `--connector https://...` added to the usual command.

## Tests

**With a real assistant (2026-12-23):** in a normal Claude Desktop chat, Claude attached the connector (protocol 2025-11-25, 5 tools) and used `find_shops`, `compare_prices` and `prepare_order`. It got Fresh Fruits ₹550 and Harbour ₹565, explained the difference, and said nothing was ordered yet. The shops received only description, catalogue and quote requests, and no order. The owner then approved on our page, and Claude used `order_status` to report the shop's order number (FFK-5VJP9YXX, ₹550, received).

**With a real assistant, online (2026-12-23):** the owner added the public address as a custom connector in Claude and asked for the same basket. Claude prepared the order, the owner approved it on our page 40 seconds later, and Claude reported the shop's order number (FFK-92L3HALF, ₹550, received). The shop has one order. Neither the connector's records nor the shop's hold a name, phone or address, and there were no server errors.

`tests/connector.test.mjs`, 10 tests: both protocol generations, malformed messages, refused and doubtful shops, made-up arguments, ten approvals at once, and used, declined, expired and changed links. In the browser, on the source files: approve with a double click (one order), reload, decline, a changed link, and an order over the limit. On the built files: approval by keyboard at phone size, while the test assistant waited and then reported the order number.

At the time, all 115 offline tests passed, and the 51 earlier browser tests on both the source and the built files. On the built files, leave a minute between the browser suites: together they pass Fresh Fruits' limit of 120 calls a minute, and the shop then answers "too many requests", which looks like a failed test (seen once, 2026-12-22).
