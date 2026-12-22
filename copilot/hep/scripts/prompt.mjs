import { recall } from './task-recall.mjs';

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 1024 * 1024) process.exit(0);
}
let event;
try {
  event = JSON.parse(input);
} catch {
  process.exit(0);
}
const copilot = process.argv[2] === 'copilot';
if (copilot) {
  if (typeof event?.prompt !== 'string' || event.agentId != null || event.agentType != null || event.parentAgentId != null) process.exit(0);
  // Copilot can send the expanded skill instructions instead of a user's task.
  if (/^The user explicitly invoked the "\/[^"]+" skill\b/.test(event.prompt) ||
      /^\/[\w-]+(?::[\w-]+)?(?:\s|$)/.test(event.prompt)) process.exit(0);
} else if (event?.hook_event_name !== 'UserPromptSubmit' || event.agent_id) {
  process.exit(0);
}
const additionalContext = await recall(event.cwd, event.prompt);
// Exit without waiting for a hep that recall gave up on.
if (!additionalContext) process.exit(0);
process.stdout.write(`${JSON.stringify(copilot ? { additionalContext } :
  { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } })}\n`, () => process.exit(0));
