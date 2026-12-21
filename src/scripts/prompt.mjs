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
if (event?.hook_event_name === 'UserPromptSubmit' && !event.agent_id) {
  const additionalContext = await recall(event.cwd, event.prompt);
  if (additionalContext) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }));
  }
}
