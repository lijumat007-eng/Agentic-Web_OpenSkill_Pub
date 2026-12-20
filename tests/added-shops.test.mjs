// Shops a visitor adds by address: what may be unblocked, for whom, and what they are called.
// Offline. Run: node --test tests/
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { siteServer } from "../hosting/site-server.mjs";
import { build } from "../scripts/build.mjs";
import nilaFruits from "../shops/nila-fruits/worker.js";
import { MAX_ADDED, addedCookie, readAdded, typedAddress, unblock } from "../site/added-shops.js";
import { addedShopName } from "../site/lifecycle/rules.js";
import { addressProblem, checkContract } from "../site/lifecycle/validate.js";

const header = (origins) => addedCookie(origins, { secure: true }).split(";")[0];
// Each would let the page reach more than one ordinary public shop, or break out of the policy.
const BAD = ["https://*.com", "https://*", "https://a.example;script-src", "https://a.example'unsafe-inline'", 'https://a.example"><script>', "https://a.example,b.example", "https://a.example/path", "https://u:p@a.example", "http://a.example", "https:", "data:text/html,x", "https://intranet", "https://router.local", "https://db.internal", "https://10.0.0.1", "https://169.254.169.254", "https://[::1]", "http://localhost:8094", "https://a..example", "https://a.example.", "'self'", "*"];

test("only plain public addresses are ever unblocked", () => {
  for (const bad of BAD) {
    assert.notEqual(addressProblem(bad), "", bad);
    assert.deepEqual(readAdded(header([bad])), [], bad);
  }
  for (const good of ["https://shop.example", "https://my-shop.co.in:8443", "https://xn--bcher-kva.example", "https://fresh-fruits-1.asia-south1.run.app"]) assert.equal(addressProblem(good), "", good);
});

test("the cookie keeps the shops, and a damaged one only blocks more", () => {
  const two = ["https://a.example", "https://b.example:8443"];
  assert.deepEqual(readAdded(`other=1; ${header(two)}; last=2`), two);
  assert.match(addedCookie(two, { secure: true }), /; SameSite=Lax; Secure$/);
  assert.match(addedCookie([], { secure: true }), /Max-Age=0/);
  for (const broken of [undefined, "", "openskill-added-shops", "openskill-added-shops=", "openskill-added-shops=%E0%A4%A", "xopenskill-added-shops=https%3A%2F%2Fa.example"]) assert.deepEqual(readAdded(broken), [], String(broken));
  const many = Array.from({ length: 9 }, (_, i) => `https://s${i}.example`);
  assert.equal(readAdded(header(many)).length, MAX_ADDED);
  assert.deepEqual(readAdded(header(["https://a.example", "https://a.example"])), ["https://a.example"]);
});

test("understands an address as people type it, and explains a wrong one", () => {
  for (const typed of ["https://shop.example", " shop.example ", "SHOP.example/menu?x=1", "https://shop.example/#top"]) assert.deepEqual(typedAddress(typed), { origin: "https://shop.example" }, typed);
  for (const [typed, why] of [["", /Enter/], ["not a shop", /not a web address/], ["javascript:alert(1)", /not a web address/], ["http://shop.example", /HTTPS/], ["localhost:8094", /this computer/], ["shop", /usual web address/], ["192.168.1.5", /private/]]) assert.match(typedAddress(typed).problem, why, typed);
  for (const typed of ["http://localhost:8094", "localhost:8094/menu"]) assert.deepEqual(typedAddress(typed, { allowLoopback: true }), { origin: "http://localhost:8094" }, typed);
});

test("an added shop can't pass for a listed one", () => {
  const listed = ["Fresh Fruits Kochi", "Harbour Fruits Kochi"];
  assert.equal(addedShopName("Nila Fruits", "nila.example", listed), "Nila Fruits (nila.example)");
  for (const claimed of ["Fresh Fruits Kochi", "FRESH-FRUITS kochi!", "Fresh Fruits", "Ｆｒｅｓｈ Fruits Kochi", "The real Fresh Fruits Kochi", "<b>", "", "A"]) assert.equal(addedShopName(claimed, "evil.example", listed), "evil.example", claimed);
  assert.equal(addedShopName("<img src=x> Mango, (fresh-fruits.example)", "m.example", listed), "img src x Mango fresh-fruits example (m.example)");
});

test("the unlisted demo shop passes every trust rule", async () => {
  const page = "https://agent.example";
  const doc = await (await nilaFruits.fetch(new Request("https://nila.example/.well-known/openskill-shop.json"), { CALLERS: page })).json();
  assert.equal(checkContract(doc, "https://nila.example", page).verdict, "ALLOW");
});

test("the server unblocks a shop for the visitor who added it and nobody else", async () => {
  const out = await mkdtemp(join(tmpdir(), "openskill-"));
  let server;
  try {
    await build({ shop: "https://fresh.example", out });
    server = siteServer(join(out, "site", "public"));
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    const get = (path, headers = {}) => new Promise((ok, no) => http.get({ port: server.address().port, host: "127.0.0.1", path, headers }, async (res) => {
      let body = "";
      for await (const chunk of res) body += chunk;
      ok({ status: res.statusCode, headers: res.headers, body });
    }).on("error", no));
    const policy = (page) => page.body.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
    const plain = await get("/");
    const mine = await get("/", { Cookie: header(["https://nila.example"]) });
    assert.equal(policy(mine), policy(plain).replace("connect-src 'self' ", "connect-src 'self' https://nila.example "));
    assert.doesNotMatch(policy(plain), /nila/);
    assert.match(mine.headers.vary, /Cookie/);
    assert.notEqual(mine.headers.etag, plain.headers.etag);
    assert.equal(mine.headers["content-security-policy"], "frame-ancestors 'none'");
    assert.equal((await get("/", { Cookie: header(["https://nila.example"]), "If-None-Match": mine.headers.etag })).status, 304);
    assert.equal((await get("/", { "If-None-Match": mine.headers.etag })).status, 200, "removing the shop must block it again");
    // Nothing in a link or a damaged cookie changes the page.
    for (const bad of BAD) assert.equal((await get("/", { Cookie: header([bad]) })).body, plain.body, bad);
    assert.equal((await get("/", { Cookie: "openskill-added-shops=%E0%A4%A" })).body, plain.body);
    assert.equal((await get(`/?${header(["https://nila.example"])}`)).body, plain.body);
    assert.deepEqual(JSON.parse((await get("/directory.json", { Cookie: header(["https://nila.example"]) })).body).shops.map((s) => s.origin), ["https://fresh.example"]);
  } finally {
    server?.closeAllConnections();
    server?.close();
    await rm(out, { recursive: true, force: true });
  }
});

test("refuses to unblock anything in a page without an allowlist", () => {
  assert.throws(() => unblock("<p>no policy</p>", ["https://a.example"]), /allowlist/);
});
