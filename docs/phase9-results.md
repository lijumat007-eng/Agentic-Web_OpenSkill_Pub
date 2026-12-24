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
