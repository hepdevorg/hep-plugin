---
name: hepos-todo-spec
description: Turn the current conversation into a spec and publish it as a plan on hepos Todo, without another interview. Use when a person asks to write, publish or save the spec of what was discussed and hepos Todo is the tracker.
---

# Write the spec

Synthesize what this conversation and the code already say; the interview is over. If a decision that shapes the
work is still open, name it and stop: the person settles it, takes it to the `{{skill:hepos-todo-grill-me}}` skill, or
tells you to go on, and then Further Notes lists it as open.

Read the `{{skill:hepos-todo}}` skill first: it holds the commands and rules this one relies on.

1. **Explore** the repository if you have not. Use its glossary's words throughout and respect its decision
   records in the area you touch.
2. **Sketch the test seams**: the public boundaries where the feature will be tested. Prefer existing seams, as
   high as possible and as few as possible; one is ideal. Check them with the person before writing.
3. **Write** two files outside the repository. The spec, from the template below, becomes the plan's body. The acceptance criteria become
   its acceptance: one `- AC-<n>: <text>` line each, a behavior a verifier who never saw this conversation can
   prove or refute. Together they cover every user story in scope.
4. **Publish** them as one plan, held until a person approves it: "Publish a plan" in `{{skill:hepos-todo}}`, step 1.
   Search for it first, by a word or two of its title: a spec that exists is updated, not published twice.
5. **Report** the plan's `url` and offer the `{{skill:hepos-todo-tickets}}` skill. Approval comes after the
   breakdown, so one answer covers both.

<spec-template>

## Problem Statement

The problem the user faces, from the user's perspective.

## Solution

The solution, from the user's perspective.

## User Stories

A long, numbered list covering every aspect of the feature, each as:

1. As an <actor>, I want <a feature>, so that <benefit>.

## Implementation Decisions

The modules to build or change and their interfaces, architecture, schema changes, API contracts, and
clarifications the person gave.

Leave out file paths and code: they go stale. Exception: a prototype's snippet that says a decision more precisely
than prose (a state machine, a schema, a type), trimmed to the part that decides and marked as from a prototype.

## Testing Decisions

The agreed seams, what makes a good test here (behavior a caller observes, never internals), and the tests in the
codebase to follow as prior art.

## Out of Scope

What this spec leaves out.

## Further Notes

Anything else a reader needs, including what is still unverified.

</spec-template>
