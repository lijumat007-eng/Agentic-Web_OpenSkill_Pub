# Putting OpenSkill online (Google Cloud)

Status: prepared and tested on this computer. **First deployed 2026-12-20:** [assistant](https://openskill-agent-199289338663.asia-south1.run.app/) and [shop](https://fresh-fruits-199289338663.asia-south1.run.app/), both public. Every step marked 🌐 changes something at Google and needs the owner's OK.

## What runs where

| Part | Where | Holds |
|---|---|---|
| Agent site (`dist/site`) | Cloud Run service `openskill-agent` | Public files only. No AI key, chats or orders |
| Fresh Fruits shop (`dist/shop`) | Cloud Run service `fresh-fruits` | Contract, catalogue, quotes, orders |
| Connector (`dist/connector`) | Cloud Run service `openskill-connector`, account `connector-runner` | Our shop rules and the shop list. No AI key |
| Approval links | Firestore, collection `approval_links` | Shop, fruit, pincode, total and the decision, for a day. **No name, phone or address** |
| Orders, and the offers of Harbour's own agent | Firestore, collection `shop_records` | Order or offer number, items, total and status for 2 days. **No name, phone or address** |

The two services have different addresses, so the browser treats the shop as a separate website, as a real shop would be.

**Built-in limits:** one instance per service; 120 requests a minute and 10 orders a minute per visitor; 60 orders a minute in total; 20 KB per request. Only our site's page may order from a browser. A script can fake that check, so the limits are what stop junk orders.

## Before every deploy

```powershell
node --test tests/
```

```powershell
node scripts/dev.mjs --built
```

Then open http://dev.localhost:8080 and run `(await import("/__dev/e2e.js")).runAll()` in the browser console. This uses the same files and servers as the real deploy.

## Google services used

| Service | API to turn on | Why | Used |
|---|---|---|---|
| Cloud Run | `run.googleapis.com` | Runs the site and the shop | Always |
| Firestore | `firestore.googleapis.com` | Keeps demo orders for 2 days. The only Google API our own code calls | When someone orders or checks an order |
| Cloud Build | `cloudbuild.googleapis.com` | Packs our files into a container | Only while deploying |
| Artifact Registry | `artifactregistry.googleapis.com` | Stores the packed containers | Deploys and service starts |
| IAM | `iam.googleapis.com` | One limited identity per service | Setup |
| Resource Manager | `cloudresourcemanager.googleapis.com` | Sets what each identity may do | Setup |
| Text-to-Speech | `texttospeech.googleapis.com` | Speaks the video's narration. Not used by the sites | Only while making the video. Turned on 2026-12-25 |

Google also uses **Cloud Storage** (a bucket for the uploaded source) and **Cloud Logging** (request and error logs, which include visitors' IP addresses) as part of these.

**Not used by this deploy:** the Gemini API, Vertex AI, Secret Manager, Cloud SQL, virtual machines, load balancers, Firebase. The visitor's browser calls the AI provider directly with the visitor's own key. A chat paid for by us would have needed the Gemini API and Secret Manager; the owner dropped that idea on 2026-12-24. The Phase 4 connector needs nothing new.

## First-time setup

The project already exists. **Read-only check, 2026-12-19:** the id is `openskill-dev`, billing is on, it belongs to the owner's own organization, the owner is the only person with access, and none of the organization rules checked block a public service. None of the six services in the table was on yet. Name the project in every command: the computer's default `gcloud` project belongs to something else.

**Done 2026-12-20 and read back:** the six services; the `(default)` database (Standard, Native, `asia-south1`, free tier); the auto-delete rule on `shop_records` / `expires_at` (was still being created); `shop-runner`, `site-runner` and `builder` with only the roles below and no downloadable keys. A read of the database without a login is refused (403). Steps 1 to 5 don't need repeating; the two variables below are still needed to deploy.

```powershell
$P = "openskill-dev"; $R = "asia-south1"
```

```powershell
gcloud auth list
```

1. 🌐 Read only: confirm the project id, that billing is on, and which services are already on.

```powershell
gcloud projects describe $P
```

```powershell
gcloud billing projects describe $P
```

```powershell
gcloud services list --enabled --project $P
```

2. 🌐 Turn on the services in the table. A budget alert only sends email. It does not stop spending.

```powershell
gcloud services enable run.googleapis.com firestore.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iam.googleapis.com cloudresourcemanager.googleapis.com --project $P
```

3. 🌐 Create the database, with automatic deletion of old orders. **Its location can't be changed later.**

```powershell
gcloud firestore databases create --location $R --type firestore-native --project $P
```

```powershell
gcloud firestore fields ttls update expires_at --collection-group shop_records --enable-ttl --async --project $P
```

4. 🌐 Give each service its own identity. The shop may only use the database, and the site may use nothing.

```powershell
gcloud iam service-accounts create shop-runner --project $P
```

```powershell
gcloud iam service-accounts create site-runner --project $P
```

```powershell
gcloud projects add-iam-policy-binding $P --member "serviceAccount:shop-runner@$P.iam.gserviceaccount.com" --role roles/datastore.user --condition None
```

5. 🌐 Give the build step its own identity too. This organization turns off Google's automatic permissions for default identities.

```powershell
gcloud iam service-accounts create builder --project $P
```

```powershell
gcloud projects add-iam-policy-binding $P --member "serviceAccount:builder@$P.iam.gserviceaccount.com" --role roles/run.builder --condition None
```

## Deploy

Cloud Run addresses are known in advance, so the site and the shop can be told about each other before they exist.

```powershell
$N = gcloud projects describe $P --format "value(projectNumber)"
```

```powershell
$SHOP = "https://fresh-fruits-$N.$R.run.app"; $SITE = "https://openskill-agent-$N.$R.run.app"
```

```powershell
node scripts/build.mjs --shop $SHOP
```

To include Harbour Fruits, the second shop, add `--harbour https://harbour-fruits-$N.$R.run.app`. That also builds `dist/harbour`, which is deployed like the shop below, as service `harbour-fruits` with its own address as `PUBLIC_ORIGIN`. Done 2026-12-20.

Nila Fruits works the same way with `--nila https://nila-fruits-$N.$R.run.app`, `dist/nila` and service `nila-fruits`. It is never listed as a shop: the page only offers its address as an example under "For shop owners: test your shop". 

Shady Fruit, the shop whose bill is higher than its price list, is built with `--shady https://shady-fruit-$N.$R.run.app` into `dist/shady`, for a service `shady-fruit`. It takes no orders and keeps nothing, so it needs only `PUBLIC_ORIGIN` and `CALLERS`, no database, and an account without any permissions. Online since 2026-12-25, with the account `site-runner`. Nosy Fruit has no build on purpose: a public page asking for a bank password could be reported as a scam.

Since 2026-12-20 each shop's records carry its order prefix. After the next deploy of `fresh-fruits`, demo orders placed before it can no longer be looked up.

🌐 The shop, then the site. These make both public:

```powershell
gcloud run deploy fresh-fruits --source dist/shop --region $R --project $P --service-account "shop-runner@$P.iam.gserviceaccount.com" --set-env-vars "PUBLIC_ORIGIN=$SHOP,CALLERS=$SITE,FIRESTORE_PROJECT=$P" --build-service-account "projects/$P/serviceAccounts/builder@$P.iam.gserviceaccount.com" --max-instances 1 --allow-unauthenticated
```

```powershell
gcloud run deploy openskill-agent --source dist/site --region $R --project $P --service-account "site-runner@$P.iam.gserviceaccount.com" --build-service-account "projects/$P/serviceAccounts/builder@$P.iam.gserviceaccount.com" --max-instances 1 --allow-unauthenticated
```

## Check after deploying

1. `$SHOP/.well-known/openskill-shop.json` shows the shop's own address and `$SITE` as the only caller.
2. The Dec 22 checkpoint question works on `$SITE`.
3. One demo order works. Its Firestore record has no name, phone or address.
4. The contest's partner check passes on `$SITE/personal_shopper`.

## Take it offline

```powershell
gcloud run services delete fresh-fruits --region $R --project $P
```

```powershell
gcloud run services delete openskill-agent --region $R --project $P
```

## Checked online, 2026-12-20

- The contract names the shop's own address and only our site as a caller. An order from another website gets 403.
- One made-up order went through the live page's consent card, checks and order box: placed once, status `received`, and a second send without approval was refused.
- The stored record has no name, phone, address or pincode, and an expiry 2 days ahead.
- `/seller` (the order desk) is 404 online. So are server files and test tools.
- The contest's partner check passes on `/personal_shopper`.

**Third deploy of the assistant, 2026-12-20** (revision `openskill-agent-00003-d5t`; the shop was not redeployed): the eight named trust rules, exact refusal reasons and the spending limit. All 59 live files match the build. On the live page, without an AI: the shop passed all eight rules, a ₹550 order was blocked by a ₹500 limit, and with a ₹600 limit the order box opened and was declined. No order was placed. The partner check passes. Shady Fruit is not online.

## Not checked yet

- The real AI on the public page, so also the Dec 22 checkpoint question. The owner enters their own key.
- **"Connect with Otari"** did not work on the hosted page: the page's address allowlist left Otari out. The button comes from the contest runtime. *Fixed 2026-12-29 and online since the seventeenth deploy: Otari's three addresses are allowed, and a test compares the list with every provider the settings offer. Nobody has tried a real Otari sign-in yet.*
- Cloud Run's own request log records visitors' IP addresses. Say so on the site's privacy note.

**Fourth deploy of the assistant, 2026-12-20** (revision `openskill-agent-00004-g68`), with two new public shops: [Harbour Fruits](https://harbour-fruits-199289338663.asia-south1.run.app) (`harbour-fruits-00001-cvc`), in the directory, and [Nila Fruits](https://nila-fruits-199289338663.asia-south1.run.app) (`nila-fruits-00001-dwp`), only offered as an example to add. Both use `shop-runner`, the same Firestore database and at most 1 instance. Fresh Fruits was not redeployed. Checked live, without any AI:

- All 60 site files match the build; private files give 404; the partner check passes.
- All three shops pass the trust rules, refuse orders from another site (403) and can read their order store.
- The comparison gives ₹550 and ₹565 for 2 kg apples and 1 dozen Nendran bananas, and ₹990 and ₹965 for 4 kg (Fresh Fruits, Harbour Fruits).
- Nila Fruits is blocked until a visitor adds it, works for that visitor, and is blocked again when removed. `https://*.com`, a local address and an `http://` address are never unblocked.
- No order was placed. Not tried online with a real model.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00003-d5t=100 --region asia-south1 --project openskill-dev`, and delete the two shop services.

**Fifth deploy of the assistant, 2026-12-21** (revision `openskill-agent-00005-v8z`): Phase 4, the contest runtime at `588a6b1` and the second agent, `price_finder`. The shops were not redeployed. Built with the live shop addresses; no key found in the files. Checked live:

- The network file names `price_finder`, the runtime reads `588a6b1`, and the service still runs at most 1 instance.
- The judges' check, without a key, passes with no FAIL or WARN and counts 2 agents. Its own questions never reach `price_finder`.
- Both agents were tried with Groq on this computer the same day ([results](phase4-results.md)), not yet online.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00004-g68=100 --region asia-south1 --project openskill-dev`.

**Sixth deploy of the assistant, 2026-12-21** (revision `openskill-agent-00006-6wf`): the contact dialog also names shops the visitor already allowed ("Also used: Nila Fruits, which you already allowed."), after the owner's live test made an added shop look left out of a search. The shops were not redeployed. No key in the files; the live `site.js` has the change; the judges' check passes with no FAIL or WARN. Tests before deploying: 97/97 offline, 51/51 in the browser.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00005-v8z=100 --region asia-south1 --project openskill-dev`.

**Seventh deploy, all four services, 2026-12-22** (Phase 5): `fresh-fruits-00002-v9z`, `harbour-fruits-00002-lbv`, `nila-fruits-00002-fsz`, then `openskill-agent-00007-ltg`. Same settings as before; no key in the files. The shops now publish `poppy.json` and `openapi.json`, and Fresh Fruits and Harbour Fruits are on contract v0.2. Checked live, without any AI:

- The neutral buyer gets ₹550, ₹565 and ₹502 from the three shops' addresses alone, and stops before ordering.
- All three shops pass the trust rules, refuse an order from another site (403) and can read their order store.
- All 60 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN.
- No order was placed.

To go back, for each service: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `openskill-agent-00006-6wf`, `fresh-fruits-00001-99k`, `harbour-fruits-00001-cvc` or `nila-fruits-00001-dwp`.

**Eighth deploy, 2026-12-23** (Phase 6): the connector, `openskill-connector-00001-sw5`, new; and the assistant, `openskill-agent-00008-vnw`, with the approval page and the page without AI. The shops were not redeployed.

Set up once, with the owner's OK:

```powershell
gcloud iam service-accounts create connector-runner --project $P
```

```powershell
gcloud projects add-iam-policy-binding $P --member "serviceAccount:connector-runner@$P.iam.gserviceaccount.com" --role roles/datastore.user --condition None
```

```powershell
gcloud firestore fields ttls update expires_at --collection-group approval_links --enable-ttl --async --project $P
```

The role covers the whole database, so this account could also read the shops' order records. The code doesn't, and they hold no personal details.

Build and deploy, after adding `--connector https://openskill-connector-$N.$R.run.app` and the shops' addresses to the build command. The assistant is deployed as before:

```powershell
gcloud run deploy openskill-connector --source dist/connector --region $R --project $P --service-account "connector-runner@$P.iam.gserviceaccount.com" --set-env-vars "PAGE_ORIGIN=$SITE,FIRESTORE_PROJECT=$P" --build-service-account "projects/$P/serviceAccounts/builder@$P.iam.gserviceaccount.com" --max-instances 1 --allow-unauthenticated
```

Before: 128 offline tests, the 51 earlier browser tests, the 12 for the page without AI, one approved order and the judges' check, all on the built files. Checked live:

- All 67 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. All five services run at most 1 instance.
- The connector gives ₹550 and ₹565 for the usual basket, answers protocol 2025-11-25 too, and refuses other websites (403).
- One link was opened on the live page and declined: the connector then reported "declined". So links are stored and read in the real database.
- The link to the page without AI fills in the basket, and that page shows the same two totals.
- No errors in the logs. **No order was placed.** The auto-delete rule on `approval_links` became active within the hour.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00007-ltg=100 --region asia-south1 --project openskill-dev`. To turn the connector off: `gcloud run services delete openskill-connector --region asia-south1 --project openskill-dev`.

**Ninth deploy, 2026-12-23** (Phase 6b): `openskill-agent-00009-bnl` and `openskill-connector-00002-tk2`, with [more for less](buy-page.md#more-for-less) and "Finish without AI". Same settings as before; the shops were not redeployed. Before: 134 offline tests, 65 browser tests and the judges' check, all on the final code. Checked live, without any AI:

- All 67 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. Both services run at most 1 instance.
- For 4.5 kg of Shimla apples (₹1,030), the connector, the assistant's price table and the page without AI all say that 5 kg costs ₹30 less. On the page without AI, "Use 5 kg instead" gives ₹1,000 at Fresh Fruits and ₹1,090 at Harbour Fruits.
- "Finish without AI" links to the same basket. The connector still gives ₹550 and ₹565 for the usual basket and refuses other websites (403).
- No errors in the logs, only a missing tab icon. **No order was placed.** Not tried online with a real model.

To go back: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `openskill-agent-00008-vnw` or `openskill-connector-00001-sw5`.

**Tenth deploy, 2026-12-24** (Phase 7): `harbour-fruits-00003-8tc`, with [its own adviser](contract-v0.2.md#the-shops-adviser-adviser), then `openskill-agent-00010-2pj`, which can ask it. Same settings as before. Fresh Fruits, Nila Fruits and the connector were not redeployed. The two shops with bad advisers have no build and are not online.

Before: 149 offline tests, and on the final built files the 32 main browser tests, the 9 for advice and the judges' check. The connector that was already live accepts Harbour's new contract. Checked live, without any AI:

- All 69 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. It also saw the page ask before contacting `shop_adviser`, and send nothing after a no. All five services run at most 1 instance.
- Harbour's adviser passes our checks, both online and from the live page. A sample basket put in by hand got the shop's own quote, ₹599, in the "Suggested basket" table.
- Harbour still gives ₹565 for the usual basket, refuses an order from another site (403) and can read its order store. The connector still lists it as passed.
- No errors in the logs, only our own probes and the missing tab icon. **No order was placed.** The adviser has not been tried online with a real model.

To go back: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `openskill-agent-00009-bnl` or `harbour-fruits-00002-lbv`.

**Eleventh deploy, 2026-12-24** (Phase 8): `openskill-agent-00011-vjp`, with [the contract maker](contract-maker.md) at `/make.html`, and a price table that says when shops were left out. Same settings as before. The shops and the connector were not redeployed.

Before: 157 offline tests, and on the final built files 32 main browser tests, 12 for comparing, 14 for the contract maker and the judges' check. Checked live, without any AI:

- All 73 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. At most 1 instance.
- The contract maker accepts the example shop, refuses four of the five tricks with a reason and a fix, and accepts the steering words as an honest limit. The browser lets the page contact nothing.
- The page without AI still gives ₹550 and ₹565 for the usual basket.
- **No order was placed.** The contract maker was tried with a real AI on this computer, not on the live site.

**Known limit:** the page's steps for opening a shop need this project, and its repository is private until Phase 9. Until then a visitor can make, check, break and save a contract, but not run the shop.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00010-2pj=100 --region asia-south1 --project openskill-dev`.

**Twelfth deploy, 2026-12-24** (Phase 9): `openskill-agent-00012-vkj`, with the clearer first page, the phone layout, what to do without a key, and the tab icon. Same settings as before. The shops and the connector were not redeployed.

Before: 147 offline tests (10 fewer, removed with the unused Buy Together code), and on the final built files 86 browser tests and the judges' check. `runAgents` needs a freshly loaded page: after another suite its first test finds the shops already allowed and fails. Checked live, without any AI:

- All 74 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. At most 1 instance.
- At phone width no page scrolls sideways, and the chat no longer covers the panel below it.
- The page without AI still gives ₹550 and ₹565 for the usual basket. The contract maker refuses the same four tricks and accepts the steering words, as before.
- No errors in the logs, only our own probes. **No order was placed.** Not tried on a real phone.

To go back: `gcloud run services update-traffic openskill-agent --to-revisions openskill-agent-00011-vjp=100 --region asia-south1 --project openskill-dev`.

**Thirteenth deploy, the assistant and all three shops, 2026-12-24** (Phase 9): `openskill-agent-00013-7qv`, `fresh-fruits-00003-d5b`, `harbour-fruits-00004-sjh`, `nila-fruits-00003-sf2`. The first page is now the buyer's, with a separate side for shop owners. Each shop's page shows its contract in plain words. Words in other scripts, such as Malayalam, no longer reach a shop's adviser, because our check can't look for names in them. The agent's instructions are shorter. Same settings as before. The connector uses none of the changed files and was not redeployed.

Before: 149 offline tests, all 98 browser checks and the judges' check, on the final code. Checked live, without any AI:

- All 74 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. At most 1 instance each.
- All three shops show the contract section and its three files, name the assistant's site as the only caller, refuse an order from another site (403) and can read their order store. The order desk is not online.
- The page without AI still gives ₹550 and ₹565 for the usual basket. The contract maker refuses the same four tricks and accepts the steering words, as before. The connector still lists both shops as passed.
- No errors in the logs, only our own probes. **No order was placed.** The shorter instructions have not been tried with a real AI, here or online.

To go back: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `openskill-agent-00012-vkj`, `fresh-fruits-00002-v9z`, `harbour-fruits-00003-8tc` or `nila-fruits-00002-fsz`.

**Fourteenth deploy, all services, 2026-12-25** (Phase 9): `openskill-agent-00014-7c8`, `fresh-fruits-00004-4qc`, `harbour-fruits-00005-kjb`, `nila-fruits-00004-nmd`, `openskill-connector-00003-k42`, and the new `shady-fruit-00001-s6q`. With the ten fixes from the full review, the check of a bill against the shop's own price list, and our own look. Shady Fruit runs without a database, under `site-runner`, which has no permissions. The other settings are unchanged.

Before: 169 offline tests, and the judges' check on the built files. Of the 107 browser checks, 90 ran on the final code. The other 17 (remembered orders, the contract maker, a shop made with it) passed the same day, before a last change that only made two amounts larger and shortened a label. Checked live, without any AI:

- All 75 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN. At most 1 instance each.
- The chat page and the page without AI both give ₹550 and ₹565 for the usual basket, and refuse Shady Fruit: list ₹350, bill ₹610. So does the connector.
- All four shops show their files and refuse an order from another site (403). The three with an order store can read it. Shady Fruit says on its page that it cheats on purpose.
- The contract maker refuses the same four tricks and accepts the steering words, as before.
- No errors in the logs, only our own probes. **No order was placed.** The new look has not been tried with a real AI, here or online.

`find_shops` in the connector still says that Shady Fruit passed: its contract is fine, and the bill is only seen when prices are asked for.

To go back: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `openskill-agent-00013-7qv`, `fresh-fruits-00003-d5b`, `harbour-fruits-00004-sjh`, `nila-fruits-00003-sf2` or `openskill-connector-00002-tk2`. The old assistant doesn't list Shady Fruit.

**Fifteenth deploy, only the assistant, 2026-12-26** (Phase 9): `openskill-agent-00015-2w7`. The first page now gives the connector's address to a buyer who already has an assistant. Three files changed: `index.html`, `site.js`, `lifecycle/bind.js`. The connector uses `bind.js` too, but the new line only reads the connector's own address for the page, so it was not redeployed. Same settings as before, at most 1 instance.

Before: 169 offline tests, all 107 browser checks and one new one for the line, and the judges' check on the built files. Checked live, without any AI:

- All 75 site files match the build; private files give 404; the judges' check gives 26 PASS, no FAIL and no WARN.
- The line shows the connector's address, on a desktop and at phone width. The connector answers there with its five tools.
- The page without AI and the connector both give ₹550 and ₹565 for the usual basket, and refuse Shady Fruit: list ₹350, bill ₹610.
- No errors in the logs, only our own probes. **No order was placed.**

To go back: the command above, with `openskill-agent-00014-7c8`.

**Sixteenth deploy, the assistant, the connector and the three shops, 2026-12-29** (Phase 9): `openskill-agent-00016-7dl`, `openskill-connector-00004-l4q`, `fresh-fruits-00005-kk4`, `harbour-fruits-00006-hfx`, `nila-fruits-00005-xw6`. Harbour Fruits has [its own agent for bulk orders](architecture.md#when-a-shop-has-its-own-agent). It is part of the shop, not a new service. Its offers are kept with the orders in Firestore and go after 2 days, without anything about the buyer. The site and the connector went first, then the shops. Same settings as before, at most 1 instance each. Shady Fruit was not redeployed.

Before: 189 offline tests, all 116 browser checks and the judges' check on the built files, and three questions with a real AI on this computer. Checked live, without any AI:

- All 76 site files match the build; private files give 404, also the shops' private limits; the judges' check passes with no FAIL or WARN.
- 30 kg of Shimla apples to 682001: Harbour's agent offers ₹5,550, which is ₹450 below its price list. Fresh Fruits says at most 10 kg and Shady Fruit at most 20 kg. The page without AI and the connector say the same. 55 kg gets no offer, and neither does a request with a buyer's name in it.
- Harbour refused three wrong orders: one with an invented offer, one for another amount than the offer, and one with a wrong total.
- The usual basket still gives ₹550 and ₹565, and Shady Fruit is refused: list ₹350, bill ₹610.
- No errors in the logs, only our own probes. No order was placed during these checks.

Later the same day the owner's three questions were asked on the live page with a real AI. That placed one demo bulk order, HFK-5Z8R3NQE ([results](phase9-results.md#the-same-on-the-live-site)).

To go back, the shops first: `gcloud run services update-traffic SERVICE --to-revisions REVISION=100 --region asia-south1 --project openskill-dev`, with `fresh-fruits-00004-4qc`, `harbour-fruits-00005-kjb`, `nila-fruits-00004-nmd`, then `openskill-agent-00015-2w7` and `openskill-connector-00003-k42`.

**Seventeenth deploy, only the assistant, 2026-12-29** (Phase 9): `openskill-agent-00017-nhv`. Otari is allowed, the page waits out OpenRouter's limit, and it says when the AI allowance is used up, with a link to the page without AI. Four files changed: `ai-limit.js`, `assistant.css`, `index.html`, `site.js`.

Before: 193 offline tests, all 118 browser checks and the judges' check on the built files. Checked live, without any AI:

- All 76 site files match the build; private files give 404; the judges' check passes with no FAIL or WARN.
- The live page allows Otari's three addresses, understands OpenRouter's reset time, and shows the new note with its link.
- The page without AI gives ₹550 and ₹565 for the usual basket, and refuses Shady Fruit: list ₹350, bill ₹610.
- No errors in the logs. **No order was placed.**

Not checked: a real sign-in or a real limit at Otari or OpenRouter. The limit replies in the tests are imitations.

To go back: the command above, with `openskill-agent-00016-7dl`.
