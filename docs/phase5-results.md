# Phase 5 results

## 2026-12-22: the open standards, contract v0.2 and a neutral buyer

Built and tested on this computer, then deployed the same day ([details](deploy.md)). The neutral buyer gives the same three prices on the live shops.

- **Every shop now publishes** `/.well-known/poppy.json` (Poppy 1.0) and `/openapi.json` (OpenAPI 3.1), made from its contract. Shady Fruit has a `poppy.json` only. Written from the [Poppy 1.0 specification](https://personalagentprotocol.org/docs/1.0/spec), read on 2026-12-22.
- **Our agent reads `poppy.json` first.** It refuses a file for another domain, an address without HTTPS, and an API or contract on another website. Without the file it reads the contract directly.
- **Contract v0.2** ([description](contract-v0.2.md)): the largest order, whether group orders are welcome, and their daily cut-off. Fresh Fruits: ₹5,000 and 18:00. Harbour Fruits: ₹8,000 and 16:00. Nila Fruits stays on v0.1, to show that it still works.

**The neutral buyer** ([scripts/neutral-buyer.mjs](../scripts/neutral-buyer.mjs)) has no code, names or addresses from this project, and no AI. It starts from a shop's address and recognises a catalogue and a quote by their shape. For 2 kg Shimla apples and 1 dozen Nendran bananas to 682001, against the local shops:

| Shop | Total | Then |
|---|---|---|
| Fresh Fruits | ₹550 | Stops: ordering needs a person's yes |
| Harbour Fruits | ₹565 | Stops |
| Nila Fruits | ₹502 | Stops |

It asks instead of guessing when a name fits two items or the unit is wrong.

**Shady Fruit's `poppy.json` is perfect, and passes.** Only the contract gives the shop away. That is the reason for our contract: Poppy says who a shop is, not whether it is safe.

**Tests:** 105 of 105 offline (8 new); 51 of 51 in the browser with the scripted model, on the source files and again on the built files. A search plus an order uses 29,838 of 30,000 characters.

**Limits**
- We wrote the neutral buyer ourselves, so it shows that the files are enough, not that any public assistant works with our shops. No public assistant or checker has been tried.
- An outside agent can get a price, but orders are taken only from buyer sites the shop lists. The connector (Phase 5b) is the way in for other assistants.
- Each shop is asked for one more file, so the first contact takes slightly longer.
- Not tried with a real model yet.
