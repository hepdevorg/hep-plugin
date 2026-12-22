// "Save a lesson" through the real panel and a fake hep: what reaches the model, what reaches
// Brain, and what the person is told, for every way out.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { saveLesson } from "../src/scripts/lesson.ts";
import { registerPanel } from "../src/scripts/panel.ts";

const target = { harness: "omp", profile: "work", provider: "hep-qa-infra", server: "hep-qa:hepm", environment: "qa" };
const live = { model: "2 listed", modelDetail: "", gatewayLoaded: true, catalogSize: 2, mcp: "3 enabled", mcpDetail: "", mcpReady: true };
const session = "0193f0b2-7c1e-7c9a-a1b2-1234567890ab";
const one = "99999999-1111-2222-3333-444444444444", two = "99999999-1111-2222-3333-555555555555";
const draft = `Title: Retry with the same key

Trigger: A payment request times out

Remedy: Send the original idempotency key again

Evidence: The retry returned the saved response

Exception: None known`;
const recorded = { status: "recorded", id: one, revision: 1, next_action: "verify" };
const similar = (items, more) => ({ mode: "hybrid", comparison: "proof-1", items, ...more });
const entry = (id, title, scope = "/projects/launch", revision = 2) =>
  ({ id, revision, path: `${scope}/learnings/old.md`, title, body: `Body of ${title}\nsecond line`, score: {} });

// `replies` holds each hep subcommand's answers in order: [exit code, JSON].
function fixture(t, { replies = {}, reply = draft, answers = [], edits = [], confirms = [], keys = [], config = "project: launch\n" } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "hep-lesson-"));
  const path = process.env.PATH;
  process.env.PATH = `${cwd}:/usr/bin:/bin`;
  t.after(() => { process.env.PATH = path; rmSync(cwd, { recursive: true, force: true }); });
  if (config) writeFileSync(join(cwd, ".brain.yaml"), config);
  const all = { "capture-help": [[0, "      --compare   Compare first"]], scope: [[0, {}]], compare: [[0, similar([])]], capture: [[0, recorded]], write: [[0, recorded]], ...replies };
  for (const [name, list] of Object.entries(all)) {
    list.forEach(([code, body], i) => writeFileSync(join(cwd, `${name}.${i + 1}`), `${code}\n${typeof body === "string" ? body : JSON.stringify(body)}\n`));
  }
  writeFileSync(join(cwd, "hep"), `#!/bin/sh
cd '${cwd}'
[ "$1" = doctor ] && exit 2
name=$2; [ "$3" = --help ] && name=capture-help
echo "$@" >> log
n=$(($(cat "$name.count" 2>/dev/null || echo 0) + 1)); echo "$n" > "$name.count"
case "$name" in compare|capture|write) cat > "$name.stdin.$n";; esac
{ read -r code; cat; } < "$name.$n"
exit "$code"
`, { mode: 0o700 });

  const seen = { screens: [], notices: [], asked: [], turns: [], editors: [], status: [] };
  let cmd, prompt = "unsent text";
  registerPanel({ registerCommand(_, c) { cmd = c; } }, "hep-qa", target, async () => live, async () => s => s.length,
    { lesson: saveLesson("hep-qa", "qa", () => config ? join(cwd, ".brain.yaml") : undefined) });
  const theme = { fg: (_, s) => s, bold: s => s };
  // From the Brain row, down once and Enter twice starts it. Then each screen takes its own keys, or Escape.
  const presses = [["\x1b[B", "\r", "\r"], ...keys];
  const ui = {
    notify(s) { seen.notices.push(s); }, setStatus(_, s) { if (s) seen.status.push(s); },
    getEditorText: () => prompt, setEditorText(s) { prompt = s; },
    async custom(factory) {
      const { promise, resolve } = Promise.withResolvers();
      const view = factory({ requestRender() {}, size: () => ({ rows: 40 }) }, theme, {}, resolve);
      const shown = view.render(80).join("\n");
      seen.screens.push(shown);
      if (!shown.includes("Esc Cancel")) for (const key of presses.shift() ?? ["\x1b"]) { view.handleInput(key); seen.screens.push(view.render(80).join("\n")); }
      else if (ctx.cancelWait && shown.includes(ctx.cancelWait)) view.handleInput("\x1b");
      try { return await promise; } finally { view.dispose(); }
    },
    async confirm(title, detail) { seen.asked.push(`${title}\n${detail}`); return confirms.length ? confirms.shift() : true; },
    async select(title, options) {
      seen.asked.push([title, ...options].join("\n"));
      const answer = answers.shift();
      const label = options.find(o => answer && o.startsWith(answer));
      assert.ok(!answer || label, `“${answer}” is not offered in: ${options.join(" | ")}`);
      return label;
    },
    async editor(title, text) { seen.editors.push({ title, text }); const next = edits.length ? edits.shift() : s => s; return next?.(text); },
  };
  const ctx = {
    cwd, ui, hasUI: true, mode: "tui", model: { provider: "hep-qa-infra", id: "gpt-9-2026-01-02" },
    sessionManager: { getSessionId: () => session, getBranch: () => [{ type: "message" }] },
    async runEphemeralTurn(options) { seen.turns.push(options); return { replyText: await (typeof reply === "function" ? reply(options) : reply) }; },
  };
  const log = () => existsSync(join(cwd, "log")) ? readFileSync(join(cwd, "log"), "utf8") : "";
  return {
    ...seen, ctx, log, run: () => cmd.handler("brain", ctx), get prompt() { return prompt; },
    sent: (name, n) => { const s = readFileSync(join(cwd, `${name}.stdin.${n}`), "utf8"); return name === "write" ? s : JSON.parse(s); },
    count: name => log().split("\n").filter(line => line.startsWith(`brain ${name} --stdin`) || line.startsWith(`brain ${name} /`)).length,
  };
}

