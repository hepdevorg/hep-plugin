// "Save a lesson" through the real panel and a fake hep: what reaches the model, what reaches
// Brain, and what the person is told, for every way out.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { saveLesson } from "../src/scripts/lesson.ts";

const session = "0193f0b2-7c1e-7c9a-a1b2-1234567890ab";
const one = "99999999-1111-2222-3333-444444444444", two = "99999999-1111-2222-3333-555555555555";
const draft = `Title: Retry with the same key

Trigger: A payment request times out

Remedy: Send the original idempotency key again

Evidence: The retry returned the saved response

Exception: None known`;
const [acme, beta] = ["99999999-1111-2222-3333-aaaaaaaaaaaa", "99999999-1111-2222-3333-bbbbbbbbbbbb"];
const recorded = { status: "recorded", id: one, revision: 1, next_action: "verify" };
const similar = (items, more) => ({ mode: "hybrid", comparison: "proof-1", items, ...more });
const entry = (id, title, scope = "/projects/launch", revision = 2) =>
  ({ id, revision, path: `${scope}/learnings/old.md`, title, body: `Body of ${title}\nsecond line`, score: {} });

// `replies` holds each hep subcommand's answers in order: [exit code, JSON].
function fixture(t, { replies = {}, reply = draft, answers = [], edits = [], confirms = [], config = { project: "launch" } } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "hep-lesson-"));
  const path = process.env.PATH;
  process.env.PATH = `${cwd}:/usr/bin:/bin`;
  t.after(() => { process.env.PATH = path; rmSync(cwd, { recursive: true, force: true }); });
  // `hep workspaces use` in another terminal: from here on every hep command acts in that workspace.
  const move = id => writeFileSync(join(cwd, "workspace"), id);
  move(acme);
  const all = { "capture-help": [[0, "      --compare   Compare first"]], scope: [[0, {}]], compare: [[0, similar([])]], capture: [[0, recorded]], write: [[0, recorded]], ...replies };
  for (const [name, list] of Object.entries(all)) {
    list.forEach(([code, body], i) => writeFileSync(join(cwd, `${name}.${i + 1}`), `${code}\n${typeof body === "string" ? body : JSON.stringify(body)}\n`));
  }
  writeFileSync(join(cwd, "hep"), `#!/bin/sh
cd '${cwd}'
name=$2; [ "$3" = --help ] && name=capture-help
echo "$@" >> log
if [ "$1" = workspaces ]; then
  id=$(cat workspace)
  echo '{"env":"qa","workspaces":[{"id":"${acme}","name":"Acme","current":'$([ $id = ${acme} ] && echo true || echo false)'},{"id":"${beta}","name":"Beta Client","current":'$([ $id = ${beta} ] && echo true || echo false)'}]}'
  exit
fi
n=$(($(cat "$name.count" 2>/dev/null || echo 0) + 1)); echo "$n" > "$name.count"
case "$name" in compare|capture|write) cat > "$name.stdin.$n";; esac
echo "$name $(cat workspace)" >> where
if [ "$name" = api ] && [ ! -f "api.$n" ]; then echo '{"id":"'$(cat workspace)'"}'; exit; fi
[ -f "$name.slow" ] && { : > "$name.started"; exec /bin/sleep 5; }
{ read -r code; cat; } < "$name.$n"
exit "$code"
`, { mode: 0o700 });

  const seen = { asked: [], starts: [], turns: [], editors: [], said: [], outside: 0, model: { provider: "hep-qa-infra", id: "gpt-9-2026-01-02" } };
  const abort = new AbortController();
  let notices = [], result;
  const ctx = {
    cwd, mode: "tui", hasUI: true, models: { current: () => seen.model },
    sessionManager: { getSessionId: () => session, getBranch: () => [{ type: "message" }] },
    async runEphemeralTurn(options) { seen.turns.push(options); return {
      replyText: await (typeof reply === "function" ? reply(options) : reply), assistantMessage: { provider: seen.model.provider, model: seen.model.id },
    }; },
    ui: {
      notify(s) { notices.push(s); },
      async editor(title, text) { assert.equal(seen.outside, 1, "the panel has to leave the screen to omp's editor"); seen.editors.push({ title, text }); const next = edits.length ? edits.shift() : s => s; return next?.(text); },
    },
  };
  // What the panel gives a row, answered by the test.
  const control = {
    signal: abort.signal,
    async page({ title, head, lines = [], options = [], index = 0 }) {
      seen.starts.push(options[index]?.label);
      seen.asked.push([title === "Save a lesson" ? undefined : title, head, ...lines, ...options.map(o => o.note ? `${o.label} · ${o.note}` : o.label)].filter(Boolean).join("\n"));
      let answer = answers.shift();
      if (typeof answer === "function") answer = answer();
      const option = options.find(o => answer && o.label.startsWith(answer));
      assert.ok(!answer || option, `“${answer}” is not offered in: ${options.map(o => o.label).join(" | ")}`);
      return option?.id;
    },
    async ask(title, lines, yes) {
      seen.asked.push([title, ...lines, yes].join("\n"));
      const answer = confirms.length ? confirms.shift() : true;
      return (typeof answer === "function" ? answer() : answer) === true;
    },
    async run(_, work) {
      const step = new AbortController(), canceled = Promise.withResolvers();
      const running = work(AbortSignal.any([abort.signal, step.signal]), head => {
        seen.said.push(head);
        if (ctx.cancelWait && head.includes(ctx.cancelWait)) { ctx.cancelWait = undefined; setTimeout(() => { step.abort(); canceled.resolve(undefined); }, 150); }
      });
      abort.signal.addEventListener("abort", () => canceled.resolve(undefined));
      return Promise.race([running, canceled.promise]);
    },
    async outside(work) { seen.outside++; try { return await work(); } finally { seen.outside--; } },
  };
  const lesson = saveLesson("hep-qa", "qa", () => config);
  const log = () => existsSync(join(cwd, "log")) ? readFileSync(join(cwd, "log"), "utf8") : "";
  const where = () => readFileSync(join(cwd, "where"), "utf8").split("\n").filter(line => /^(?:compare|capture|write) /.test(line));
  return {
    ...seen, seen, ctx, log, cwd, move, where, notices, reset: () => abort.abort(), row: () => lesson.row(ctx),
    run: async () => { result = await lesson.save(ctx, control); }, 
    end: () => { const row = result.receipt ?? result.row; return [row && `${row.label} ${row.value} · ${row.detail}`, ...(row?.facts ?? []), row?.command, result.notice].filter(Boolean).join("\n"); },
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
  assert.equal(sent.path, `/projects/launch/learnings/retry-with-the-same-key-${sent.operation_id.slice(0, 8)}.md`);
  assert.match(f.asked[2], /Send this lesson to Brain\?\nWorkspace: Acme\n/);
  assert.equal(sent.document, `---\ntitle: "Retry with the same key"\nenforcement: advisory\n---
**Trigger:** A payment request times out\n\n**Remedy:** Send the original idempotency key again\n
**Evidence:** The retry returned the saved response\n\n**Exception:** None known\n`);
  assert.deepEqual([sent.session_id, sent.harness, sent.comparison, sent.considered], [session, "omp", "proof-1", []]);
  assert.equal(sent.model, "hep-qa-infra/gpt-9", "Brain refuses a date, even in the model ID");
  assert.match(f.log(), /brain capture --stdin --compare --json --env qa/);
  assert.match(f.end(), /Lesson +Recorded · Provisional/);
  assert.match(f.end(), /Not accepted yet/);
  assert.deepEqual(f.notices, []);
});

