# The page without AI

`site/buy.html`: one person picks fruit from a list, compares the shops and approves an order. No AI and no key. Built 2026-12-23 and [online](https://openskill-agent-199289338663.asia-south1.run.app/buy.html) since the same day.

1. The page names the shops it will ask. Nothing is contacted before the click on "See what they sell".
2. Each shop is checked with the same rules the agent uses. A refused shop, or one that needs a person's review, is left out with the reasons.
3. The buyer enters amounts and a pincode, and sees each shop's own total, delivery included, cheapest first.
4. They choose a shop, type their details and click "Place the order for ₹…". The order goes from the browser straight to the shop.

## What it shares

| File | Used by |
|---|---|
| `site/lifecycle/`, `site/site-actions.js` | The agent's page, the connector, this page: one set of rules, prices and order code |
| `site/order-form.js`, `site/order.css` | The approval page and this page |
| `site/basket.js` | This page and the connector |

## The basket link

`buy.html#item=2+kg+Shimla+apples&item=1+dozen+Nendran+bananas&pincode=682001`. The part after `#` is not sent to any server. Anyone can write such a link, so it only fills in the form: opening it contacts no shop and orders nothing.

## Limits

- It can reach the listed shops only: no AI provider, and no shop a visitor added for testing.
- The spending limit applies here, but is set on the assistant page.
- If the total changes, the order is not sent and the buyer compares again. If the shop's answer is lost, the page asks the shop what happened, and never offers to send the order twice.
- An order number is shown once. The page keeps no list of orders.

## Tests

- `tests/basket.test.mjs`, 3 tests, and checks added to the connector and hosting tests. All 118 offline tests pass.
- In the browser, `scripts/e2e-buy.js` (12 steps) passes on the source and the built files: on a fresh `/buy.html`, run `(await import("/__dev/e2e-buy.js")).runBuy()`.
- The 51 earlier browser tests pass on the source and the built files. The approval page was tried again by hand on both, because it now shares its form.
- The judges' check passes on the built site here. Its one warning is about the site's own AI, which on this computer is a stand-in.
