// The words of the video are in three files. They must stay the same, and short enough to say calmly.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const lines = JSON.parse(await read("video/narration.json"));

test("the screenplay and the recording helper have the words of narration.json", async () => {
  for (const path of ["docs/video-screenplay.md", "video/helper.html"]) {
    const text = await read(path);
    for (const { say } of lines) assert.ok(text.includes(say), `${path}: ${say}`);
  }
});

test("the words fit in under two minutes at a calm speed", () => {
  const words = lines.filter((l) => !l.optional).map((l) => l.say).join(" ").split(/\s+/).length;
  assert.ok(words <= 250, `${words} words`);
});

test("the page about the 2-minute demo has the words of demo.json", async () => {
  const text = await read("docs/video-demo.md");
  for (const { say } of JSON.parse(await read("video/demo.json"))) assert.ok(text.includes(say), say);
});
