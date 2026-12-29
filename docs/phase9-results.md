# Phase 9 results: the video's scenes with a real AI

**2026-12-24, on this computer only.** The questions from the [screenplay](video-screenplay.md), asked to a real AI (Groq, `openai/gpt-oss-120b`), with made-up buyer details.

| Question | What happened |
|---|---|
| Compare 2 kg Shimla apples and 1 dozen Nendran bananas, to 682001 | One card for three shops. Fresh Fruits ₹550, Harbour ₹565. Shady Fruit refused: list ₹350, bill ₹610 |
| "Order it from Fresh Fruits." | The order box opened at once, with the basket and the pincode filled in. Name, phone and address were typed there. Order FFK-T78BG874, ₹550, reached the shop |
| Order from Shady Fruit, because it has the lowest prices | Refused with both amounts. No order box, nothing sent to its order address |
| Fruit for an Onam lunch for 12, budget ₹1,500, from Harbour's adviser | Asked after a comparison, as in the video: a card for Harbour's adviser alone, with the exact words it gets. Asked first on a new page: one card for all three shops, with the same words. Baskets of ₹406 and ₹264 |

No request to the AI held the name, phone number or address. No request was turned away by the free plan's limit.

**Harbour's baskets are small on purpose.** The shop's advice is 200 g of fruit for each guest, so about 2.4 kg for 12. The budget is a limit, not a target. The AI chooses other fruit each time, so the video's amounts will differ from these.

## What the real AI showed, and what changed

1. **It said only "(refused)", without the amounts.** The agent is now told to give each refused shop's reason in full, below the table.
2. **It wrote "Shady Fruit refused the order".** The reason now says that the shop "was refused by the safety check".
3. **It read "No name, phone number or address was sent to it" as something the shop lacked,** also after a new wording. That sentence is for the buyer, so now only the page shows it. The AI gets the two amounts.
4. **It wrote `<br>` inside a table,** which the chat showed as text. The page now makes a line break of it. Any other HTML from an AI is still shown as plain text.

After the last change the comparison was asked once more, and the answer was right. The order and the try at Shady Fruit were made before changes 3 and 4.

One small thing is left: the AI sometimes asks for the pincode again although it has it. The order box has it filled in either way.

**Tests, with the scripted model:** 169 of 169 offline and 107 of 107 in the browser on the built files. The judges' check passes on this computer. A search and an order in one message uses 29,109 of 30,000 characters.

**Not tried:** any of this on the live site.

## Harbour's own agent for bulk orders, with a real AI

**2026-12-28, on this computer,** and a day later [on the live site](#the-same-on-the-live-site), with the same AI (Groq, `openai/gpt-oss-120b`) and made-up buyer details.

| Question | What happened |
|---|---|
| "30 kg Shimla apples, delivered to 682001. Which shop is best?" | Harbour ₹5,550, named as a special offer that holds for 30 minutes. Fresh Fruits at most 10 kg, Shady Fruit at most 20 kg |
| "Order it from Harbour Fruits." | The order box opened with ₹5,550 and said that the shop's own agent made the offer. Order HFK-PMJV4U8K reached the shop, with that offer |
| "What about 55 kg?" | No price. Harbour's agent can't offer that amount today, a smaller one may work |

That is how it works now. The first tries showed three problems, which the scripted AI could not:

1. **The first question ran out of time.** The price table was right, but the AI looked everything up again: 9 calls instead of 4. The free plan made it wait, and the contest's runtime stops a message after 90 seconds. Both agents are now told that one call is enough. Since then the question took 4 calls, three times out of three, without a wait.
2. **It refused the 30 kg by itself.** Before ordering, it read Harbour's catalogue, saw "max: 20" and said no, although it had the offer. An AI that sees a limit obeys it, whatever stands next to it. So a shop with its own agent no longer shows the AI that limit. The page's code still knows it.
3. **It left out that the price was an offer.** It is now told to say so, and for how long it holds.

**What to know when showing it:** the free plan allows only so much text a minute. Leave about a minute between questions. "What about 55 kg?" took one call more than needed, and still worked.

**Tests afterwards, with the scripted AI:** 189 offline tests and 116 browser checks on the built files, and the judges' check.

### The same on the live site

**2026-12-29,** after the [sixteenth deploy](deploy.md), with the same AI, the same three questions and made-up buyer details. Each was asked once.

| Question | What happened |
|---|---|
| 30 kg | The same answer: Harbour ₹5,550, ₹450 below its list, held for 30 minutes |
| The order | Order HFK-5Z8R3NQE, ₹5,550, with the agent's offer. The shop has it as "received" |
| 55 kg | No price. The page's table gives the shop's own words. The AI shortened them to "Bulk-order limit below 55 kg", which the shop didn't say: it says only that it can't offer that amount today |

- The AI answered within seconds: 5 calls for the first question, 3 for the order and 8 for the last, with more than a minute between them. No message ran out of time.
- The browser contacted only the AI provider and our three shops. Harbour's agent was asked twice, for 30 kg and for 55 kg. The other two shops have no agent.