test("a confirmed lesson costs one turn, is compared first and is reported as provisional", async t => {
  const f = fixture(t, { answers: ["Project launch"] });
  await f.run();
  assert.equal(f.turns.length, 1);
  // Without a usage callback omp copies the draft into the session file.
  assert.equal(typeof f.turns[0].onUsage, "function");
  assert.match(f.asked[0], /Costs one model turn on hep-qa-infra\/gpt-9/);
  assert.equal(f.count("compare"), 1);
  const sent = f.sent("capture", 1);
  assert.equal(sent.path, "/projects/launch/learnings/retry-with-the-same-key.md");
  assert.equal(sent.document, `---\ntitle: "Retry with the same key"\nenforcement: advisory\n---
**Trigger:** A payment request times out\n\n**Remedy:** Send the original idempotency key again\n
**Evidence:** The retry returned the saved response\n\n**Exception:** None known\n`);
  assert.deepEqual([sent.session_id, sent.harness, sent.comparison, sent.considered], [session, "omp", "proof-1", []]);
  assert.equal(sent.model, "hep-qa-infra/gpt-9", "Brain refuses a date, even in the model ID");
  assert.match(f.log(), /brain capture --stdin --compare --json --env qa/);
  assert.match(f.screens.at(-1), /Lesson +Recorded · Provisional/);
  assert.match(f.screens.at(-1), /Not accepted yet/);
  assert.equal(f.prompt, "unsent text");
  assert.deepEqual(f.notices, []);
});

const exits = {
  "at the cost question": { confirms: [false], turns: 0 },
  "in the editor": { edits: [undefined], turns: 1 },
  "at the audience": { answers: [undefined], turns: 1 },
  "at the warning": { edits: [s => s.replace("times out", "times out on 2026-12-01")], answers: ["Company", undefined], turns: 1 },
  "at the send question": { answers: ["Company"], confirms: [true, false], turns: 1 },
};
for (const [where, { turns, ...options }] of Object.entries(exits)) {
  test(`canceling ${where} sends nothing and keeps the prompt`, async t => {
    const f = fixture(t, options);
    await f.run();
    assert.equal(f.turns.length, turns);
    assert.doesNotMatch(f.log(), /--stdin|brain write/);
    assert.match(f.screens.at(-1), /Canceled · Nothing sent to Brain/);
    assert.equal(f.prompt, "unsent text");
  });
}

test("Escape during the draft stops the turn", async t => {
  let aborted = false;
  const f = fixture(t, { reply: ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); })) });
  f.ctx.cancelWait = "Drafting";
  await f.run();
  assert.ok(aborted);
  assert.deepEqual(f.editors, []);
  assert.match(f.screens.at(-1), /Canceled · Nothing sent/);
});

