# Video screenplay

**The newest video is [the 2-minute demo](video-demo.md)**, with its own words. This page is for recording a shorter one by hand.

For the narrator, who records the demo by hand (owner's decision, 2026-12-25). Aim for **1:45 to 1:55**. The [contest's rules](https://cognizant-agenticweb.devpost.com/rules) ask for less than 2 minutes, the project running in a web browser, **the entrant explaining the project**, public on YouTube, and no other company's trademarks.

| You want | Open |
|---|---|
| The whole video on one page | [Summary](video-summary.md) |
| Words, clicks, copy buttons and a timer while you record | [helper.html](../video/helper.html), by double-click |
| The drawn pictures | [slides.html](../video/slides.html), by double-click |
| Answers for people who ask | [Study notes](video-study-notes.md) |

---

# Part 1. The screenplay

**The one sentence to remember:** *A local shop doesn't need an AI agent. It needs a contract.*

If you forget everything else, say that at the end.

First what it is and how it works, with real JSON, then the demo on the live sites with a real AI (the owner's wish, 2026-12-25). Shortened on 2026-12-29, because the old text was too fast to say calmly in 2 minutes. The times are estimates for about 140 words a minute. The words are also in [narration.json](../video/narration.json), which the practice video is made from. **If you change a sentence here, tell me, so that both stay the same.**

### Part 1. The idea (0:00 to 0:09)

| On screen | You say |
|---|---|
| Card: OpenSkill, and a shop's contract, line by line | AI assistants are starting to shop for us. But your local fruit shop has no AI. With OpenSkill, it needs only a contract. |

**Feeling:** calm and friendly.

### Part 2. How it works (0:09 to 0:42)

| On screen | You say |
|---|---|
| The architecture, drawn piece by piece: the shops, the contract, two agents, plain code, your click, your own assistant | Each shop is its own website, and publishes a contract. The shop needs no agent. Two agents run in my browser. One talks to me. The other compares prices, and can't order. Plain code checks every shop, and nothing is bought without my click. Or I connect my own assistant to the same shops. |
| Fresh Fruits' real contract, with `read`, `irreversible` and `data_received` lighting up | This is a real contract, in JSON. Search and prices are marked read. An order is marked irreversible, so the agent must ask me first. |

**Feeling:** clear, like explaining it to a friend. Leave a short gap between the sentences.

### Part 3. The shop that cheats (0:42 to 1:06)

| On screen | You say |
|---|---|
| The live site. The question is typed in the chat | Now the live site, with a real AI. I ask for the cheapest apples and bananas. |
| The white card "Contact 3 shops?", and the click on **Allow** | Before it contacts any shop, it asks me. |
| The agent's answer, then close up on the red box | Shady Fruit's price list comes to ₹350. But its bill says ₹610. Refused, before it gets my address. |
| "What your agent checked" for Shady Fruit: ticks, then the last line in red | It had passed all eight rules. The bill gave it away. |

**Feeling:** slow down for the two numbers. Pause before "Refused".

### Part 4. Buying from an honest shop (1:06 to 1:20)

| On screen | You say |
|---|---|
| "Order it from Fresh Fruits." is typed | So I choose Fresh Fruits. |
| The order box: made-up details are typed, and **Send the order** is clicked | My address goes only to the shop, never to the AI. And only I can send it. |
| "Your orders", with the shop's order number | One click, and here is the shop's receipt. |

**Feeling:** steady.

### Part 5. A shop that grows, and a new shop (1:20 to 1:50)

| On screen | You say |
|---|---|
| "30 kg Shimla apples" is asked. Then the price table: two shops can't, and Harbour's agent offers ₹5,550, ₹450 below its price list | When a shop grows, it can add its own agent. Ask for 30 kilos, and Harbour's agent makes an offer below its own price list. |
| *Only if you have time left:* the lunch for 12 guests, and the click on **Allow** | Harbour's adviser suggests a basket for twelve guests. |
| *Only if you have time left:* the **Suggested basket** table | It can't set a price or place an order. |
| "Make your shop's contract": a name is typed, "Accepted" is green | A new shop fills in one form, and gets its contract. No AI needed. |
| **Ask buyers for their UPI PIN** is switched on, "Refused" is red | If it asks for a UPI PIN, it's refused. |
| End card: the name, the sentence, the web address | OpenSkill. A local shop doesn't need an AI agent. It needs a contract. |

**Feeling:** lift your voice a little at "below its own price list". End slowly, and stop. No "thank you for watching".

**End card text:** OpenSkill: shop contracts for personal agents. Then the site's address, and in small letters: *Demo shops. Nothing is paid or delivered. Waiting time is cut.*

---

# Recording it yourself

Your own voice also meets the rule that the video should include the entrant explaining the project. To practise, use the two videos in `video/out/`: `practice-with-voice.mp4` with a computer voice, and `practice-no-voice.mp4`. They are for you only and stay on this computer. They have the older words, without the 30 kilos. Use them for the clicks and the speed, not for the text.

## Before you start (10 minutes)

1. Turn on **Do not disturb** in Windows, so that no message pops up.
2. Open a **new guest window** in your browser. It has no bookmarks, no names and no saved approvals. Keep it open until you have finished: closing it forgets your key.
3. In that window, open the slides: drag [slides.html](../video/slides.html) into it. Open [helper.html](../video/helper.html) in your **normal** browser window, on a second screen or beside it, and never record it.
4. In a second tab, open the live site: `https://openskill-agent-199289338663.asia-south1.run.app`.
5. Save your AI key under **AI model settings**, then **close the settings**. They show company names, and must never be in the picture.
6. Press **F11** for full screen in both tabs. This hides the browser's own buttons and name. **Ctrl + Tab** changes tabs.
7. Try one sentence with your recording program, and listen to it. Windows has one built in: **Windows key + Shift + R**, then turn the microphone on.

**The slides:** the space bar shows the next piece, the left arrow goes back, and keys 1 to 4 jump to a slide (1 the idea, 2 how it works, 3 the JSON, 4 the end).

## Record in five clips, or six

Short clips are easier than one long take, because you can repeat just one. Stop after each clip. The helper shows the words, the clicks and the questions for each clip.

| Clip | What you do | Watch out |
|---|---|---|
| 1. The idea, how it works, the JSON (about 40 s) | Slides 1, 2 and 3. Press the space bar as you name each thing | Practise the space bar together with the words |
| 2. The shop that cheats (about 25 s) | Paste question 1 and send it. Click **Allow**. When the answer is there, point at the red box with ₹350 and ₹610. Open **What your agent checked**, and scroll to Shady Fruit's last line | The answer can take up to a minute. Keep quiet and still, and cut the waiting out later |
| 3. An honest order (about 15 s) | Type question 2 and send it. Fill in the order box, and click **Send the order**. Show the order number under **Your orders** | Only made-up details: Sam, 9000000000, 12 Demo Lane, Kochi |
| 4. The bulk order (about 11 s) | **Wait one minute first.** Click **New chat**, paste question 3 and send it. When the answer is there, point at the price table next to the chat: "its own agent made an offer: ₹450 below its price list" | Don't order it. The words are only about the offer |
| Optional: Harbour's adviser (about 7 s) | Leave it out if the video is over 1:50 without it. **Wait one minute again.** Click **New chat**, paste question 4 and send it. Click **Allow**. Show **Suggested basket** | The basket can differ each time. That is fine, because the words name no amounts |
| 5. A new shop, and the end (about 17 s) | Click **Make your shop's contract**. Type a shop name, and show the green **Accepted**. Turn on **Ask buyers for their UPI PIN**, and show the red **Refused**. Then slide 4 | Stay on the last slide for three seconds |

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

**Question 4** (only for the optional clip)

```text
I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.
```

## If something goes wrong

| You see | Do this |
|---|---|
| "Your AI provider asks for a short wait" | Wait. The page carries on by itself. Cut this part out |
| "Your AI provider says that your allowance is used up" | The AI limit is reached for longer than a minute. Record clips 1 and 5, which need no AI, and do the others tomorrow |
| No question about contacting the shops | You allowed them before. Reload the page, or start again in a new guest window |
| Another amount than ₹550, ₹565, ₹350, ₹610 or ₹5,550 | Stop, and tell me. The words must match the picture |
| The first page opens slowly | Normal after a quiet time. Open all pages once before you record |

## Joining the clips

Cut out the waiting, and join the clips in any video editor. Or put them in `video/out/`, and I'll do it: cut, join and add the subtitles. Then go through the list at the end of this page.

## How the practice video was made

A program ([record.mjs](../video/record.mjs)) clicked through the live sites, and [make.py](../video/make.py) added the zooms, the pointer, the subtitles and the voice. You don't need any of this to record by hand.

`video/out/demo-male-voice.mp4` (2026-12-30) has the new words and a man's voice, Google's "Charon". Its chat scenes were filmed on 2026-12-25 on the live site with a real AI. The 30 kilos and the slides were filmed on 2026-12-30.

### Its voice

It needs `texttospeech.googleapis.com` in your Google project, and uses the `gcloud` login of this computer. Only the 16 texts are sent, about 1,400 characters; the [free amount](https://cloud.google.com/text-to-speech/pricing) is 1 million characters a month. `--list` shows the other voices.

```powershell
python video/voice_google.py --project openskill-dev --voice en-IN-Chirp3-HD-Charon --rate 0.95 --out VOICE_FOLDER
```

```powershell
python video/make.py --shots SHOTS_FOLDER --voice VOICE_FOLDER --out video/out/practice.mp4
```

The pictures follow the voice, so a new voice needs no new filming. Only the drawn parts (`--only intro,how,json,end`) have their timings in record.mjs. They fit the voice below, with the words of 2026-12-29.

### Its chat, with a real AI

First you save your own key, in an ordinary window that closes by itself afterwards:

```powershell
node video/record.mjs --key --profile NEW_EMPTY_FOLDER
```

Then the program films the live sites with it:

```powershell
node video/record.mjs --voice VOICE_FOLDER --out SHOTS_FOLDER --profile THE_SAME_FOLDER
```

With `--only bulk --bulk-without-ai` it films the 30 kilos on the page that needs no key.

The chat places one demo order at the live Fresh Fruits, for "Sam". The profile folder holds the saved key afterwards. Keep it outside this project, and delete it when the video is done.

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