test("where the repository turned Brain off, the row says that and nothing is drafted or asked", async t => {
  const f = fixture(t, { config: { off: true } });
  const { value, detail, health, action, command, facts } = f.row();
  assert.deepEqual([value, health, action, command, facts], ["Off in this repository", "fine", undefined, undefined, undefined]);
  assert.match(detail, /remove enabled: false/);
  await f.run();
  assert.deepEqual([f.turns, f.asked, f.log()], [[], [], ""]);
});

test("a failed save starts on Stop, so a second Enter does not send the lesson again", async t => {
  const f = fixture(t, { replies: { capture: [[1, {}]] }, answers: ["Company", undefined] });
  await f.run();
  assert.match(f.asked.at(-1), /^Brain did not confirm the save/);
  assert.match(f.starts.at(-1), /^Stop/);
  assert.equal(f.count("capture"), 1);
});

test("a hep that takes the workspace gets it with every send, and its refusal never reads as saved or as a plain failure", async t => {
  const help = [[0, "      --compare   Compare first\n      --workspace string"]];
  const f = fixture(t, { replies: { "capture-help": help }, answers: ["Company"] });
  await f.run();
  for (const name of ["compare", "capture"]) assert.match(f.log(), new RegExp(`brain ${name} .*--workspace ${acme}`));
  const early = fixture(t, { replies: { "capture-help": help, compare: [[10, {}]] }, answers: ["Company", undefined] });
  await early.run();
  assert.match(early.asked.at(-1), /^The workspace changed\nNothing was saved/);
  const late = fixture(t, { replies: { "capture-help": help, capture: [[10, {}]] }, answers: ["Company"] });
  await late.run();
  assert.match(late.end(), /Not confirmed · The workspace changed\. It may be saved in Acme/);
  assert.doesNotMatch(late.asked.join("\n"), /did not confirm the save/, "another try would go to the workspace that was refused");
  assert.equal(late.count("capture"), 1);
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
    assert.match(f.end(), /Canceled · Nothing sent to Brain/);
  });
}

