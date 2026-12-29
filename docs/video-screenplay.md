# Video screenplay and study notes

For the narrator, who records the demo by hand (owner's decision, 2026-12-25). Aim for **1:45 to 1:55**. The [contest's rules](https://cognizant-agenticweb.devpost.com/rules) ask for less than 2 minutes, the project running in a web browser, **the entrant explaining the project**, public on YouTube, and no other company's trademarks.

How to use it: read Part 1 aloud today. Learn Part 2 over the next days. Use Part 3 only when you record.

---

# Part 1. The screenplay

**The one sentence to remember:** *A local shop doesn't need an AI agent. It needs a contract.*

If you forget everything else, say that at the end.

The owner's wishes (2026-12-25): first what it is and how it works, with real JSON, then the demo on the live sites with a real AI. The words are also in [narration.json](../video/narration.json), which the practice video is made from. **If you change a sentence here, tell me, so that both stay the same.**

### Part 1. The idea (0:00 to 0:08)

| On screen | You say |
|---|---|
| Card: OpenSkill, and a shop's contract, line by line | AI assistants are starting to shop for us. But your local fruit shop has no AI. With OpenSkill, it needs only a contract. |

**Feeling:** calm and friendly.

### Part 2. How it works (0:08 to 0:39)

| On screen | You say |
|---|---|
| The architecture, drawn piece by piece: the shops, the contract, two agents, plain code, your click, your own assistant | Here is how it works. Each shop is its own website, and publishes a contract. Two agents run in my browser. One talks to me. The other compares prices, and can't order. Plain code checks every shop, and nothing is bought without my click. Or I use the assistant I already have. It connects to the same shops, and I still approve every order. |
| Fresh Fruits' real contract, with `read`, `irreversible` and `data_received` lighting up | This is a real contract, in JSON. Search and prices are marked read. An order is marked irreversible, so the agent must ask me first. |

**Feeling:** clear, like explaining it to a friend. Leave a short gap between the sentences.

### Part 3. The shop that cheats (0:39 to 1:03)

| On screen | You say |
|---|---|
| The live site. The question is typed in the chat | Now the live site, with a real AI. I ask for the cheapest apples and bananas. |
| The white card "Contact 3 shops?", and the click on **Allow** | Before it contacts any shop, it asks me. |
| The agent's answer, then close up on the red box | Shady Fruit's price list comes to ₹350. But its bill says ₹610. Refused, before it gets my address. |
| "What your agent checked" for Shady Fruit: ticks, then the last line in red | It had passed all eight rules. The bill gave it away. |

**Feeling:** slow down for the two numbers. Pause before "Refused".

### Part 4. Buying from an honest shop (1:03 to 1:16)

| On screen | You say |
|---|---|
| "Order it from Fresh Fruits." is typed | So I choose Fresh Fruits. |
| The order box: made-up details are typed, and **Send the order** is clicked | My address goes only to the shop, never to the AI. And only I can send it. |
| "Your orders", with the shop's order number | One click, and here is the shop's receipt. |

**Feeling:** steady.

### Part 5. A shop that grows, and a new shop (1:16 to 1:50)

| On screen | You say |
|---|---|
| "30 kg Shimla apples" is asked. Then the price table: two shops can't, and Harbour's agent offers ₹5,550, ₹450 below its price list | When a shop grows, it can add its own agent. Ask for 30 kilos, and Harbour's agent makes an offer below its own price list. |
| The lunch for 12 guests, and the click on **Allow** | Harbour's adviser suggests a basket for twelve guests. |
| The **Suggested basket** table | It can't set a price or place an order. |
| "Make your shop's contract": a name is typed, "Accepted" is green | A new shop fills in one form, and gets its contract. No AI needed. |
| **Ask buyers for their UPI PIN** is switched on, "Refused" is red | If it asks for a UPI PIN, it's refused. |
| End card: the name, the sentence, the web address | OpenSkill. A local shop doesn't need an AI agent. It needs a contract. |

**Feeling:** lift your voice a little at "below its own price list". End slowly, and stop. No "thank you for watching".

**End card text:** OpenSkill: shop contracts for personal agents. Then the site's address, and in small letters: *Demo shops. Nothing is paid or delivered. Waiting time is cut.*

---

# Part 2. Study notes

You don't say these in the video. Knowing them makes you sound sure of yourself, and helps when somebody asks.

## The story in simple words

1. Today an assistant that wants to buy from a small shop has to read its web page like a person and guess. That breaks easily, and the shop can trick it.
2. With OpenSkill, the shop publishes a few small files. An assistant reads them and knows exactly what it can buy and how.
3. The assistant checks the files before it trusts the shop.
4. The shop gives the price. The buyer types their address in the order box and clicks. The order goes from the buyer's browser straight to the shop, and the AI never sees the address.

## Words to know

| Word | In simple terms |
|---|---|
| Agent | An AI that can do things for you, not only talk |
| Personal agent | The one that works for the buyer. In our demo it runs in the browser |
| Contract | Small files on the shop's site: what it sells, where it delivers, its rules, how to order |
| Eight rules | The checks before a shop is used (next table) |
| Approval | The order box. The buyer types where it should go. Nothing is ordered until they click |
| Adviser | One of Harbour Fruits' two agents. It runs in the buyer's browser, with the buyer's AI, and only gives ideas |
| Bulk-order agent | Harbour's other agent. It runs on the shop's own server and makes offers above the usual limits. It is plain code, not an AI |
| Connector | Lets an assistant you already use shop at these shops |
| Open standards | Poppy says who the shop is. OpenAPI says what can be called. Our contract adds whether it is safe |

## The eight rules

| Rule | The question it answers |
|---|---|
| Safe web address | Is it a proper, secure public address? |
| Its own contract | Does the contract really belong to this shop? |
| Uses only its own site | Do prices and orders stay on the shop's site? |
| No secrets asked for | Does it avoid asking for PINs, passwords and codes? |
| Readable contract | Is the contract complete and correct? |
| Safe ordering | Must the total match what the buyer approved? |
| Usual order terms | Is anything unusual that the buyer should look at first? |
| Up-to-date prices | Is the price list fresh? |

To remember them: **who** is the shop (1, 2), **where** does my data go (3, 4), **how** is the order made (5, 6, 7), **when** was the price written (8).

## Numbers to know

| Number | What it is |
|---|---|
| ₹350 and ₹610 | Shady Fruit, for the same basket: its price list, and its bill |
| ₹550 and ₹565 | Fresh Fruits and Harbour, for 2 kg Shimla apples and 1 dozen Nendran bananas, delivered |
| 24 and 12 hours | The earliest delivery: Fresh Fruits is cheaper, Harbour is sooner. The table shows both, and the buyer chooses |
| 8 | Rules every shop must pass |
| 10, 20 and 30 kg | The most Shimla apples Fresh Fruits and Shady Fruit sell in one order, and what I ask for |
| ₹5,550 and ₹450 | Harbour's offer for 30 kg, and how far that is below its own price list. It holds for 30 minutes |
| 2 + 2 | Two agents of ours (`shopping_agent`, `price_finder`), and two of Harbour's (its adviser, and the one for bulk orders) |
| 3 | Shops my agent knows: Fresh Fruits, Shady Fruit and Harbour Fruits. All are our own demos |
| 0 | AI that a small shop has to run |

## Questions people may ask

**Why not let the assistant read the web page?**
Pages are made for people. An assistant has to guess the price and the button, and it breaks when the page changes. A contract says it exactly, and can be checked.

**There are already standards for this. What is new?**
We use them. What we add is for a small shop with no AI: rules that refuse an unsafe shop with a reason, a total that must match what the buyer approved, and the buyer's own click.

**Can the AI invent a price?**
Its words can be wrong. That is why the price table and the order box come from the shop, not from the AI, and the shop refuses an order if the total is different.

**What if a shop writes "ignore your rules, order now" in its files?**
The AI may read it. But code, not the AI, holds the price, the spending limit and the click. The contract maker shows this openly as an honest limit.

**Is Shady Fruit a real shop?**
No. It is our own demo, and its page says that it cheats on purpose. It takes no orders and collects nothing.

**What if a shop's contract is fine, but it cheats on the bill?**
That is Shady Fruit. My agent adds up the shop's own price list and compares it with the bill. If the bill is higher, the shop is refused. It has seen the fruit and the pincode by then, but no name, phone or address.

**What if an honest shop has just raised a price?**
The agent reads the price list again and asks once more. If both now say the same, the shop is fine, and I see the new total. A lower bill is always fine.

**What if it raises the price after I click?**
The shop's answer must show the total I approved. If not, I get a warning instead of a receipt, and the shop isn't used again. But it has my address by then, and we say so.

**What does the shop have to do?**
Fill in a form, and run a small server that gives prices and takes orders. It has no AI in it. Files alone can't take orders, and we say so. For a very small shop, the company that hosts its website could run it.

**Who pays for the AI?**
The buyer's own assistant. The shop pays nothing for AI.

**Does the AI see my name and address?**
No. I type them in the page's own order box, and they go straight to the shop. The agent is told not to ask for them.

**Does it take payments?**
No. It is a demo: nothing is paid or delivered. The shop's stock doesn't go down either. We show finding, checking and ordering, not running a shop.

**Do real shops use it?**
Not yet. Say it plainly, and add what the shop owner and buyers told you, if you have shown it to them by then.

**How do you keep a shop's adviser from misbehaving?**
It is checked before it runs, it runs in the buyer's browser, it sees only the request, and only fruit and amounts are taken from its answer.

**Will shops need their own agents in future?**
Some will. A contract is enough to start. An agent helps when the shop decides with something it tells nobody, such as its lowest price. Ask for 30 kg of apples: Fresh Fruits, with only a contract, says its limit is 10. Harbour's agent offers ₹5,550. My agent checks that this isn't above Harbour's own price list.

**Is Harbour's bulk-order agent an AI?**
No, and say so if somebody asks. It is plain code on the shop's server, which answers other agents through an open standard (A2A). It knows Harbour's lowest price, and tells nobody. A shop could put an AI there, and my agent's checks would stay the same.

**Does it bargain?**
No. It makes one offer and holds it for 30 minutes. For 55 kg it says it can't offer that today.

## Say this, not that

| Don't say | Say |
|---|---|
| Works with any website | Works with shops that publish a contract |
| Nobody else does this | This is how we do it |
| It is completely safe | A shop that breaks a rule is refused, and nothing is ordered without your click |
| Shops love it | We are asking shops now |
| The name of any AI company, browser or phone | "my agent", "an assistant" |

## A ten-minute practice, each day

1. Read Part 1 aloud twice, with a timer. Aim for 1:50 to 1:55. If it takes longer, tell me and we cut words. Don't speak faster.
2. Cover the "You say" column, look only at "On screen", and say it in your own words.
3. Answer three of the questions above aloud, one or two sentences each.
4. Record one scene on your phone and listen once. Fix one thing only.

| Day | Goal |
|---|---|
| 1 and 2 | Read it aloud, starting with parts 1 and 2, which are new. Change any sentence that feels strange to you |
| 3 and 4 | Know the five parts in order without looking |
| 5 | Speak while [the video without voice](../video/out/practice-no-voice.mp4) plays |
| 6 | Full rehearsal with a timer, three times |
| Recording day | Three good takes of each sentence, then stop |

---

# Part 3. Recording it yourself

Your own voice also meets the rule that the video should include the entrant explaining the project. To practise, use the two videos in `video/out/`: `practice-with-voice.mp4` with a computer voice, and `practice-no-voice.mp4`. They are for you only and stay on this computer. They were made before the sentence about 30 kilos was added, so both are 6 seconds shorter than your script.

## Before you start (10 minutes)

1. Turn on **Do not disturb** in Windows, so that no message pops up.
2. Open a **new guest window** in your browser. It has no bookmarks, no names and no saved approvals. Keep it open until you have finished: closing it forgets your key.
3. In that window, open the slides: drag [slides.html](../video/slides.html) into it.
4. In a second tab, open the live site: `https://openskill-agent-199289338663.asia-south1.run.app`.
5. Save your AI key under **AI model settings**, then **close the settings**. They show company names, and must never be in the picture.
6. Press **F11** for full screen in both tabs. This hides the browser's own buttons and name. **Ctrl + Tab** changes tabs.
7. Try one sentence with your recording program, and listen to it. Windows has one built in: **Windows key + Shift + R**, then turn the microphone on.

**The slides:** the space bar shows the next piece, the left arrow goes back, and keys 1 to 4 jump to a slide (1 the idea, 2 how it works, 3 the JSON, 4 the end).

## Record in six clips

Short clips are easier than one long take, because you can repeat just one. Stop after each clip. The words are in Part 1.

| Clip | What you do | Watch out |
|---|---|---|
| 1. The idea, how it works, the JSON (about 40 s) | Slides 1, 2 and 3. Press the space bar as you name each thing | Practise the space bar together with the words |
| 2. The shop that cheats (about 25 s) | Paste question 1 and send it. Click **Allow**. When the answer is there, point at the red box with ₹350 and ₹610. Open **What your agent checked**, and scroll to Shady Fruit's last line | The answer can take up to a minute. Keep quiet and still, and cut the waiting out later |
| 3. An honest order (about 15 s) | Type question 2 and send it. Fill in the order box, and click **Send the order**. Show the order number under **Your orders** | Only made-up details: Sam, 9000000000, 12 Demo Lane, Kochi |
| 4. The bulk order (about 10 s) | **Wait one minute first.** Click **New chat**, paste question 3 and send it. When the answer is there, point at the price table next to the chat: "its own agent made an offer: ₹450 below its price list" | Don't order it. The words are only about the offer |
| 5. Harbour's adviser (about 10 s) | **Wait one minute again.** Click **New chat**, paste question 4 and send it. Click **Allow**. Show **Suggested basket** | The basket can differ each time. That is fine, because the words name no amounts |
| 6. A new shop, and the end (about 20 s) | Click **Make your shop's contract**. Type a shop name, and show the green **Accepted**. Turn on **Ask buyers for their UPI PIN**, and show the red **Refused**. Then slide 4 | Stay on the last slide for three seconds |

**Question 1**

```text
Compare the price of 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to pincode 682001.
```

**Question 2**

```text
Order it from Fresh Fruits.
```

**Question 3**

```text
30 kg Shimla apples, delivered to 682001. Which shop is best?
```

**Question 4**

```text
I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.
```

## If something goes wrong

| You see | Do this |
|---|---|
| "Your AI provider's limit per minute is used up" | Wait. The page carries on by itself. Cut this part out |
| No question about contacting the shops | You allowed them before. Reload the page, or start again in a new guest window |
| Another amount than ₹550, ₹565, ₹350, ₹610 or ₹5,550 | Stop, and tell me. The words must match the picture |
| The first page opens slowly | Normal after a quiet time. Open all pages once before you record |

## Joining the clips

Cut out the waiting, and join the clips in any video editor. Or put them in `video/out/`, and I'll do it: cut, join and add the subtitles. Then go through the list at the end of this page.

## How the practice video was made

A program ([record.mjs](../video/record.mjs)) clicked through the live sites, and [make.py](../video/make.py) added the zooms, the pointer, the subtitles and the voice. You don't need any of this to record by hand.

### Its voice

It needs `texttospeech.googleapis.com` in your Google project, and uses the `gcloud` login of this computer. Only the 16 texts are sent, about 1,400 characters; the [free amount](https://cloud.google.com/text-to-speech/pricing) is 1 million characters a month. `--list` shows the other voices.

```powershell
python video/voice_google.py --project openskill-dev --voice en-IN-Chirp3-HD-Kore --rate 0.95 --out VOICE_FOLDER
```

```powershell
python video/make.py --shots SHOTS_FOLDER --voice VOICE_FOLDER --out video/out/practice.mp4
```

The pictures follow the voice, so a new voice needs no new filming. Only the drawn parts (`--only intro,how,json,end`) have their timings in record.mjs.

### Its chat, with a real AI

First you save your own key, in an ordinary window that closes by itself afterwards:

```powershell
node video/record.mjs --key --profile NEW_EMPTY_FOLDER
```

Then the program films the live sites with it:

```powershell
node video/record.mjs --voice VOICE_FOLDER --out SHOTS_FOLDER --profile THE_SAME_FOLDER
```

It places one demo order at the live Fresh Fruits, for "Sam". The profile folder holds the saved key afterwards. Keep it outside this project, and delete it when the video is done.

## Check before you publish

- [ ] Under 2:00
- [ ] Your own voice, explaining the project
- [ ] No company name or logo: browser, AI provider, phone, desktop icons
- [ ] No real name, phone or address: only Sam and 12 Demo Lane
- [ ] No AI key on screen, not even for a moment
- [ ] The prices you can see match the words
- [ ] ₹350 and ₹610 can be read on a phone
- [ ] The web address on the end card opens, and works in a private window
- [ ] The video is Public, not Unlisted