for (const [why, reply, notice] of [
  ["no verified fix", "NONE", /No verified fix found/],
  ["an unusable reply", "Sure! Here is what I think.", /No usable draft · Try \/skill:hep-qa-brain/],
  ["a failed turn", () => Promise.reject(new Error("private upstream detail")), /The model turn failed/],
]) {
  test(`${why} ends without an editor or a request`, async t => {
    const f = fixture(t, { reply });
    await f.run();
    assert.deepEqual(f.editors, []);
    assert.doesNotMatch(f.log(), /--stdin/);
    assert.match(f.screens.at(-1), notice);
    assert.doesNotMatch(f.screens.join(), /private upstream/);
  });
}

for (const [why, replies, value] of [
  ["an older hep", { "capture-help": [[0, "Usage: hep brain [command]"]] }, /Needs a newer hep/],
  ["no Brain access", { scope: [[5, ""]] }, /No Brain access/],
  ["an unreadable project", { scope: [[3, ""]] }, /Project not found/],
]) {
  test(`${why} is found before a model turn and offers the skill`, async t => {
    const f = fixture(t, { replies, keys: [["\r", "\r"], ["\x1b"]] });
    await f.run();
    assert.equal(f.turns.length, 0);
    assert.deepEqual(f.asked, []);
    assert.match(f.screens.join("\n"), value);
    assert.match(f.screens.at(-1), /Draft kept · Run \/skill:hep-qa-brain separately/);
    assert.equal(f.prompt, "unsent text");
  });
}

for (const [why, change, value] of [
  ["no .brain.yaml", f => f, /Needs \.brain\.yaml/],
  ["no model", f => { f.ctx.model = undefined; }, /No model selected/],
  ["an omp without side turns", f => { f.ctx.runEphemeralTurn = undefined; }, /Needs a newer omp/],
]) {
  test(`${why} explains itself and runs nothing`, async t => {
    const f = fixture(t, { config: why === "no .brain.yaml" ? "" : undefined });
    change(f);
    await f.run();
    assert.match(f.screens[0], value);
    assert.match(f.screens.join("\n"), /\/skill:hep-qa-brain/);
    assert.equal(f.log(), "");
  });
}

test("the person classifies every similar entry, with only the answers Brain accepts", async t => {
  const f = fixture(t, {
    replies: { compare: [[0, similar([entry(one, "Old retry"), entry(two, "Company retry", "/company", 7)])]] },
    answers: ["Project launch", "Contradicts it", "Builds on it"],
    edits: [s => s, () => "call bob@example.com", () => "The key expired and the retry charged twice"],
    keys: [["\r", "\r"], ["\r", "\r"], ["\x1b"]],
  });
  await f.run();
  const list = f.screens.find(s => s.includes("Similar entries"));
  assert.match(list, /Not saved yet · 2 to classify/);
  assert.match(list, /> 1 of 2/);
  assert.doesNotMatch(list, /Same ·|Unrelated ·|v Verify|r Refresh/);
  assert.match(f.screens.join("\n"), /Body of Old retry\n second line/);
  // A dispute belongs in the entry's own scope, and one of several in another scope cannot be the same.
  const questions = f.asked.filter(s => s.startsWith("How does it compare"));
  assert.match(questions[0], /Same lesson.*Contradicts it/s);
  assert.doesNotMatch(questions[1], /Same lesson|Contradicts it/);
  assert.match(f.editors[2].title, /Remove: email address on line 1/);
  assert.deepEqual(f.sent("capture", 1).considered, [
    { id: one, revision: 2, relationship: "contests", counterexample: "The key expired and the retry charged twice" },
    { id: two, revision: 7, relationship: "refines" },
  ]);
});

test("stopping at the similar entries saves nothing", async t => {
  const f = fixture(t, { replies: { compare: [[0, similar([entry(one, "Old retry")])]] }, answers: ["Company"], keys: [["\x1b"]] });
  await f.run();
  assert.equal(f.count("capture"), 0);
  assert.match(f.screens.at(-1), /Stopped · Nothing saved to Brain/);
});

