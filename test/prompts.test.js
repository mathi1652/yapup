import test from "node:test";
import assert from "node:assert/strict";
import { buildDraftMessages, parseDrafts, SAMPLE_DRAFTS } from "../lib/prompts.js";

test("prompt enforces platform rules", () => {
  const [system] = buildDraftMessages("en idea", "tanglish");
  assert.match(system.content, /260 characters/);
  assert.match(system.content, /Tanglish/);
  assert.match(system.content, /Never invent facts/);
});

test("english mode changes the language rule", () => {
  const [system] = buildDraftMessages("my idea", "english");
  assert.match(system.content, /simple English/);
});

test("parseDrafts accepts fenced JSON and strips long dashes", () => {
  const drafts = parseDrafts("```json\n" + JSON.stringify({ ...SAMPLE_DRAFTS, x: "Hello — world?" }) + "\n```");
  assert.equal(drafts.x, "Hello , world?");
});

test("parseDrafts rejects missing keys", () => {
  assert.throws(() => parseDrafts(JSON.stringify({ x: "only this" })), /missing/);
});

test("sample X draft fits the 280 limit", () => {
  assert.ok(SAMPLE_DRAFTS.x.length <= 280, `sample is ${SAMPLE_DRAFTS.x.length} characters`);
});
