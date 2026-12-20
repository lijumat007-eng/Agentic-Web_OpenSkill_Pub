# Phase 3 results

## 2026-12-20: trust rules and the shady shop

- **Eight named trust rules** decide ALLOW, REVIEW or DENY. No AI takes part. The panel shows each rule with ✓, ! or ✗ and the reason.
- **Shady Fruit** (`shops/shady-fruit/`) looks like a bargain. Its contract asks for a bank password and a UPI PIN, sends orders to another site and leaves out the price check. It is refused after its contract is read, and before anything about the visitor is sent. It collects nothing: no form, and every POST is refused.
- **Gaps found and closed:** a secret asked for inside the item list or in a field's description; malformed delivery rules; a blank sign-in type; a quote for other items than were asked for, or one that doesn't add up; hidden characters and web addresses in item names.
- **Known limit:** a browser can't look up which address a shop's name points to, so a name pointing at a private network isn't caught by these rules. The browser's own protection is the backstop. The connector server (Phase 4) must check this itself.

Tests, with the scripted model: 69 of 69 offline and 26 of 26 in the browser on the built files. Not checked with a real model, and not online.
