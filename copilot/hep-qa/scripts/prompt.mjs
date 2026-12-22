import { createHmac, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { optIn, recall } from './task-recall.mjs';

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

// Claude Code's own commands that send a prompt, for which no file can be found.
const bundled = new Set(('artifact-capabilities artifact-diagramming batch claude-api claude-approvals claude-in-chrome ' +
  'code-review dataviz debug deep-research design design-sync doctor eval-builder fewer-permission-prompts init loop motion ' +
  'plugin-authoring review run run-skill-generator security-review ship simplify slides steward update-config verify whiteboard ' +
  'workflow-authoring').split(' '));

// Only what is certainly a command: a typed path can start alike, as in "/tmp is full".
function command(prompt, cwd) {
  // The VS Code extension can put the open file or selection before a command.
  const typed = prompt.replace(/^(?:\s*<(ide_\w+)>[\s\S]*?<\/\1>)+/, '').trimStart();
  const [, name, scoped] = /^\/([\w-]+)((?::[\w-]+)+)?(?:\s|$)/.exec(typed) ?? [];
  if (!name) return false;
  if (scoped || name.startsWith('mcp__') || bundled.has(name)) return true;
  const defined = directory => existsSync(join(directory, 'commands', `${name}.md`)) ||
    existsSync(join(directory, 'skills', name, 'SKILL.md'));
  if (defined(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'))) return true;
  for (let directory = cwd; ; directory = dirname(directory)) {
    if (defined(join(directory, '.claude'))) return true;
    if (directory === dirname(directory) || existsSync(join(directory, '.git'))) return false;
  }
}

// Prompts Claude scheduled in this session are kept as keyed hashes, the last 256, in a file that
// session-start removes a week after its last write. The first line is the file's own key.
const sessionFile = /^[A-Za-z0-9-]{1,64}$/.test(event?.session_id ?? '') && process.env.CLAUDE_PLUGIN_DATA
  ? join(process.env.CLAUDE_PLUGIN_DATA, 'sessions', `${event.session_id}.scheduled`) : '';
const hash = (key, prompt) => createHmac('sha256', key).update(prompt.trim()).digest('hex').slice(0, 32);
const known = async () => (await readFile(sessionFile, 'utf8').catch(() => '')).split('\n').filter(Boolean);

async function rememberScheduled(prompt) {
  if (!sessionFile) return;
  const [key = randomBytes(16).toString('hex'), ...hashes] = await known();
  const partial = `${sessionFile}.${process.pid}`;
  try {
    await mkdir(dirname(sessionFile), { recursive: true, mode: 0o700 });
    await writeFile(partial, [key, ...hashes.slice(-255), hash(key, prompt)].join('\n'), { mode: 0o600 });
    await rename(partial, sessionFile);
  } catch {
    // Without state the prompt only gets references when it fires.
  }
}

// Claude Code keeps the jobs that outlive a session in the project.
async function scheduled(prompt, cwd) {
  if (sessionFile) {
    const [key, ...hashes] = await known();
    if (key && hashes.includes(hash(key, prompt))) return true;
  }
  try {
    const file = join(process.env.CLAUDE_PROJECT_DIR || cwd, '.claude', 'scheduled_tasks.json');
    if ((await stat(file)).size > 256 * 1024) return false;
    const { tasks } = JSON.parse(await readFile(file, 'utf8'));
    return tasks.some(task => typeof task?.prompt === 'string' && task.prompt.trim() === prompt.trim());
  } catch {
    return false;
  }
}

// Whether a person wrote the prompt. Claude Code names the writer in `source`. Versions that leave
// it out still wrap reports and messages from other sessions in tags; a scheduled prompt looks typed.
async function written({ source, prompt, cwd }) {
  if (typeof prompt !== 'string' || typeof cwd !== 'string' || command(prompt, cwd)) return false;
  if (source) return source === 'user' || source === 'sdk';
  return !/^\s*<(?:task-notification|cross-session-message|agent-message|teammate-message)\b/.test(prompt) &&
    !await scheduled(prompt, cwd);
}

if (process.argv[2] === 'copilot') {
  // Copilot can send the expanded skill instructions instead of a user's task.
  if (typeof event?.prompt !== 'string' || event.agentId != null || event.agentType != null || event.parentAgentId != null ||
      /^The user explicitly invoked the "\/[^"]+" skill\b/.test(event.prompt) ||
      /^\/[\w-]+(?::[\w-]+)?(?:\s|$)/.test(event.prompt)) process.exit(0);
  const additionalContext = await recall(event.cwd, event.prompt);
  finish(additionalContext && { additionalContext });
} else if (event?.hook_event_name === 'UserPromptSubmit' && !event.agent_id && await written(event)) {
  const additionalContext = await recall(event.cwd, event.prompt);
  finish(additionalContext && { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } });
} else if (event?.hook_event_name === 'PreToolUse' && event.tool_name === 'Agent' &&
    // Auto mode denies a call changed after its review, and a fork has the conversation already.
    event.permission_mode !== 'auto' && event.tool_input?.subagent_type !== 'fork') {
  const { prompt } = event.tool_input ?? {};
  const reference = await recall(event.cwd, prompt, { subagent: true });
  // No permissionDecision: the call takes the same permission checks as without this hook.
  finish(reference && { hookSpecificOutput: { hookEventName: 'PreToolUse',
    updatedInput: { ...event.tool_input, prompt: `${prompt}\n\n---\n${reference}` } } });
} else if (event?.hook_event_name === 'PostToolUse' && typeof event.tool_input?.prompt === 'string') {
  // CronCreate or ScheduleWakeup, which /loop uses.
  if (await optIn(event.cwd).catch(() => undefined)) await rememberScheduled(event.tool_input.prompt);
  process.exit(0);
} else {
  process.exit(0);
}