test("Escape during the draft stops the turn", async t => {
  let aborted = false;
  const f = fixture(t, { reply: ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); })) });
  f.ctx.cancelWait = "Drafting";
  await f.run();
  assert.ok(aborted);
  assert.deepEqual(f.editors, []);
  assert.match(f.end(), /Canceled · Nothing sent/);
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
    assert.match(f.end(), notice);
    assert.doesNotMatch(f.end(), /private upstream/);
  });
}

for (const [why, replies, value] of [
  ["an older hep", { "capture-help": [[0, "Usage: hep brain [command]"]] }, /Needs a newer hep/],
  ["no Brain access", { scope: [[5, ""]] }, /No Brain access/],
  ["an unreadable project", { scope: [[3, ""]] }, /Project not found/],
]) {
  test(`${why} is found before a model turn and offers the skill`, async t => {
    const f = fixture(t, { replies });
    await f.run();
    assert.equal(f.turns.length, 0);
    assert.deepEqual(f.asked, []);
    assert.match(f.end(), value);
    assert.match(f.end(), /\/skill:hep-qa-brain/);
  });
}

for (const [why, change, value] of [
  ["no .brain.yaml", f => f, /Needs \.brain\.yaml/],
  ["no model", f => { f.seen.model = undefined; }, /No model selected/],
  ["an unusable .brain.yaml", f => f, /Check \.brain\.yaml/],
  ["an omp without side turns", f => { f.ctx.runEphemeralTurn = undefined; }, /Needs a newer omp/],
]) {
  test(`${why} explains itself and runs nothing`, async t => {
    const f = fixture(t, why === "no .brain.yaml" ? { config: null } : why.includes("unusable") ? { config: {} } : {});
    change(f);
    await f.run();
    assert.match(f.row().value, value);
    assert.equal(f.row().command, "/skill:hep-qa-brain");
    assert.equal(f.turns.length, 0);
    assert.equal(f.log(), "");
  });
}

test("the person classifies every similar entry, with only the answers Brain accepts", async t => {
  const f = fixture(t, {
    replies: { compare: [[0, similar([entry(one, "Old retry"), entry(two, "Company retry", "/company", 7)])]] },
    answers: ["Project launch", "Old retry", "Contradicts it", "Company retry", "Builds on it"],
    edits: [s => s, () => "call bob@example.com", () => "The key expired and the retry charged twice"],
  });
  await f.run();
  const list = f.asked.find(s => s.startsWith("Similar entries"));
  assert.match(list, /Not saved yet · 2 to compare/);
  assert.doesNotMatch(list, / · (?:Same|Unrelated|Builds on|Contradicts)/, "no answer is suggested");
  assert.match(f.asked.join("\n"), /Body of Old retry\nsecond line/);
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
  const f = fixture(t, { replies: { compare: [[0, similar([entry(one, "Old retry")])]] }, answers: ["Company"] });
  await f.run();
  assert.equal(f.count("capture"), 0);
  assert.match(f.end(), /Stopped · Nothing saved to Brain/);
});

