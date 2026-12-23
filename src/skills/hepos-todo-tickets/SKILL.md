---
name: hepos-todo-tickets
description: Break a spec, a plan or the current conversation into small end-to-end tasks with their blocking edges, publish them under the plan on hepos Todo and ask for its approval. Use when a person asks to split work into tickets or tasks and hepos Todo is the tracker.
---

# Break the plan into tasks

Read the `{{skill:hepos-todo}}` skill first: it holds the commands and rules this one relies on.

## 1. Gather context

Start from the conversation. When the person names a plan, read it whole, with its comments. Tasks need a plan to
live under: without one, offer the `{{skill:hepos-todo-spec}}` skill. Explore the code if you have not, and use the
project's own words in every title.

Look for a prefactor that makes the work easier: make the change easy, then make the easy change.

## 2. Draft vertical slices

Each task is a **tracer bullet**: a narrow but complete path through every layer it touches (schema, API, UI,
tests), never one layer of the whole.

- It can be demonstrated or verified on its own.
- It fits one fresh context window.
- It ships as one pull request in one repository. A slice that crosses repositories becomes one task in each, the
  consumer blocked by the provider.
- Prefactoring comes first.

Give each task its **blocking edges**: the tasks that must finish before it can start, and only those. Name the
plan criteria it covers; together the tasks cover every criterion.

**Wide refactors are the exception.** One mechanical change whose **blast radius** spans the codebase (renaming a
column, retyping a shared symbol) cannot land green as a slice. Sequence it as **expand and contract**: add the new
form beside the old; migrate the call sites in batches sized by blast radius, each its own task blocked by the
expand; then delete the old form in a task blocked by every batch. When the batches cannot stay green alone, let
them share an integration branch and block one final task that integrates and verifies.

## 3. Check it with the person

Show a numbered list: each task's title, repository, board, what blocks it, and what it makes work end to end.
Ask which board each task goes on, whether the size feels right, whether each edge is a real one, and what to
merge or split. Iterate until they approve the breakdown.

## 4. Publish, then ask for approval

Follow "Publish a plan" in `{{skill:hepos-todo}}`: step 2 publishes the whole breakdown in one batch, blockers first,
and steps 3 and 4 ask the gate and wait for it. The person's answer in the console is what opens the tasks; their
"yes" to the breakdown here does not.

Write each task for somebody who never saw this conversation:

- `body`: what to build, as the behavior it makes work from the user's perspective, not a list of layers.
- `acceptance`: observable results, one `- [ ]` line each.

Leave out file paths and code, as in the spec.

Done when the full read of each task shows its board, edges, labels and criteria, and the person has the gate's
link and its answer or will answer later. After `approve`, the `{{skill:hepos-todo-implement}}` skill takes the tasks.
