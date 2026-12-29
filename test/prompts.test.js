import test from "node:test";
import assert from "node:assert/strict";
import { buildDraftMessages, draftWithRetry, looksEnglish, parseDrafts, SAMPLE_DRAFTS } from "../lib/prompts.js";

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

const TANGLISH_LINKEDIN =
  "Content create pannumbodhu, ideas eppo vendumnalum varum. Sila neram driving la irundhalum mind la nalla thoughts varum. Andha nerathula voice note record panni adhaiye post aaga use pannalam. Idhu ungal workflow ai easy aakkum.";

function fakeModel(...replies) {
  const calls = [];
  const callModel = async (messages) => {
    calls.push(messages);
    const reply = replies[calls.length - 1];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { calls, callModel };
}

test("looksEnglish tells English from Indian language mixes", () => {
  assert.ok(looksEnglish(SAMPLE_DRAFTS.linkedin));
  assert.ok(looksEnglish("Consistent training alone does not guarantee visible results. Rest is part of the plan."));
  // Lowest-scoring English and highest-scoring mix seen in live drafts
  assert.ok(looksEnglish("Consistency in content creation is essential, but ideas often strike during commutes. Recording voice notes while traveling allows you to capture raw thoughts instantly. Transforming these audio clips directly into posts saves time and maintains your posting schedule without requiring immediate typing or editing."));
  assert.ok(!looksEnglish("Daily post pannanum, aana idea varra nerathula bike ottitu iruppen. So voice note pesi post pannikalam."));
  assert.ok(!looksEnglish(TANGLISH_LINKEDIN));
  assert.ok(!looksEnglish(SAMPLE_DRAFTS.instagram_caption));
  assert.ok(!looksEnglish("Mere best content ideas walk karte waqt aate hain. Laptop khol ke baithta hoon toh flow chala jaata hai."));
  assert.ok(!looksEnglish("எனக்கு தினமும் post பண்ணணும்"));
});

test("good drafts are returned without a retry", async () => {
  const { calls, callModel } = fakeModel(SAMPLE_DRAFTS);
  assert.deepEqual(await draftWithRetry(callModel, []), SAMPLE_DRAFTS);
  assert.equal(calls.length, 1);
});

test("a non-English LinkedIn draft is rewritten and other drafts are kept", async () => {
  const first = { ...SAMPLE_DRAFTS, linkedin: TANGLISH_LINKEDIN };
  const { calls, callModel } = fakeModel(first, { ...SAMPLE_DRAFTS, x: "changed" });
  assert.deepEqual(await draftWithRetry(callModel, []), SAMPLE_DRAFTS);
  assert.match(calls[1].at(-1).content, /not in English/);
});

test("an over-long X draft is replaced by a shorter one", async () => {
  const { callModel } = fakeModel({ ...SAMPLE_DRAFTS, x: "a".repeat(300) }, { ...SAMPLE_DRAFTS, x: "short" });
  assert.equal((await draftWithRetry(callModel, [])).x, "short");
});

test("a failed retry still returns the first drafts", async () => {
  const first = { ...SAMPLE_DRAFTS, linkedin: TANGLISH_LINKEDIN };
  const { callModel } = fakeModel(first, new Error("rate limited"));
  assert.deepEqual(await draftWithRetry(callModel, []), first);
});