test("an entry that changed while saving is classified again under the same operation ID", async t => {
  const changed = similar([entry(one, "Old retry"), entry(two, "New retry", "/projects/launch", 3)],
    { status: "needs_reconsideration", comparison: "proof-2", considered: [{ id: one, revision: 2, relationship: "unrelated" }] });
  const f = fixture(t, {
    replies: { compare: [[0, similar([entry(one, "Old retry")])]], capture: [[4, changed], [0, { ...recorded, status: "linked" }]] },
    answers: ["Project launch", "Old retry", "Unrelated", "New retry", "Same lesson"],
  });
  await f.run();
  assert.match(f.asked.join("\n"), /Brain changed · 1 to compare/);
  const [first, second] = [f.sent("capture", 1), f.sent("capture", 2)];
  assert.equal(second.operation_id, first.operation_id);
  assert.equal(second.document, first.document);
  assert.equal(second.comparison, "proof-2");
  assert.deepEqual(second.considered.map(c => c.relationship), ["unrelated", "duplicate"]);
  assert.match(f.end(), /Linked · No new entry/);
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
  assert.match(f.end(), /Stopped · Nothing saved to Brain/);
});

test("a lost answer is retried unchanged, and never reported as unsaved", async t => {
  const f = fixture(t, { replies: { capture: [[1, ""], [5, ""]] }, answers: ["Company", "Try again", "Stop"] });
  await f.run();
  assert.deepEqual(f.sent("capture", 2), f.sent("capture", 1));
  assert.match(f.end(), /Lesson +Not confirmed/);
  assert.doesNotMatch(f.end(), /Nothing s/);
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
  assert.match(f.log(), /brain write \/me\/learnings\/lesson-([0-9a-f]{8})\.md --idempotency-key \1[0-9a-f-]+ --json --env qa/);
  assert.doesNotMatch(f.log(), /retry/i);
  assert.match(f.sent("write", 1), /title: "Retry with the same key"[^]*on 2026-12-01/);
  assert.match(f.end(), /Saved · Private/);
});

test("an incomplete lesson goes back to the editor with the person's text", async t => {
  const f = fixture(t, { edits: [s => s.replace("None known", ""), undefined], answers: ["Edit"] });
  await f.run();
  assert.match(f.asked[1], /Fill in: Exception/);
  assert.match(f.editors[1].text, /Exception: *\n*$/);
  assert.doesNotMatch(f.log(), /--stdin/);
});

test("the send question names the workspace in use, not the one from an earlier check", async t => {
  const f = fixture(t, { answers: ["Company"], edits: [s => { f.move(beta); return s; }], confirms: [true, false] });
  await f.run();
  assert.match(f.asked.at(-1), /Workspace: Beta Client\n/);
});

test("a workspace that moves after the send question gets nothing until the person agrees to it", async t => {
  const f = fixture(t, { answers: ["Company", "Edit", "Company"], confirms: [true, () => { f.move(beta); return true; }] });
  await f.run();
  assert.match(f.asked[3], /^The workspace changed\nNothing was saved/);
  assert.match(f.asked.at(-1), /Workspace: Beta Client/);
  assert.deepEqual(f.where(), [`compare ${beta}`, `capture ${beta}`]);
});

test("a workspace that moves while the person compares entries stops the capture", async t => {
  const f = fixture(t, {
    replies: { compare: [[0, similar([entry(one, "Old retry", "/company")])]] },
    answers: ["Company", "Old retry", "Unrelated", undefined], confirms: [true, true, () => { f.move(beta); return true; }],
  });
  await f.run();
  assert.deepEqual(f.where(), [`compare ${acme}`]);
  assert.match(f.asked.at(-1), /^The workspace changed/);
});

for (const [audience, name] of [["Company", "capture"], ["Private", "write"]]) {
  test(`an unconfirmed ${name} is never retried in another workspace`, async t => {
    const f = fixture(t, { replies: { [name]: [[1, ""], [0, recorded]] }, answers: [audience, () => { f.move(beta); return "Try again"; }] });
    await f.run();
    assert.deepEqual(f.where().filter(line => line.startsWith(name)), [`${name} ${acme}`]);
    assert.equal(f.asked.filter(s => s.startsWith("Brain did not confirm the save")).length, 1);
    assert.match(f.end(), /Not confirmed[^]*The workspace changed\. It may be saved in Acme/);
  });
}

