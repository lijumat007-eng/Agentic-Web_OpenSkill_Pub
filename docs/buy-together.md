# Buy Together: how the cost is shared

Built 2026-12-23 as plain code, no AI (`site/shares.js`). **Set aside the same day:** group buying is no longer planned for the contest ([why](../PLAN.md)). No page ever used the code, so it was removed on 2026-12-24; Git's history still has it. The design is in [plan v3 §4](plan-v3.md).

**The rule:** you pay for your own fruit at the group's price, plus a part of the delivery in proportion to your fruit. Delivery parts are whole rupees when the fee is.

| Fresh Fruits | Alone | All three | Without Chitra |
|---|---|---|---|
| Asha, 3 kg apples | ₹700 | ₹600 | ₹693 |
| Ben, 2 dozen bananas | ₹180 | ₹140 | ₹147 |
| Chitra, 2 kg apples, 1 dozen bananas | ₹550 | ₹470 | |
| The shop gets | | ₹1,210 | ₹840 |

## What the code guarantees

- The shares add up to the shop's total, to the paisa.
- Nobody pays more than ordering alone at the same shop. Whoever would is left out, and the rest is worked out again. (Dividing one line can move a single paisa between people; that alone leaves nobody out.)
- An approval is for one basket and one highest amount. It is asked for again when the person changes their items or their share goes up, and not when it goes down.
- Someone whose basket is too small to order alone can still join. There is no "saving" to show for them.
- A shop's quote is divided only if it is for exactly the group's basket and adds up.
- It says what would unlock the next saving: how much more for free delivery or a bulk price.

## Limits

- At most 12 people and 20 kinds of fruit in one order.
- The shop's own limits apply to the whole group. **Fresh Fruits sells at most 10 kg of Shimla apples in one order**, so a larger group has to choose other fruit too, or Harbour Fruits (20 kg).
- "Alone" means at the same shop, not at the cheapest one.
- The private maximum price is not here: it would belong in the person's own browser, on a group page.

## Tests

`tests/shares.test.mjs`, 10 tests, removed with the code. One makes 3,000 groups from a fixed seed at the three demo shops and compares each with that shop's own quote: same total or same refusal, shares that add up, and nobody worse off. Five deliberate mistakes in the code were each caught.
