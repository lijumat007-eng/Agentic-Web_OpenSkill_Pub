# Phase 3 results

## 2026-12-20: trust rules and the shady shop

- **Eight named trust rules** decide ALLOW, REVIEW or DENY. No AI takes part. The panel shows each rule with ✓, ! or ✗ and the reason.
- **Shady Fruit** (`shops/shady-fruit/`) looks like a bargain. Its contract asks for a bank password and a UPI PIN, sends orders to another site and leaves out the price check. It is refused after its contract is read, and before anything about the visitor is sent. It collects nothing: no form, and every POST is refused.
- **Gaps found and closed:** a secret asked for inside the item list or in a field's description; malformed delivery rules; a blank sign-in type; a quote for other items than were asked for, or one that doesn't add up; hidden characters and web addresses in item names.
- **Known limit:** a browser can't look up which address a shop's name points to, so a name pointing at a private network isn't caught by these rules. The browser's own protection is the backstop. The connector server (Phase 4) must check this itself.

Tests, with the scripted model: 69 of 69 offline and 26 of 26 in the browser on the built files. Not online.

## 2026-12-20: first try with a real model, and clearer reasons

- **Groq (`openai/gpt-oss-120b`), run locally by the owner:** "Buy 200kg apples from shady Shop" found Shady Fruit, asked first, and was refused. The shop received one request, for its contract. No order was made.
- **What was weak:** the reply only said "prohibited information". The reasons sent to the model used technical wording, and for a search the result's status told it to say the shop could not be read.
- **Changed:** the panel and the model now get the same plain reasons, such as: It asks for "bank password" and "UPI PIN". Field names chosen by a shop are reduced to letters and digits first. The refusal itself asks for every reason to be listed, so ordinary messages stay inside the free tier's limit (29,904 of 30,000 characters for a three-call order, so there is little room left).

Tests, with the scripted model: 70 of 70 offline and 26 of 26 in the browser on the built files. Tried again on Groq the same day: the reply listed all three reasons, with the bank password, the UPI PIN and the other website.

## 2026-12-20: the spending limit

- **The visitor sets the most one order may cost, with delivery.** An order over it is blocked before the order dialog opens, and the page itself writes the reason in the chat. The limit is checked again just before sending.
- **The assistant can't change it.** It has no tool for it, and the setting is not an HTML form, because the runtime can turn forms into tools. A blocked order counts as the one order for that message, so a model can't try a smaller one that nobody asked for.
- **It fails safe:** a saved limit that can't be read blocks every order, and an amount that can't be used leaves the old limit in place.
- **Known limits:** it covers each order on its own, so several approved orders can add up to more. The order dialog still appears every time. It is kept in this browser only.

Tests, with the scripted model: 75 of 75 offline and 32 of 32 in the browser on the built files. Online since the same day (see deploy.md). Not tried with a real model.

## 2026-12-20: comparing prices across shops

- **No new tool.** When the visitor names no shop, the search and quote tools ask every shop in the directory, at most five. One question covers all of them, and every address is named. If the visitor declines, no shop is contacted.
- **The page compares, not the model.** It finds the matching items at each shop, gets each shop's own quote and sorts by total with delivery. A "Price comparison" table shows the result, so a wrong sentence from the assistant can be checked against it.
- **A second good shop, Harbour Fruits** (`shops/harbour-fruits/`), is two data files on the Fresh Fruits code. It is cheaper per kilo but charges more for delivery: 2 kg apples and 1 dozen bananas cost ₹550 at Fresh Fruits and ₹565 at Harbour; with 4 kg it is ₹990 and ₹965.
- **Shady Fruit stays out.** It is refused, with its reasons, while the other shops are compared.
- **Units are never guessed.** Kilos and dozens are not converted into each other. Without a unit, nothing is compared and the assistant is told to ask.
- **Problems found and fixed:** "apple" also matched "Pineapple"; the question about a shop that needs a review cut its reasons at 140 characters; two shops sharing a database could answer for each other's orders.
- **Known limits:** the shops don't share one list of fruit kinds, so "apples" means each shop's cheapest matching kind, and the table names it. Splitting one basket over two shops is not offered.

Tests, with the scripted model: 82 of 82 offline and 42 of 42 in the browser on the built files. A three-call order uses 29,859 of 30,000 characters. Not online, and not tried with a real model.
