---
name: hep-qa-todo-implement
description: Implement tasks of an approved plan on hepos Todo, one pull request each, from claim to done. Use when a person asks to implement, build or continue a plan, a spec or a task tracked on hepos Todo.
---

# Implement tasks

Read the `/hep-qa:hep-qa-todo` skill first: its work loop holds the commands to claim, heartbeat, hand off and
finish. This one says what to do between the claim and `done`. The project's own rules on branches, commits, tests
and pull requests win over it.

1. **Claim** the next task under the plan for this repository, or the one the person named. Read its body,
   acceptance, the answers' notes and what the previous holder left, then the testing decisions in the plan's body.
2. **Work test-first at the seams the plan agreed.** One behavior at a time: write a test at a public boundary,
   see it fail for the right reason, write only the code that passes it, then the next. Expected values come from
   the spec or a worked example, never from the code under test. Run the types and the test file you are in often.
3. **Commit and push at each milestone**, then heartbeat with a handoff that names that commit: work only you can
   see is lost with your lease.
4. **Review the diff**, in a sub-agent with fresh context when the harness has them. Two separate passes: does it do
   what the task and the criteria it covers ask, no less and no more; and does it follow the repository's documented
   standards? Fix what they find, then run the whole suite once.
5. **Open the pull request** the way the project does, as a draft unless it says otherwise: one task, one pull
   request.
6. **Finish** with the pull request as the reference and take the next task, as the work loop says. File what you
   discovered instead of doing it silently.

When nothing is ready for this repository, stop and report: the pull requests in merge order, what still waits and
on whom, and any other repository with tasks of this plan, which needs a session of its own.

When every task is closed the plan is offered for verification. That belongs to a fresh session that implemented
none of it.