test("a workspace hep cannot confirm is never sent to", async t => {
  const f = fixture(t, { replies: { api: [[1, ""], [0, { id: acme }], [5, ""]] }, answers: ["Company", "Try again", undefined] });
  await f.run();
  assert.equal(f.asked.filter(s => s.startsWith("Could not check the workspace")).length, 2);
  assert.doesNotMatch(f.log(), /--stdin/);
});

for (const [why, change, problem] of [
  ["a repeated field name", s => s.replace("Send the original", "Catch it by type:\nException: TimeoutError only\nSend the original"), /“Evidence:” is repeated or out of order/],
  ["a repeated last field", s => `${s}\nException: Refunds`, /“Exception:” is repeated/],
  ["text above the title", s => `My note\n${s}`, /Move the text above Title/],
  ["a two-line title", s => s.replace("same key", "same key\nalways"), /Keep the title on one line/],
]) {
  test(`${why} goes back to the editor with every word kept`, async t => {
    let written;
    const f = fixture(t, { edits: [s => written = change(s), undefined], answers: ["Edit"] });
    await f.run();
    assert.match(f.asked[1], problem);
    assert.equal(f.editors[1].text, written);
    assert.doesNotMatch(f.log(), /--stdin/);
  });
}

test("the person's Markdown is sent as written", async t => {
  const remedy = "\n```sh\npay --key same\n```\n  Exception: indented, so not a field", exception = "*Refunds*:\n```sh\nrefund --new-key\n```";
  const f = fixture(t, { answers: ["Company"], edits: [s => s.replace(" Send the original idempotency key again", remedy).replace("None known", exception)] });
  await f.run();
  const { document } = f.sent("capture", 1);
  assert.ok(document.includes(`**Remedy:**\n${remedy}\n\n**Evidence:**`), document);
  assert.ok(document.endsWith(`**Exception:** ${exception}\n`), document);
});

test("a fenced reply opens without its fence, an unclear one opens as the model wrote it", async t => {
  const fenced = fixture(t, { reply: `\`\`\`md\n${draft}\n\`\`\``, edits: [undefined] });
  await fenced.run();
  assert.equal(fenced.editors[0].text, draft);
  const unclear = fixture(t, { reply: `Here it is.\n${draft}`, edits: [undefined] });
  await unclear.run();
  assert.equal(unclear.editors[0].text, `Here it is.\n${draft}`);
});

test("a model that changes under the question is asked about again, and the lesson names the one that wrote it", async t => {
  const f = fixture(t, { answers: ["Company"], confirms: [() => { f.seen.model = { provider: "other", id: "big" }; return true; }] });
  await f.run();
  assert.match(f.asked[1], /^The model changed\. Draft a lesson\?\nCosts one model turn on other\/big/);
  assert.equal(f.turns.length, 1);
  assert.equal(f.sent("capture", 1).model, "other/big");
  const declined = fixture(t, { confirms: [() => { declined.seen.model = { provider: "other", id: "big" }; return true; }, false] });
  await declined.run();
  assert.equal(declined.turns.length, 0);
});

test("a session that changes during a save says the lesson may be saved", async t => {
  const f = fixture(t, { answers: ["Company"] });
  writeFileSync(join(f.cwd, "capture.slow"), "");
  const running = f.run();
  while (!existsSync(join(f.cwd, "capture.started"))) await new Promise(resolve => setTimeout(resolve, 10));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  f.reset();
  await running;
  assert.deepEqual(f.notices, [], "omp would wipe a notice this early");
  t.mock.timers.tick(2000);
  assert.deepEqual(f.notices, ["The lesson may be saved in Acme. Search Brain there before saving it again."]);
});

test("an answer a new entry rules out is asked for again", async t => {
  const company = entry(one, "Company retry", "/company");
  const f = fixture(t, {
    replies: {
      compare: [[0, similar([company])]],
      capture: [[4, similar([company, entry(two, "New retry")], { comparison: "proof-2", considered: [{ id: one, revision: 2, relationship: "duplicate" }] })], [0, recorded]],
    },
    answers: ["Project launch", "Company retry", "Same lesson", "Company retry", "Builds on it", "New retry", "Unrelated"],
  });
  await f.run();
  assert.match(f.asked.join("\n"), /Brain changed · 2 to compare/);
  assert.deepEqual(f.sent("capture", 2).considered.map(c => c.relationship), ["refines", "unrelated"]);
});
