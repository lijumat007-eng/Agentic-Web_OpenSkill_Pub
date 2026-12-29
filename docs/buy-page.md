# The page without AI

One of the three ways to shop in [our example](architecture.md#the-buyer).

`site/buy.html`: one person picks fruit from a list, compares the shops and approves an order. No AI and no key. Built 2026-12-23 and [online](https://openskill-agent-199289338663.asia-south1.run.app/buy.html) since the same day.

1. The page names the shops it will ask. Nothing is contacted before the click on "See what they sell".
2. Each shop is checked with the same rules the agent uses. A refused shop, or one that needs a person's review, is left out with the reasons.
3. The buyer enters amounts and a pincode, and sees each shop's own total, delivery included, cheapest first, and how soon each can deliver. A shop whose bill is higher than its own price list is refused, with both amounts ([why](security.md#the-bill-must-match-the-price-list)).
4. They choose a shop, type their details and click "Place the order for ₹…". The order goes from the browser straight to the shop.

## More for less

*Built 2026-12-23, online since the same day.* Sometimes a larger amount costs less in all: 5 kg of Shimla apples at Fresh Fruits is ₹1,000, and 4.5 kg is ₹1,030, because the bulk price and free delivery both start there. The page then says so, with a button that puts the larger amount in the basket and asks every shop again.

- **Only when the total goes down.** "Spend more for free delivery" is never shown.
- The page finds it in the shop's published rules (`moreForLess` in `site/lifecycle/rules.js`), then asks the shop for a quote. If the shop's own total isn't lower, nothing is shown.
- It looks at one item at a time, not at raising two together.
- The assistant's price table and the connector's `compare_prices` (`more_for_less`) give the same tip. Whether a real AI passes it on hasn't been tried. The table shows it either way.

The assistant's table also has **Finish without AI**, which opens the same basket here in a new tab. Shops a visitor added for testing are not on this page.

## What it shares

| File | Used by |
|---|---|
| `site/lifecycle/`, `site/site-actions.js` | The agent's page, the connector, this page: one set of rules, prices and order code |
| `site/order-form.js`, `site/order.css` | The approval page and this page |
| `site/basket.js` | The agent's page, this page and the connector |

## The basket link

`buy.html#item=2+kg+Shimla+apples&item=1+dozen+Nendran+bananas&pincode=682001`. The part after `#` is not sent to any server. Anyone can write such a link, so it only fills in the form: opening it contacts no shop and orders nothing.

## Limits

- It can reach the listed shops only: no AI provider, and no shop a visitor added for testing.
- The spending limit applies here, but is set on the assistant page.
- If the total changes, the order is not sent and the buyer compares again. If the shop's answer is lost, the page asks the shop what happened, and never offers to send the order twice.
- An order also appears under "Your orders" on the assistant page, for two days, in the same browser only.

## Tests

- `tests/basket.test.mjs`, 3 tests, and checks added to the connector and hosting tests. All 118 offline tests pass.
- In the browser, `scripts/e2e-buy.js` (18 steps) passes on the source and the built files: on a fresh `/buy.html`, run `(await import("/__dev/e2e-buy.js")).runBuy()`.
- The 51 earlier browser tests pass on the source and the built files. The approval page was tried again by hand on both, because it now shares its form.
- The judges' check passes on the built site here. Its one warning is about the site's own AI, which on this computer is a stand-in.
- **With "more for less" and "Finish without AI" (2026-12-23):** 134 offline tests, 6 of them new. One compares the tip with trying every larger amount, for the demo shops and 30 made-up ones. Four deliberate mistakes in the code were each caught, three of them only after the tests were made stricter. On the built files, 65 browser tests pass (52 on the assistant's page, 13 here), one approved order, and the judges' check. The search-and-order text is still 29,838 characters.
