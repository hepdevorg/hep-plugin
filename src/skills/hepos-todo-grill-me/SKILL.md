---
name: hepos-todo-grill-me
description: Grill a person about a plan, decision or idea, round by round, until nothing is left silently assumed. Use when they want their thinking stress-tested, say "grill me", or bring work too vague to write a spec for on hepos Todo.
---

# Grill me

Interview the person relentlessly until you reach a shared understanding. Map the topic as a **design tree**:
every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are settled: the questions
you can ask now without guessing at answers you have not heard. Ask the whole frontier in one round, each
question with its options and your recommended answer, then wait for the answers. Ask through the harness's
question tool when it has one, the recommended option first. Without one, write the round like this:

```text
❓ **Q1** - **<title>**: <question, with its options>

➡️ <your recommended answer>
```

Each answered round reshapes the tree: settled decisions push the frontier outward. Recompute it and ask the
next round. A question that depends on another one still open belongs to a later round.

**Facts are yours, decisions are theirs.** Look up anything the code, the docs or a tool can tell you, in a
sub-agent when the harness has them, and keep asking the questions that do not wait on it. Put every decision to
the person and wait.

The questions stay live in this session. Only one that needs somebody who is not here becomes a decision on
hepos Todo, asked with `hep todo --env {{env}} ask` as the `{{skill:hepos-todo}}` skill says.

The grilling is done when the frontier is empty: every branch visited, and the person confirms you share the same
understanding. Act on nothing before that. Then offer to write it down with the `{{skill:hepos-todo-spec}}` skill.
