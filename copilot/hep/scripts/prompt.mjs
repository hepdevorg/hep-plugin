import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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

// Exit without waiting for a hep that recall gave up on.
function finish(output) {
  if (!output) process.exit(0);
  process.stdout.write(`${JSON.stringify(output)}\n`, () => process.exit(0));
}

// Claude Code names who wrote a prompt in `source`. Versions that leave it out still
// wrap reports and messages from other sessions in these tags.
function written({ source, prompt }) {
  if (typeof prompt !== 'string') return false;
  if (source ? source !== 'user' && source !== 'sdk'
    : /^\s*<(?:task-notification|cross-session-message|agent-message|teammate-message)\b/.test(prompt)) return false;
  // The VS Code extension can put the open file or selection before a command.
  const typed = prompt.replace(/^(?:\s*<(ide_\w+)>[\s\S]*?<\/\1>)+/, '').trimStart();
  return !/^\/[\w-]+(?::[\w-]+)?(?:\s|$)/.test(typed);
}

const hash = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 32);

// What a session has seen is kept as hashes only, the last 256 of each kind. session-start
// removes the references' file on compaction, and any file a week after its last write.
function stateFile(session, kind = '') {
  const data = process.env.CLAUDE_PLUGIN_DATA;
  return data && /^[A-Za-z0-9-]{1,64}$/.test(session ?? '') ? join(data, 'sessions', session + kind) : '';
}
async function load(file) {
  return new Set((await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean));
}
async function save(file, seen) {
  const partial = `${file}.${process.pid}`;
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(partial, [...seen].slice(-256).join('\n'), { mode: 0o600 });
    await rename(partial, file);
  } catch {
    // Without state references only repeat.
  }
}

// References stay in the conversation, so a session needs each revision once.
async function unseen(session, refs) {
  const file = stateFile(session);
  if (!file || !refs.length) return refs;
  const seen = await load(file);
  const known = seen.size;
  const fresh = refs.filter(({ path, revision, state }) => {
    const key = hash(path, revision, state);
    return !seen.has(key) && seen.add(key);
  });
  if (seen.size > known) await save(file, seen);
  return fresh;
}

if (process.argv[2] === 'copilot') {
  // Copilot can send the expanded skill instructions instead of a user's task.
  if (typeof event?.prompt !== 'string' || event.agentId != null || event.agentType != null || event.parentAgentId != null ||
      /^The user explicitly invoked the "\/[^"]+" skill\b/.test(event.prompt) ||
      /^\/[\w-]+(?::[\w-]+)?(?:\s|$)/.test(event.prompt)) process.exit(0);
  const additionalContext = await recall(event.cwd, event.prompt);
  finish(additionalContext && { additionalContext });
} else if (event?.hook_event_name === 'UserPromptSubmit' && !event.agent_id && written(event)) {
  // Without a `source`, a scheduled prompt looks typed: compare it with those Claude scheduled.
  const scheduled = !event.source && stateFile(event.session_id, '.scheduled');
  if (scheduled && (await load(scheduled)).has(hash(event.prompt.trim()))) process.exit(0);
  const additionalContext = await recall(event.cwd, event.prompt, { select: refs => unseen(event.session_id, refs) });
  finish(additionalContext && { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } });
} else if (event?.hook_event_name === 'PreToolUse' && event.tool_name === 'Agent' &&
    // Auto mode denies a call changed after its review, and a fork has the conversation already.
    event.permission_mode !== 'auto' && event.tool_input?.subagent_type !== 'fork') {
  const { prompt } = event.tool_input ?? {};
  const reference = await recall(event.cwd, prompt, { quiet: true });
  // No permissionDecision: the call takes the same permission checks as without this hook.
  finish(reference && { hookSpecificOutput: { hookEventName: 'PreToolUse',
    updatedInput: { ...event.tool_input, prompt: `${prompt}\n\n---\n${reference}` } } });
} else if (event?.hook_event_name === 'PostToolUse' && typeof event.tool_input?.prompt === 'string') {
  // CronCreate or ScheduleWakeup, which /loop uses.
  const file = stateFile(event.session_id, '.scheduled');
  if (file) await save(file, (await load(file)).add(hash(event.tool_input.prompt.trim())));
  process.exit(0);
} else {
  process.exit(0);
}