test("an entry that changed while saving is classified again under the same operation ID", async t => {
  const changed = similar([entry(one, "Old retry"), entry(two, "New retry", "/projects/launch", 3)],
    { status: "needs_reconsideration", comparison: "proof-2", considered: [{ id: one, revision: 2, relationship: "unrelated" }] });
  const f = fixture(t, {
    replies: { compare: [[0, similar([entry(one, "Old retry")])]], capture: [[4, changed], [0, { ...recorded, status: "linked" }]] },
    answers: ["Project launch", "Unrelated", "Same lesson"], keys: [["\r", "\r"], ["\r", "\r"], ["\x1b"]],
  });
  await f.run();
  assert.match(f.screens.join("\n"), /Brain changed · 1 to classify/);
  const [first, second] = [f.sent("capture", 1), f.sent("capture", 2)];
  assert.equal(second.operation_id, first.operation_id);
  assert.equal(second.document, first.document);
  assert.equal(second.comparison, "proof-2");
  assert.deepEqual(second.considered.map(c => c.relationship), ["unrelated", "duplicate"]);
  assert.match(f.screens.at(-1), /Linked · No new entry/);
});

test("a refusal keeps the draft for editing and resubmits the same operation", async t => {
  const f = fixture(t, {
    replies: { compare: [[0, similar([])], [0, similar([])]], capture: [[2, ""], [0, recorded]] },
    answers: ["Company", "Edit the lesson", "Company"], edits: [s => s.replace("A payment", "Any payment"), s => s.replace("None known", "Refunds")],
  });
  await f.run();
  assert.match(f.asked.join("\n"), /Brain refused the lesson\nNothing was saved\. Check for secrets, personal data, dates/);
  assert.match(f.editors[1].text, /Any payment/);
  assert.equal(f.sent("capture", 2).operation_id, f.sent("capture", 1).operation_id);
  assert.match(f.sent("capture", 2).document, /Refunds/);
  assert.equal(f.turns.length, 1);
});

test("canceling after Brain has seen the lesson does not claim nothing was sent", async t => {
  const f = fixture(t, { replies: { compare: [[2, ""]] }, answers: ["Company", "Edit"], edits: [s => s, undefined] });
  await f.run();
  assert.equal(f.count("capture"), 0);
  assert.match(f.screens.at(-1), /Stopped · Nothing saved to Brain/);
});

test("a lost answer is retried unchanged, and never reported as unsaved", async t => {
  const f = fixture(t, { replies: { capture: [[1, ""], [5, ""]] }, answers: ["Company", "Try again", "Stop"] });
  await f.run();
  assert.deepEqual(f.sent("capture", 2), f.sent("capture", 1));
  assert.match(f.screens.at(-1), /Lesson +Not confirmed/);
  assert.doesNotMatch(f.screens.at(-1), /Nothing s/);
});

test("secrets cannot be sent, other findings only on purpose", async t => {
  const secret = "api_key: a8f5f167f44f4964e6c998dee827110c";
  const f = fixture(t, {
    edits: [s => s.replace("None known", secret), s => s.replace(secret, "See https://example.com/x, not https://github.com/a/b/pull/12")],
    answers: ["Private", "Edit", "Company", "Send anyway"],
  });
  await f.run();
  const warnings = f.asked.filter(s => s.startsWith("Remove before saving"));
  assert.match(warnings[0], /secret on line 9/);
  assert.doesNotMatch(warnings[0], /Send anyway|a8f5f1/);
  assert.match(warnings[1], /web address on line 9/);
  assert.equal(f.count("capture"), 1);
});

test("private memory is written to its own path without a comparison", async t => {
  const f = fixture(t, { answers: ["Private"], edits: [s => s.replace("times out", "times out on 2026-12-01")] });
  await f.run();
  assert.doesNotMatch(f.log(), /compare --stdin|capture --stdin/);
  assert.match(f.log(), /brain write \/me\/learnings\/retry-with-the-same-key-([0-9a-f]{8})\.md --idempotency-key \1[0-9a-f-]+ --json --env qa/);
  assert.match(f.sent("write", 1), /on 2026-12-01/);
  assert.match(f.screens.at(-1), /Saved · Private/);
});

test("an incomplete lesson goes back to the editor with the person's text", async t => {
  const f = fixture(t, { edits: [s => s.replace("None known", ""), undefined], answers: ["Edit"] });
  await f.run();
  assert.match(f.asked[1], /Fill in: Exception/);
  assert.match(f.editors[1].text, /Exception: *\n*$/);
  assert.doesNotMatch(f.log(), /--stdin/);
});
