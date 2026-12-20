# Which assistants accept our own connector?

*Checked 2026-12-20 by reading public help pages. Nothing was tried in an account. These features change often, so check again before building (Phase 4).*

| Assistant | Can an ordinary user add one? | Ordering allowed? | Server without sign-in? |
|---|---|---|---|
| **Claude** (web, desktop; then also usable on mobile) | Yes, every plan. Free is limited to one | Yes | Yes, "No sign-in" is an option |
| **Gemini app** | Official page: adults **in the US**, personal account, English, added on the web | Yes, after a manual confirmation | Not stated |
| **ChatGPT** | Help page names Business, Enterprise and Edu only. The developer page gives no plan limit, so personal plans are **unconfirmed** | Yes, with confirmation | Yes |
| **Gemini CLI** | Through a settings file, not by pasting a link. Its site says Antigravity CLI replaced it for free users on 2026-06-18 | Yes, with confirmation | Implied, not stated |

- Claude and ChatGPT need a public HTTPS address (Claude: port 443). Google's page doesn't say, but setup takes a server URL.
- Claude Desktop can also run a server on the same computer through its settings file, so a first test needs no deployment.
- Not confirmed from official pages: Microsoft Copilot's consumer app, Perplexity, Mistral.
- Third-party guides disagree with Google about the Gemini app: one reports it working outside the US on a paid plan.

**For us:** build for Claude first. The server is the same for all of them, so the others can follow. Our order still needs the visitor's click on our own page, whatever the assistant asks.

Sources: [Claude help](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Gemini Apps help](https://support.google.com/gemini/answer/17209137), [OpenAI help](https://help.openai.com/en/articles/12584461), [OpenAI developer mode](https://developers.openai.com/api/docs/guides/developer-mode.md), [Gemini CLI docs](https://www.geminicli.com/docs/tools/mcp-server), [third-party Gemini guide](https://stas.run/en/guides/gemini-custom-mcp-connector).
