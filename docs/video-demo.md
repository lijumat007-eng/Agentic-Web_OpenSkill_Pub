# The 2-minute demo video

`video/out/openskill-demo.mp4`, made on 2026-12-30. It follows the README: first the thesis, then the agentic web, then what is built, then every workflow. The words are in [demo.json](../video/demo.json).

| Part | On screen | The voice says |
|---|---|---|
| **1. Our thesis** | Slide: a big store, a small shop, a contract | AI agents are starting to shop for us. A big store can build its own agent. A small local shop can't. Our thesis: it doesn't need one. It needs a contract. |
| **2. How it fits the agentic web** | Slide: the agentic web beside OpenSkill | In the agentic web, I choose my own agent, and it works with websites that others built. We ask: what if a website has no agent? |
| **3. What we built** | Fresh Fruits' real contract, then the drawing of how it works | So we built a contract, in JSON. It says what an agent may read, and that an order needs my click. On my side, two agents shop for me. Plain code checks every shop, and holds every order until I approve. |
| **4. The websites that are running** | The live first page and the four live shops | All of this is running now. My agent's page. Fresh Fruits, with only a contract. Harbour Fruits, which added its own agents. Nila Fruits. And Shady Fruit, which cheats on purpose. |
| **5a. Start on the web page** | The live chat with a real AI, the order box, the receipt | I can start on the web page. I ask for apples and bananas. It asks me before it contacts any shop. Then it compares them. I pick Fresh Fruits. My address goes only to the shop, never to the AI. And here is the shop's order number. |
| **5b. Start from my own assistant** | The live connector's answers, drawn simply. Then the live approval page | Or I start from the assistant I already use. Our connector gives it the same shops and prices. And I still approve on our own page. |
| **6. Other fruit, without AI** | The live page without AI: 5 kg mangoes and 1 kg grapes, ₹965 at Harbour Fruits | With no AI at all, this page does the same. Mangoes and grapes, this time from Harbour Fruits. |
| **7. The shop that cheats** | The live chat: the red message, and the checks | Now, Shady Fruit. Its price list comes to ₹350. But its bill says ₹610. Refused, before it gets my address. It had passed all eight rules. The bill gave it away. |
| **8. The other workflows** | 30 kilos, the adviser, adding Nila Fruits, the contract maker, the UPI PIN | For 30 kilos, Harbour's own agent offers less than its price list. Its adviser suggests a basket for twelve guests. I can add another shop by its address. It gets the same checks. And a new shop fills in one form to get its contract. If it asks for a UPI PIN, it's refused. |
| **End** | The sentence and the web address | OpenSkill. A local shop doesn't need an AI agent. It needs a contract. |

## What is real

- All pages are the live websites. The slides are drawn.
- The chat was filmed on 2026-12-25 with a real AI. Everything else was filmed on 2026-12-30.
- The connector scene shows real answers from the live connector, in a plain drawing. It shows no other company's app, because the contest doesn't allow other companies' trademarks in the video.
- Two demo orders were placed, one in the chat and one for the mangoes and grapes. Nothing is paid or delivered. The connector's order was not placed.
- The voice is Google's "Charon", an AI voice.

## Make it again

```powershell
python video/voice_google.py --project openskill-dev --voice en-IN-Chirp3-HD-Charon --script demo.json --trim --out VOICE_FOLDER
```

```powershell
node video/record.mjs --script demo.json --pause 0.55 --voice VOICE_FOLDER --out SHOTS_FOLDER --profile NEW_EMPTY_FOLDER
```

```powershell
python video/make.py --script demo.json --pause 0.55 --shots SHOTS_FOLDER --voice VOICE_FOLDER --out video/out/openskill-demo.mp4
```

The second command places one demo order. It doesn't film the chat scenes (`ask`, `allow`, `choose`, `order`, `receipt`, `refused`, `checked`, `basket`): those need an AI key, see the [screenplay](video-screenplay.md#how-the-practice-video-was-made).
