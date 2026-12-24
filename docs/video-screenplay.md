# Video screenplay and study notes

For the narrator. Target **1:50**; the contest limit is under 2 minutes. Public on YouTube, in your own voice, with no other company's name or logo on screen or in the words.

How to use it: read Part 1 aloud today. Learn Part 2 over the next days. Use Part 3 only when you record.

---

# Part 1. The screenplay

**The one sentence to remember:** *A local shop doesn't need an AI agent. It needs a contract.*

If you forget everything else, say that in scene 2 and at the end.

### Scene 1. The shop that cheats (0:00 to 0:22)

| On screen | You say |
|---|---|
| The chat. The question is typed and sent | I ask my shopping agent for the cheapest apples and bananas. |
| The white card "Contact 3 shops?". Click **Allow** | Before it contacts any shop, it asks me. |
| The red box under the prices, with ₹350 and ₹610. Stay 4 seconds | Shady Fruit has the lowest prices. Its price list comes to three hundred and fifty rupees. But its bill says six hundred and ten. Refused, before it gets my address. |

**Feeling:** start at once, with no greeting. Slow down for the two numbers. Pause before "Refused".

### Scene 2. The contract (0:22 to 0:52)

| On screen | You say |
|---|---|
| The shop front of Fresh Fruits, scrolling slowly | AI assistants are starting to shop for us. But your local fruit shop has no AI, and nobody there will build an agent. With OpenSkill, it doesn't need an agent. It needs a contract. |
| Click "Our shop contract" at the top of that page. Stay 3 seconds | The contract says what it sells, where it delivers, and how to order. |
| "What your agent checked", open at Shady Fruit: ticks all the way down, then the last line in red | My agent checks it against eight rules. Then it compares the bill with the price list. That is how it caught Shady Fruit. |

**Feeling:** calm and friendly. This is the heart of the video. Pause for a second before "It needs a contract."

### Scene 3. Buying from an honest shop (0:52 to 1:12)

| On screen | You say |
|---|---|
| The **Price comparison** table | So I choose Fresh Fruits. These prices come from the shops, not from the AI. |
| The order box, slowly from top to bottom. Type the name, phone and address there. Click **Send the order** | The agent prepares the order. My address goes only to the shop, never to the AI. And only I can send it. |
| The shop's order desk, with the new order | One click, and the shop has it. |

**Feeling:** steady. Stop talking for a moment when you click "Send".

### Scene 4. A shop that grows (1:12 to 1:30)

| On screen | You say |
|---|---|
| The question about a lunch for 12 guests. The permission card. Click **Allow** | A bigger shop can add its own agent. With my permission, Harbour's adviser runs in my browser. |
| The **Suggested basket** table | It suggests a basket for twelve guests, inside my budget. It can't set a price or place an order. Same rules, same click. |

**Feeling:** pleased. "Same rules, same click" is short and strong.

### Scene 5. Any shop can join (1:30 to 1:50)

| On screen | You say |
|---|---|
| The first page: click "Make your shop's contract" beside "Own a shop?". A name and a price are typed, "Accepted" is green | And a new shop? It fills in one form, and gets its contract. No AI needed. |
| Turn on **Ask buyers for their UPI PIN**. "Refused" is red | If it asks for a UPI PIN, it's refused, and told how to fix it. |
| End card: the name, the sentence, the web address | OpenSkill. A local shop doesn't need an AI agent. It needs a contract. |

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
| Adviser | Harbour Fruits' own agent. It only gives ideas |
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
| 2 + 1 | Two agents of ours (`shopping_agent`, `price_finder`), and Harbour's adviser on another site |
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

**How do you keep a shop's own agent from misbehaving?**
It is checked before it runs, it runs in the buyer's browser, it sees only the request, and only fruit and amounts are taken from its answer.

## Say this, not that

| Don't say | Say |
|---|---|
| Works with any website | Works with shops that publish a contract |
| Nobody else does this | This is how we do it |
| It is completely safe | A shop that breaks a rule is refused, and nothing is ordered without your click |
| Shops love it | We are asking shops now |
| The name of any AI company, browser or phone | "my agent", "an assistant" |

## A ten-minute practice, each day

1. Read Part 1 aloud twice, with a timer. Aim for 1:45 to 1:50. If it takes longer, tell me and we cut words. Don't speak faster.
2. Cover the "You say" column, look only at "On screen", and say it in your own words.
3. Answer three of the questions above aloud, one or two sentences each.
4. Record one scene on your phone and listen once. Fix one thing only.

| Day | Goal |
|---|---|
| 1 and 2 | Read it aloud, starting with scenes 1 and 2, which are new. Change any sentence that feels strange to you |
| 3 and 4 | Know the five scenes in order without looking |
| 5 | Speak while clicking through the real pages |
| 6 | Full rehearsal with a timer, three times |
| Recording day | Three good takes of each scene, then stop |

---

# Part 3. Recording

## Before you start

1. Record this computer's copy, not the online site, because the order desk in scene 3 is only here. In the project folder run `node scripts/dev.mjs --groq`, then open http://127.0.0.1:8084.
2. **Remove the added test shops** (Pushy and Sneaky): open "Shops your agent knows" and click **Remove** on each. Otherwise they are in the price table, and they are cheaper than Fresh Fruits.
3. **Keep the AI settings closed.** They show the names of AI companies.
4. **Scroll so "Price comparison" is at the top of the screen.** Then the chat, the prices and the red box are in one picture. On a full HD screen, zoom the page to 150%: they still fit, and the text can be read on a phone. Check every recording for the name of an AI company or model.
5. Press **F11** for full screen, so no browser logo, tabs or bookmarks are visible. Turn off notifications.
6. No spending limit set. Click **Clear this list** under "Your orders". Press **New chat** before each take.
7. Open the shop front (http://localhost:8090) and the order desk (http://localhost:8090/seller) in two other tabs.

## What to type

Copy these, so nothing goes wrong while recording.

**Scene 1**

```
Compare the price of 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to pincode 682001.
```

**Scene 3** (the same chat, straight after scene 1: don't press New chat)

```
Order it from Fresh Fruits.
```

Then, in the order box, not in the chat: Name **Sam**, Phone **9000000000**, Address **12 Demo Lane, Kochi**. The pincode is already there.

**Scene 4** (New chat first)

```
I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.
```

**Scene 5:** at the top of the first page, click "Make your shop's contract" beside "Own a shop?". This is the shop owner's side. Change the shop name and one price, then use the switch.

## How to record

- **Screen first, voice after.** Record the clicks in silence, scene by scene. Then record your voice while watching. It is much easier than doing both.
- **Wait a minute between questions.** The free AI has a limit per minute. If the countdown appears, let it finish and cut it out later.
- **Film scenes 1 and 3 in one go,** then the second half of scene 2 ("What your agent checked"). They use the same answer. Put them in order when you cut the video.
- Move the mouse slowly, and rest it for two seconds on what matters.
- Cut the waiting, but don't change an answer or a price. The end card says that waiting time is cut.
- Add subtitles. Many people watch without sound.

## Check before you publish

- [ ] Under 2:00, best 1:50
- [ ] No company name or logo: browser, AI provider, phone, desktop icons
- [ ] No real name, phone or address: only Sam and 12 Demo Lane
- [ ] No AI key on screen, not even for a moment
- [ ] The prices you can see match the words
- [ ] ₹350 and ₹610 can be read on a phone in scene 1
- [ ] The web address on the end card opens, and works in a private window
- [ ] The video is Public, not Unlisted
