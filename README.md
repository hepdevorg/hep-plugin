# hep-plugin

The `hepos` plugin marketplace for Claude Code, omp, Codex and [GitHub Copilot CLI](#github-copilot-cli),
a plugin to copy for [Cursor CLI](#cursor-cli), the `hep` package for Pi, the `hep`
plugin for OpenCode, the `hep` power for Kiro and native plugins for Antigravity,
[Hermes Agent](#hermes-agent) and [OpenClaw](#openclaw). All include skills and support hepm's
tools, including Brain. hepos Gateway models work in all of them except Cursor CLI, Kiro and the
Antigravity App and IDE. In [Antigravity CLI](#antigravity) you set them up by hand, which we have checked
on hepos QA only.
Hermes and OpenClaw use explicit local commands instead of session-start notices. Terms are defined in
[GLOSSARY.md](GLOSSARY.md); the design is in the
[spec](https://github.com/hepdevorg/planning/blob/main/products/hep-plugin/spec.md).

## Install

You need a hepos workspace. For **hepm only**, install the plugin and use the harness's
[own sign-in](#hepm). You do not need the CLI, a different model provider or a Registry install.
For other services, run the Setup skill. It resumes at the first incomplete step, shows what
would change and asks first. Sign in privately in the harness or your own terminal, never in chat.

**No working model?** [Install hep](https://github.com/hepdevorg/hep-cli#install) if needed,
then run `hep doctor --harness omp --env prod` in a terminal. Substitute `claude-code`, `pi`,
`opencode`, `codex`, `copilot`, `cursor`, `kiro`, `antigravity`, `hermes` or `openclaw` as appropriate, `qa` for `hep-qa`, and add
`--omp-profile work` for a named omp profile. This is an offline check. Add `--probe` for
bounded authenticated reads with existing CLI credentials, not a paid model turn. Older hep:
use `hep status --json --env prod` for install details; it can contact services. Check live
connections and the selected model in the harness. A listed model does not prove inference.

The Setup and Doctor skills are instructions for the agent, so each use is a normal, paid model turn.
The checks above, `hep` in a terminal and the `/hep` panel of Claude Code, omp, Pi and OpenCode are not.

### Claude Code

Pick either door; both end in the same Setup.

**Plugin first**, from inside Claude Code:

```text
/plugin marketplace add hepdevorg/hep-plugin
/plugin install hep@hepos
```

From a shell, the same is `claude plugin marketplace add hepdevorg/hep-plugin` and
`claude plugin install hep@hepos`. Open `/mcp` to authenticate `plugin:hep:hepm`. Use `/hep:setup`
for CLI sign-in, the Gateway, approved Registry picks or Brain. Start a new session after changing
Claude Code settings.

**CLI first**, before Claude Code ever starts (no claude.ai login needed):

```sh
curl -q --proto '=https' --proto-redir '=https' -fsSL \
  https://github.com/hepdevorg/hep-cli/releases/latest/download/install.sh -o install.sh
sh install.sh
hep login
hep install --harness claude-code
```

`install.sh` verifies `hep` against the release's `SHA256SUMS` and puts it in `~/.local/bin`.
`hep install --harness claude-code` sets up the Gateway and its models, the Registry skills and agents
you pick, registers the `hepos` marketplace with auto-update and installs `hep@hepos` (through
`claude plugin`), then offers Brain for the repository you run it in.

The plugin never writes Claude Code settings: `hep` does every write, when you run Setup, and when it
refreshes the models (`hep install gateway --models-only`): every 6 h at a session start, and each time
you open `/hep` or press `r` there. It refreshes them only while Claude Code uses hep's sign-in, has just
this environment set up and nobody changed these settings by hand. `/model` shows new ones without a
restart. Third-party marketplaces don't update on their own; turn on auto-update for `hepos` in
`/plugin`, or, when the plugin tells you a release is out, run this in a terminal and then
`/reload-plugins` in Claude Code:

```sh
git -C ~/.claude/plugins/marketplaces/hepos pull --ff-only && claude plugin update hep@hepos
```

With `CLAUDE_CONFIG_DIR` set, use that directory instead of `~/.claude`. `claude plugin marketplace update hepos`
does not work here: this repository's commit IDs have 64 characters, and Claude Code 2.1.353 looks for
the old commit in a repository that only knows 40.

Where the Claude Code plugin works:

| Surface | Works | |
|---|---|---|
| Terminal, `claude -p` included | yes | |
| VS Code extension | yes | shares the terminal's user-scope install |
| Desktop app, local session | yes | shares the terminal's user-scope install |
| Desktop app, WSL session | no | plugins are unavailable there; run `claude` in the WSL terminal instead |
| Cloud session (claude.ai/code) | not from a local install | add the plugin to your account at [claude.ai/customize/plugins](https://claude.ai/customize/plugins). The hooks and skills that use `hep` also need it in that environment |

Claude Code asks before each Brain read and refuses it in unattended runs. After hepm is connected,
`/hep:setup` offers to allow the four read tools `brain_recall`, `brain_search`, `brain_related` and
`brain_get` (`hep install brain --harness claude-code`, in a hep that has it). Writes still ask. Without
hepm agents run `hep brain recall` instead, which those rules do not cover: Claude Code asks for it too, and
refuses it in `claude -p`, subagents included. To allow it, add `Bash(hep brain recall *)` to
`permissions.allow` in your user settings, or `Bash(~/.local/bin/hep brain recall *)` where `hep` is not on
`PATH`. It only reads.

`/hep` (`/hep-qa` on QA) opens the same panel as in [omp](#omp), beside the transcript or above the prompt in a
narrower terminal: your spending first, then what needs you, then Brain and the connections. It makes no
model request, and nothing it shows is sent to the model. Add `doctor`, `setup`, `workspace`, `registry` or
`brain` to open it on that row. In a terminal, arrow keys and Tab move, Enter does what the row offers, →
shows its details, `r` reads everything again, and Esc goes back or stops the step under way. In the Desktop
and VS Code apps you click, and there are buttons for details, refresh and back. What omp's section says about
spending, Brain setup, approvals and workspaces holds here too. In Claude Code:

- **hepm:** *Sign in* asks, opens your browser and brings the tools into the running session. Newer versions
  of Claude Code then ask whether that sign-in was you; choose Yes. If you press Esc and finish in the
  browser later, that question still comes and the row then changes by itself. After a No, only Claude
  Code's own `/mcp` can sign in for the rest of that session. A plugin cannot list MCP servers or reconnect
  one, so *Manage* opens Claude Code's `/mcp`.
- **No browser:** while a sign-in waits, its address is already in your clipboard, so you can paste it in
  any browser. `c` copies it again and `a` shows it: below the panel, or alone in the window where there is
  no room below, and Esc brings the panel back. A mouse selection in Claude Code gives the whole address.
  With an unsent draft, Claude Code then leaves the keys in the prompt: Ctrl+X then Tab moves them back to the panel.
  What omp's section says about the clipboard holds here too.
- **Gateway:** *Set up* lists the files, asks, and runs `hep install gateway`. The running session uses it
  without a restart. You choose the model in Claude Code's own `/model`, which the panel opens.
  Claude Code does not say whether the Gateway answers, so the panel counts it as fine only after hep heard from
  it with the same sign-in or key.
- **Workspace:** Claude Code's Gateway uses hep's sign-in, so it follows a switch within ten minutes, unless it
  uses a workspace key.
- **Brain:** the details say whether your own settings let the agent read Brain without asking, and
  *Allow Brain reads* adds those rules after a question (`hep install brain`).
- **Updates** is there only when a newer plugin or hep is out. *Update* asks, installs the plugin and runs
  `/reload-plugins`, which waits until the session is idle; the conversation goes on. hep itself you update in a terminal.
- **Session** is what Claude Code says the session costs at list prices. It gives plugins no token count.
- hep gets one signal to stop and time to finish, also when you reload plugins or quit Claude Code. A panel
  opened meanwhile says that the workspace switch is still finishing.
- There is no Lesson row, and Registry picks need hep's picker in a terminal.

The panel is an optional [mod](https://code.claude.com/docs/en/plugins/mods/overview), code that runs in
Claude Code with your permissions; `claude plugin validate` on the plugin lists what it calls. It needs
Claude Code 2.1.337 or later. 2.1.336, and `claude -p`, print the same facts as text that Claude does not
read; 2.1.333 to 2.1.335 only say that a newer version is needed. Where mods are off (an older version, `disableAllHooks`, `--safe-mode`, `--bare`, or your
organization's policy) there is no `/hep`, and Claude Code can take that text as an ordinary prompt. The
skills keep working, and `/hep:doctor` or `hep doctor --harness claude-code --env prod` in a terminal
answers the same question. Anthropic documents panels for the Desktop app's local sessions and for the VS
Code extension 2.1.299 or later, where you click instead of pressing keys; we have tested the terminal.
Desktop's WSL sessions load no plugins.

### omp

omp installs the same marketplace natively, from a shell:

```sh
omp plugin marketplace add hepdevorg/hep-plugin
omp plugin install hep@hepos
```

(`/marketplace add hepdevorg/hep-plugin` and `/marketplace install hep@hepos` inside omp). omp reads
the marketplace's omp catalog, `.omp-plugin/marketplace.json`, which installs `omp/hep`: the skills
named `hep-<skill>`, hepm and a session-start extension. Plugins are per omp profile: run both commands
once in each profile (`omp --profile <name> plugin …`, or with `OMP_PROFILE` set). Start omp in that
profile and open `/hep` (`/hep-qa` on QA), which signs in to hepm and the Gateway and can set the Gateway
up. The same steps exist as omp commands: `/mcp test hep:hepm`, `/mcp reauth hep:hepm`, `/login hep`
and `/switch`. `/skill:hep-setup` targets this profile for the Gateway and Registry agents. Restart the
same profile after installing or changing the Gateway extension.

The panel shows your spending first, then what needs you, then Brain and the connections. It
works before you choose a model and makes no model request. Add `doctor`, `setup`, `workspace`,
`registry` or `brain` to open it on that row. With a draft open, use Ctrl+Alt+H (QA: Ctrl+Alt+J) in a
terminal that delivers the chord. Arrow keys move, Enter does what the row offers, → shows its details,
`r` reads everything again and Esc goes back or stops the step under way. Opening it and `r` only read:
they never reconnect an MCP server, and the other rows stay usable meanwhile.

The headline says "Nothing needs you" only when nothing known is wrong and everything that matters has an answer. Otherwise
it counts what needs you, or names what nobody could check. Something you may not see, turned off or did
not set up is no alarm; its row says so. A budget that is used up, also a shared one, is named there too. What has
not answered after 12 seconds counts as not checked.

- **It does the step itself where omp lets it.** It asks first when a step opens your browser to sign in,
  writes files, spends a model turn, shares something, reconnects hepm or changes a setting other terminals
  use. Every question starts on Cancel. On an omp without the needed API it puts the command in the prompt
  instead, never over a draft. Over SSH or without a display it opens no browser.
- **Approvals, Decisions and Brain:** Enter opens the page in your browser, copies its address and says so on the
  panel. Where Brain has to be set up or repaired, Enter does that first. → shows the other steps, such as *Check
  files*. *Open in the browser* in the details of Spend works the same way.
- **No browser:** after you agree to a sign-in, or when no browser opens for a page you chose, the
  address is in your clipboard and the panel says so. It uses this computer's own program (`pbcopy`,
  `wl-copy`, `xclip`, `xsel`, or `clip.exe` under WSL). Over SSH or without one it asks your terminal to copy;
  a terminal does not confirm that, so the panel says "sent". Inside tmux, tmux knows whether you are there
  over SSH. During a sign-in, `c` copies again and `a` shows the address alone on the screen, so that you can
  select it in one piece. `a` is there too when a page could be neither opened nor copied, and when
  you press Enter again after "sent". Opening or refreshing the panel never touches the clipboard.
- **hepm:** signing in uses omp's own OAuth and brings the tools into the running session. The panel does
  this only for the server name and address the plugin ships. *Reconnect* and *Try again* restart the
  connection for every omp session that shares it. omp may ask your model once for a one-line
  hint when more than a dozen tools arrive, as it does after `/mcp reauth`.
- **Gateway with a key** (`hep install gateway --auth key`): the row says so and offers no sign-in.
- **Brain:** *Set up* suggests the project that matches the repository, names the workspace and the files,
  asks once, runs `hep brain init` and `hep brain sync`, and lists what to commit and what Git ignores. It
  never replaces a `.brain.yaml`. The workspace is that of the credential `hep brain` uses, which a stored
  key can make another one than hep's sign-in. A hep with `hep brain --workspace` refuses to write from any
  other. With an older hep the panel checks right before each write, cannot prevent a switch in another
  terminal just after that, and checks once more afterwards to warn you.
- **Spend** shows what hepos charged and, beside it, BYOK: your own keys and subscriptions plus the
  workspace's key. The two are never added up. "~" marks an estimate at list prices, not a bill, and "+" an
  amount that leaves something out. Enter opens a table by day, month and model. A Gateway or hep that does
  not report this yet shows only what hepos charged. *Session* is omp's own count, with subagents; it says
  when the session, or part of it, went around hepos. omp keeps no usage there of subagents in the
  background, nested ones or ones an eval cell started, so "+" marks the count then.
- **Colors and emoji** follow your theme. With `NO_COLOR` or `TERM=dumb` there are none, and without a UTF-8
  locale or with omp's ASCII symbols there are no emoji. The dotted lines between sections go with the
  emoji. The words say everything without them.
- **Approvals, decisions and spending** come from `hep overview`. With an older hep those rows are absent.
  A part that did not answer says so instead of showing a number.
- **Workspace:** a switch affects every CLI terminal of that environment, not the Gateway or hepm. After
  one you cancel midway, nothing is said about the workspace until hep has ended.
- **Registry agents** still need hep's picker in a terminal, because hep has no other list of them.

Only hep and omp write configuration. No panel opens in automation.

The **Lesson** row (`/hep brain`) saves a lesson from the session to Brain. It needs `.brain.yaml` in the
checkout and a hep with `brain capture`; otherwise it offers `/skill:hep-brain`. After you agree, one model
turn drafts a title, trigger, remedy, evidence and exception from the conversation. You edit the draft,
then pick who can read it: the project, the company or only you. The panel warns about likely secrets,
personal data, dates and links, but Brain makes the final check. Brain compares a shared lesson with
existing entries and you classify each similar one. "Recorded" means provisional, not accepted. The send
question names the workspace, and the panel checks it again before each request. A hep without
`hep brain --workspace` cannot notice a switch in another terminal just after that check.
Canceling before you confirm sends nothing to Brain, and your unsent prompt stays as it was. omp keeps
neither the draft nor the cost of that turn in the session, because it would record both together.

The plugin never writes omp's configuration: `hep` does. omp upgrades a marketplace plugin when the
catalog's version changes. `upgrade` alone can reinstall the cached version. Run
`omp plugin marketplace update hepos && omp plugin upgrade hep@hepos`
(`omp --profile <name> plugin …` for a named profile) when the plugin tells you a release is out, or
set `marketplace.autoUpdate: auto` in omp's settings to upgrade at start (omp refreshes catalogs older
than a day). If expired access left a cached Gateway catalog, the first successful Gateway
response asks omp to refresh just that provider. It never repeats the model request.

### Pi

Pi (1.5.2 or later) installs the repository itself as a Pi package; its root `package.json` loads
`pi/hep`:

```sh
pi install git:github.com/hepdevorg/hep-plugin
```

The install follows `main`. When the plugin says that a new version is out, run
`pi update --extensions` in a terminal and restart Pi.

Run `/hep` (`/hep-qa` on QA) for the same panel as omp, without the Lesson row. Opening it makes no
model request. It asks Pi to list your hepos models, which shows whether the Gateway sign-in works.
With a workspace key, hep tries the key instead. Whatever nobody could check, the panel names instead of saying
that nothing needs you. From there you can:

- **hepm:** sign in or connect again. After your yes the panel runs Pi's own `/mcp login hepm` or
  `/mcp reconnect hepm`, and only while Pi is idle. Pi does not tell extensions when a connection drops
  later, so the row says when hepm last answered, and an hour later it counts as not checked. If you
  reconnect while hepm has tools, Pi reports the result in its chat.
- **Gateway:** set up hepos models, reload Pi and choose a model for this session. Pi gives extensions no
  Gateway sign-in: the panel puts `/login hep` (`/login hep-qa-infra` on QA) in the prompt, and you press
  Enter. With a workspace key it needs no sign-in. To use a hepos model in new sessions too, run `/model` and press Ctrl+S on it.
- **Approvals, Decisions, Brain and Spend:** open their pages in your browser and copy the address, as in
  [omp](#omp).

A reload waits up to five seconds for the models and hepm. If hepm takes longer, its row updates when
it connects. In a terminal, `pi mcp` does not see hepm, because it loads no extensions. hepm in your own
`mcp.json` takes precedence over the plugin's. Registry installs skills only, through hep's terminal
picker. `/skill:hep-setup` does the same setup in the chat, with your model.

To remove everything, first sign out inside Pi with `/mcp logout hepm` and `/logout` (choose hepos
Gateway). Then quit Pi and run in a terminal:

```sh
hep uninstall gateway --harness pi --env prod
hep uninstall registry --harness pi --env prod
pi remove git:github.com/hepdevorg/hep-plugin
```

Skip what you never installed. On QA use `/mcp logout hepm-qa`, `--env qa` and
`pi remove git:github.com/hepdevorg/hep-plugin@pi-qa`.
`pi remove` alone leaves the Gateway extension and both sign-ins, so hepos models keep working.

### OpenCode

OpenCode (2.1 or later) installs the plugin from the repository, following `main`:

```sh
opencode plugin add 'github:hepdevorg/hep-plugin#main::path:opencode/hep'
```

It installs `opencode/hep`, whose server part (`server.ts`) adds the skills `hep-setup` and so on
(mention one as `@hep-setup`), hepm and the session start. Its terminal part (`tui.ts`) adds the panel. Because
the target names the branch `main`, OpenCode updates both on its own: it checks at server start and every 24
hours, installs the new commit and reloads the plugin, keeping the previous one if the new one fails to load.
`opencode plugin update` does it now.
It lists the plugin by commit in `/plugins`, not by version.

In OpenCode's terminal app, `/hep` (`/hep-qa` on QA, also in the command palette) opens the same panel as in
[omp](#omp), without the Lesson row. It needs OpenCode 2.3 or later and makes no model request when it opens.

- **hepm and the Gateway:** sign in to each through OpenCode's own sign-in. The Gateway row also sets hepos models up,
  and OpenCode loads them without a restart. To choose a model or manage hepm, the panel opens OpenCode's `/models`
  or `/mcps`. Over SSH it leaves the sign-ins to `/mcps` and `/connect`, which take the address your browser ends on.
  The Gateway row follows the newest answer from hepos. If your last message was refused, it says why and what to do.
  With hep v0.1.26 or later, opening the panel and `r` also list the hepos models again. An older one lists them
  when OpenCode starts and when you sign in, and v0.1.25 also in a new session after half an hour.
- **Another folder:** the panel is about the folder of the open session, and begins again when that changes.
- **A server on another computer** (`opencode --server`): the panel shows the model, the Gateway and hepm there. It
  does not run the hep on your computer or read its files instead, so spending, approvals, workspace and Brain stay
  unknown. Both computers need the plugin.

Without the panel, sign in to hepm in `/mcps`. For hepos models run `@hep-setup` or
`hep install gateway --harness opencode`. Then open `/connect`, type `hep` and choose **hepos Gateway** to sign in,
and `/models` to choose a model. As in omp, hep's Gateway plugin lists the models live, so there is no Model refresh.

OpenCode shows you no notice from a plugin. What this one has to say goes to the agent, with the first
message of a session, and the agent is asked to pass it on.

To remove everything, sign out first, while the plugins are still there. In a terminal:

```sh
opencode mcp logout hepm
opencode auth logout hep
hep uninstall gateway --harness opencode --env prod
opencode plugin remove 'github:hepdevorg/hep-plugin#main::path:opencode/hep'
```

With several hepos Gateway accounts, repeat `opencode auth logout hep` for each. **This does not end every
sign-in at hepos:** only an account that OpenCode has used since it started is signed out there too. Sign the
others out in [hepos Accounts](https://app.accounts.hep.dev/profile#harness-sessions), under **Profile and
sign-in**, which lists each of them.

### Codex

Codex (0.164 or later, the oldest hep sets up) installs the same marketplace natively, from a shell:

```sh
codex plugin marketplace add hepdevorg/hep-plugin
codex plugin add hep@hepos
```

(or `/plugins` inside Codex once the marketplace is added). Codex reads the marketplace's Codex catalog,
`.agents/plugins/marketplace.json`, which installs `codex/hep`: the skills `hep:setup` and so on (Codex
prefixes a plugin's skills with its name; mention one as `$hep:setup`), hepm and three hooks: SessionStart,
SubagentStart and PostToolUse. Typing `$hep` lists `hep doctor` and `hep setup` first.

Codex runs a plugin's hooks only once you trust them: at the next start it says hooks need review. Choose
**Review hooks**, or open `/hooks`, and trust `hep`'s three. **Codex asks again after every update of the
plugin**, also when the hooks did not change, and runs none of them until you answer.

Sign in to hepm next: Codex shows only "⚠ 1 warning" when it is signed out. Run `/mcp login hepm` in Codex;
`/mcp verbose` shows the state. Over SSH or without a browser, run this in a terminal. It prints the
address, and you paste back the one your browser ends on:

```sh
codex mcp login hepm --no-browser
```

hepm can still be connecting when you send the first message. Its tools then appear at the agent's next
step, or with your next message.

`$hep:setup` sets up the rest. Gateway setup preserves the default provider unless you choose to change it.
After changing settings start `codex --profile hep` (or plain `codex` if already the default).
Codex 0.166+ handles Gateway login in the browser; 0.164 and 0.165 use hep's sign-in. Check `/status`.
**Choose the right workspace at that sign-in:** Codex has no way to change the Gateway's workspace or account
later. No command ends its Gateway sign-in, and `codex logout` leaves it in place.

The plugin never writes Codex's configuration: `hep` does, and `codex plugin add` enables the plugin in
it. Codex refreshes Git marketplaces in the background at start and reinstalls their installed plugins
when the marketplace moved, so a release reaches you at a later start; `codex plugin marketplace upgrade
hepos` fetches it now, then restart Codex. Codex shows you the plugin's update notices with your first
message, and an ended sign-in where Codex uses hep's; everything else it has to say goes to the agent. Codex reads the workspace's models live from the Gateway
(`<gateway>/v1/codex/models`), so there is no Model refresh.

To remove everything, sign out of hepm first, while Codex still knows it. In a terminal:

```sh
codex mcp logout hepm
hep uninstall gateway --harness codex --env prod
codex plugin remove hep@hepos
codex plugin marketplace remove hepos
```

If the first command answers "failed to delete OAuth tokens from keyring", there is no system keyring and
Codex keeps the sign-in in a file: `codex mcp logout hepm -c 'mcp_oauth_credentials_store="file"'` removes it.
The Gateway sign-in stays with Codex, as above.

### GitHub Copilot CLI

Copilot CLI (1.0.129 or later) installs the same marketplace natively, from a shell:

```sh
copilot plugin marketplace add hepdevorg/hep-plugin
copilot plugin install hep@hepos
```

It reads `.github/plugin/marketplace.json`, which installs `copilot/hep`: the skills `/hep:hep-setup`
and so on, hepm, a session start and opt-in [task recall](#automatic-task-recall). The skills keep the
`hep-` prefix because a personal skill named `setup` would otherwise hide the plugin's.

**Sign in to hepm.** Copilot CLI opens the sign-in page in your browser by itself, at every interactive start,
until you have signed in. `/mcp auth hepm` opens it again. If you don't want hepm, for example because you only
want the models, run `copilot mcp disable hepm` in a terminal; `copilot mcp enable hepm` undoes it.

Copilot CLI asks before a Brain read, and lets you allow it for the repository. An unattended run
(`copilot -p`) cannot ask, so allow it there with `--allow-tool='hepm(brain_recall)'`.

For the workspace's models run `/hep:hep-setup`, or in a terminal:

```sh
hep login
hep install gateway --harness copilot
```

Restart Copilot CLI. Choose a model by its full name: `/model hep/<id>` for this session, or `/config model
hep/<id>` as the default. The list that `/model` alone opens shows names without their provider, so a
hepos model can look the same as one that GitHub bills. Claude models are under `hep-messages/<id>`. Until you
choose, Copilot CLI stays on its own default, which can be a model GitHub hosts and bills. hep adds its entries to your `providers.json` and leaves your own
providers alone; the file holds no credential. The session start refreshes the models at most every
6 h. `hep install registry --harness copilot` installs approved skills and agents.

Update with `copilot plugin update hep@hepos`, then restart. To update by itself at each start, add
`"autoUpdate": true` to the `hepos` entry under `extraKnownMarketplaces` in `~/.copilot/settings.json`.

To remove everything, first choose another default model with `/config model` if yours is a hepos one, or
Copilot CLI will ask for a model that is gone. Then run in a terminal:

```sh
hep uninstall gateway --harness copilot --env prod
hep uninstall registry --harness copilot --env prod
copilot plugin uninstall hep@hepos
copilot plugin marketplace remove hepos
rm -rf ~/.copilot/plugin-data/hepos
```

Skip what you never installed. This leaves hepm's sign-in, because Copilot CLI has no command that ends it.
Sign it out in [hepos Accounts](https://app.accounts.hep.dev/profile#harness-sessions), under **Profile and
sign-in**. Its files are in `~/.copilot/mcp-oauth-config/`, together with those of your other MCP servers.

### Cursor CLI

This covers the `cursor-agent` command whose `--version` starts with a year, such as `2026.12.15`. Cursor now
calls it the legacy CLI. **Grok Build, its successor, is not supported yet.** If `cursor-agent --version`
starts with `2.`, that command runs Grok Build; `cursor-agent update --channel cursor` switches back.

Cursor cannot add this repository as a marketplace: it accepts only commit IDs of 40 characters, and this
repository's have 64. Copy the plugin instead:

```sh
git clone https://github.com/hepdevorg/hep-plugin
mkdir -p ~/.cursor/plugins/local
cp -R hep-plugin/cursor/hep ~/.cursor/plugins/local/hep
```

It must be a copy: Cursor ignores a link to the checkout. Every new session then has the skills `/hep-setup` and
so on, hepm and a session start. In an Enterprise team an administrator may have to allow local plugins.

To update, pull and copy again from the same directory, then restart Cursor CLI:

```sh
git -C hep-plugin pull --ff-only
rm -rf ~/.cursor/plugins/local/hep
cp -R hep-plugin/cursor/hep ~/.cursor/plugins/local/hep
```

**Sign in to hepm once in each repository and worktree.** Open `/mcp list`, select `hepm` and choose Login.
Cursor keeps this sign-in per repository, and says nothing when another one lacks it: hepm's tools are just not
there. While you are signed in the menu has no Login, so to change the workspace choose Logout first.
`cursor-agent mcp` in a terminal does not list a plugin's servers. `hep install registry --harness cursor`
installs approved skills.

Cursor CLI does **not** get hepos models: it has no setting for another model provider. Nor does it
get Registry agents, which only Cursor's editor reads from your home directory, or automatic task
recall, because it does not run a prompt hook that only a plugin declares.

To remove everything, sign out of hepm first, in each repository: `/mcp list`, `hepm`, **Manage Server**,
Logout. Then run in a terminal:

```sh
hep uninstall registry --harness cursor --env prod
rm -rf ~/.cursor/plugins/local/hep ~/.local/state/hep-plugin/cursor-hep
```

Skip the first line if you never installed Registry skills.

### Kiro

Kiro installs `kiro/hep` as a power, an [Agent Plugins](https://agent-plugins.org/) 1.1 package
(`plugin.json`, `mcp.json`, `hooks.json`, `skills/` and Kiro's `dev.kiro/INSTRUCTIONS.md`). In Kiro IDE,
open the Powers panel, choose **Add Custom Power**, then **Import power from a repository URL** (called
**Import power from GitHub** before Kiro IDE 1.4.236), and enter:

```text
https://github.com/hepdevorg/hep-plugin/tree/main/kiro/hep
```

Kiro CLI installs a power only by catalog name or from a local directory, so there clone the repository
and install from the clone, in a terminal. In a chat, `/powers install` needs the full path: it does not
understand `~`.

```sh
git clone https://github.com/hepdevorg/hep-plugin
kiro-cli powers install "$PWD/hep-plugin/kiro/hep"
```

The power brings the skills `/hep-setup` and so on, hepm as `power-hep-hepm` and a SessionStart hook. In
Kiro CLI the skills are always there; Kiro IDE activates the power when you mention hepos, hep or hepm.

**Sign in to hepm.** Kiro CLI says "power-hep-hepm requires OAuth": press **Ctrl+Y**, or run `/mcp` and press
Enter on the server. It opens no browser. It prints an address and copies it; open that yourself. When a
sign-in has ended it looks the same. To choose another workspace, press Ctrl+A on the server in `/mcp` and
open the new address. In Kiro IDE the MCP Servers view of the Kiro panel shows the server; we have not
tested the sign-in there.

Kiro runs a power's hooks only in Kiro CLI 3.9.0 or later (V3 sessions), and not in a workspace an ACP
client opens as untrusted. It shows you nothing of what a hook says: the text goes to the agent, which is
asked to pass it on. Elsewhere, Kiro IDE included, start `/hep-setup` yourself. CLI setup and Brain are
optional.

- **Unattended runs** need `kiro-cli chat --v3 --no-interactive`. Without `--v3` that command uses Kiro's older
  engine, which has neither hepm nor the skills.
- **Brain reads:** Kiro asks before each hepm tool. Choose **Create allow rule** when it asks for
  `hepm/brain_recall`, and it stops asking for that one.
- **Models:** Kiro keeps its own. hep has no Gateway install for it.
- **Registry skills:** hep has no Registry install for Kiro, but Kiro CLI 3.7.1 or later reads
  `~/.agents/skills`. The skills that `hep install registry` installs there for omp, Codex, OpenCode, Pi,
  Copilot CLI or Cursor CLI therefore reach Kiro too. Registry agents do not.

Powers follow `main`. For a power installed from a clone, run `git pull` in the clone and
`kiro-cli powers install` with the same path again; it replaces the installed copy. For one that Kiro IDE
imported, use **Check for updates** on it in the Powers panel, then **Install updates**.

To remove it, run `kiro-cli powers uninstall hep`. Kiro lists the power as `hepos`, but its name is `hep`.
What stays is `~/.local/state/hep-plugin/kiro-hep`, `~/.kiro/powers/data/hep` and Kiro's record of the hepm
sign-in.

### Antigravity

Antigravity installs `antigravity/hep`, a native Antigravity plugin. With Antigravity CLI (1.0.7 or later):

1. In a terminal:

   ```sh
   agy plugin install https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep
   ```

2. **Sign in to hepm.** Only the installer's last line mentions it; Antigravity itself does not. Run `/plugin`, expand `hep` under
   Installed and choose **Sign in**. Open the address and paste the code from the page back into the prompt.
   In the App use the plugin's page under **Plugins > Installed**.
3. Optional: `/hep:hep-setup` helps with hep itself, hepos models in the CLI, and Brain.

Use the whole address, with `/tree/main/antigravity/hep`. The repository's own address installs the same
plugin, but copies the whole repository. It used to install Claude Code's versions of `hep` and of the hepos
team's `hep-qa`. If your skills are called `/setup` and `/doctor`, you have those: run
`agy plugin uninstall hep-qa` and then step 1 again.

The plugin lands in `~/.gemini/config/plugins/hep`, where the Antigravity App, CLI and IDE all read it: the
skills `/hep:hep-setup` and so on, hepm (`mcp_config.json`, shown as `hep_hepm`) and a SessionStart hook
(`hooks.json`), which runs in the App, the CLI and the IDE. Its notices go to the agent, not to you. Typing
`/hep-setup` in the CLI completes to the full name; `agy -p` needs `/hep:hep-setup` in full.

- **After a sign-in ends** hepm's tools just disappear. `/plugin` then says "needs sign-in": sign in again.
- **Another workspace:** in `/plugin`, expand `hep`, choose **Sign out**, confirm with `y`, then **Sign in** and
  choose the workspace.
- **Brain reads:** Antigravity asks before each one, and refuses it with `agy -p`. To allow just the reads,
  add this to `~/.gemini/antigravity-cli/settings.json`:

  ```json
  { "permissions": { "allow": ["mcp(hep_hepm/brain_recall)", "command(hep brain recall)"] } }
  ```

  The second rule is for the shell command agents use without hepm. Do not choose "always allow" in
  Antigravity's own question for it: that covers every command that starts with `hep`, also those that write.
- **Registry skills:** hep has no Registry install for Antigravity, but the CLI (1.5.16 or later) reads
  `~/.agents/skills`. The skills that `hep install registry` installs there for omp, Codex, OpenCode, Pi,
  Copilot CLI or Cursor CLI therefore reach it too. Registry agents do not.
- **hepos models, only in the CLI:** the App and the IDE cannot use another model service. In the CLI it
  takes a workspace key with `gateway.read` and `gateway.execute`, from **Workspace > API keys** in hepos
  Accounts. hep does not set this up. In `~/.gemini/antigravity-cli/settings.json`, name each model that is
  not Google's by its full ID:

  ```json
  {
    "modelProvider": "gemini",
    "customModelsConfig": {
      "customModels": {
        "opus": { "modelName": "anthropic/claude-opus-5-5", "label": "Claude Opus (hepos)" }
      }
    }
  }
  ```

  Then set two variables. The last line waits for the key: paste it and press Enter. It is not shown.

  ```sh
  export GOOGLE_GEMINI_BASE_URL=https://gw.llm.hep.dev GEMINI_API_KEY
  read -rs GEMINI_API_KEY
  ```

  Start `agy` in the same terminal and choose the model in `/model`. The CLI then uses the key instead of your Google account for every model, Google's included, and web
  search needs `gemini-3.1-flash-lite` enabled in the workspace. **We have checked this with Antigravity CLI
  1.6.1 on hepos QA (`https://gw.llm.qa.hep.dev`), not yet on production.**

The plugin follows `main`: run the same `agy plugin install` again to replace the installed copy with the
latest commit, then start a new conversation. To remove it, choose **Sign out** in `/plugin` first, because
uninstalling keeps the sign-in, then run `agy plugin uninstall hep`.

`agy plugin validate --strict antigravity/hep` passes without the warnings Antigravity gives
repositories that mix several tools' files in one plugin.

### Hermes Agent

[Hermes Agent](https://hermes-agent.nousresearch.com/docs/developer-guide/plugins/) (1.0.8) installs from
this repository in a terminal, in the profile you intend. It keeps commands and
[model providers](https://hermes-agent.nousresearch.com/docs/developer-guide/model-provider-plugin/) in
separate plugins, so there are two:

```sh
hermes plugins install hepdevorg/hep-plugin/hermes/hep
hermes plugins install hepdevorg/hep-plugin/hermes/hep/provider
hermes hep doctor
```

Hermes warns about a source outside its own index and asks whether to enable the first one; **the
provider is active as soon as it is installed**. Update both, then restart Hermes:

```sh
hermes plugins update hep && hermes plugins update hep-gateway
```

These installs **follow `main`, not hep's releases**: Hermes pins only 40-character commit IDs, and this
repository's have 64. For the same reason `hermes plugins check-updates` says "unknown: provenance drift" about
both and advises a reinstall. Ignore that; the update command above works.

`hermes hep setup` and `hermes hep workspace` work without a model in the default in-process
plugin mode. In chat, `/hep` provides guidance only. Type `/hep:hep-setup` or `/hep:hep-doctor` in a chat to
have Hermes go through it with you.

For models use **one** credential, a key or [hep's sign-in](#private-provider-access):

- **A key:** run `hermes model` and choose **hepos Gateway**. It asks for the scoped `HEPOS_GATEWAY_API_KEY`
  without showing it.
- **hep's sign-in:** run `hep login --env prod` and `hermes config set HEPOS_HERMES_AUTH login`. If a key is set,
  remove it with `hermes config unset HEPOS_GATEWAY_API_KEY`: **with both, Hermes sends the key**, and uses the
  sign-in only when the key is refused. `hermes hep gateway` tells you when both are set.

Hermes stores the key and this setting per profile; for another one, use `hermes -p <name> config set …`. The
sign-in itself is not per profile: it belongs to your user on this computer, so **every profile that uses it has the
same account and workspace**. For another workspace, give the profile a key of its own. **After a change run
`hermes gateway stop`.** Hermes keeps running in the background and can go on sending a key you removed. For the same
reason, `export` instead of `hermes config set` often does nothing.

`hermes hep gateway models` lists your models. In chat, `/model <full-id> --provider hep --session` changes the
model for this session, and `--global` makes it the default. With hep's sign-in the list that `/model` alone opens
does not show hepos, even while you use one of its models.

When hep's sign-in has ended, you see "No usable credentials found for provider 'hep'" with the command that helps,
or "Hermes isn't configured yet" when hepos is not your default. Run `hep login --env prod` again. You need no key,
although Hermes also asks for one.

**A key that you add with `hermes auth add hep` is not used**, although Hermes suggests that command: Hermes would send
it for every profile without one of its own. `hermes hep gateway` tells you when there is one, and
`hermes auth remove hep 1` removes it, in the profile where you added it.

Use the provider's own endpoint. Don't combine it with `--base-url` or a custom alias. Hermes can probe a
user-supplied endpoint before provider request hooks run.
For tools, inspect `hermes mcp list` first. Only if absent, in a private terminal run
`hermes mcp add hepm https://gw.mcp.hep.dev/ --auth oauth` and complete consent. Hermes then asks which tools to
enable. **If nothing happens after your answer, press Enter again**; if you quit there, hepm is not added.
Don't continue without authentication. Run `hermes mcp test hepm` and check the tools in a fresh session.

When hepm's sign-in has ended, its tools are gone without a message. Sign in again and stop Hermes's background
process, which otherwise tries hepm again only after minutes. Then start a new session:

```sh
hermes mcp login hepm
hermes gateway stop
```

`hep install registry --harness hermes` installs approved skills into the profile's `skills` directory.
If `hermes profile use` saved another profile, set `HERMES_HOME` to its directory first; hep refuses otherwise.

To remove everything, first choose a default model that is not hepos with `hermes model`, or Hermes will not start
a chat. Then run the following. For each other profile you installed it in, run it again with `hermes -p <name>`
instead of `hermes`, and with `HERMES_HOME` set to that profile's directory for `hep uninstall registry`:

```sh
hermes mcp remove hepm
hermes config unset HEPOS_HERMES_AUTH
hermes config unset HEPOS_GATEWAY_API_KEY
hermes auth remove hep 1
hermes gateway stop
hep uninstall registry --harness hermes --env prod
hermes plugins remove hep
hermes plugins remove hep-gateway
```

Skip what you never set up.

### OpenClaw

[OpenClaw](https://docs.openclaw.ai/plugins/building-plugins) (2026.12.17) installs a Git repository's
root, so the branch `openclaw` carries `openclaw/hep`. It moves only when hep is released. In a terminal:

```sh
openclaw plugins install git:github.com/hepdevorg/hep-plugin@openclaw
openclaw hep doctor
```

OpenClaw asks you to trust a source outside ClawHub and to accept the plugin's capabilities. To update,
stop the OpenClaw Gateway, run `openclaw plugins update hep` and start it again. Git must be able to
read this repository without prompting. OpenClaw 2026.12.17 may report `provenance-invalid` for the
plugin, because this repository's commit IDs have 64 characters; compare the installed commit with
the branch if in doubt. If you installed a copy from a checkout before, the same install command
replaces it and keeps your sign-ins and settings.

Restart the OpenClaw Gateway after configuration changes. Use `openclaw hep setup` and
`openclaw hep workspace` locally. On command-enabled Gateway channels `/hep` returns static
guidance. **Use the terminal command for model-free checks:** `openclaw tui --local` and agent
messages can send slash commands to a model instead. For guided checks use `/skill hep-setup` or
`/skill hep-doctor` in a chat that goes through the OpenClaw Gateway. `openclaw tui --local` has no
`/skill`: type `$hep-setup` or `$hep-doctor` there.

Choose a key for the intended agent with `openclaw models auth paste-api-key --provider hep --agent main`,
supply `HEPOS_GATEWAY_API_KEY` privately to the service, or [opt in to CLI login](#private-provider-access)
with `openclaw models auth login --provider hep --method hep-login --agent main` in a terminal.
Refresh with `openclaw models list --all --provider hep --refresh --agent main`, then use
`/model hep/<full-id>` in chat. To disconnect, look up the credential's name with
`openclaw models auth list --provider hep --agent main` and run
`openclaw models auth logout <name> --agent main`. The CLI login is `hep:hep-login`. If you paste a key while
that login is there, OpenClaw stores the key under the same name, and it replaces the login. OpenClaw
does not check a pasted key: a wrong one fails at the first message. Replace `main` with the intended agent.

**With keys for two workspaces, `--agent` alone does not keep them apart.** OpenClaw gives every pasted key the
same name, so the second replaces the first, and an agent can also use the main agent's key. Give each agent's key
a name of its own and tell that agent to use only it, here for an agent `two`:

```sh
openclaw models auth paste-api-key --provider hep --agent two --profile-id hep:two
openclaw models auth order set --provider hep --agent two hep:two
```

For tools, inspect `openclaw mcp list` first. Only add an absent server:

```sh
openclaw mcp add hepm --url https://gw.mcp.hep.dev/ --auth oauth --oauth-scope 'mcp mcp.read mcp.write' --transport streamable-http --no-probe
openclaw mcp login hepm
openclaw mcp probe hepm
```

`probe` connects to hepm and counts its tools; `openclaw mcp doctor` reads only the settings. To switch a
server you added without `--transport` to the current protocol, run
`openclaw config set mcp.servers.hepm.transport streamable-http`; you stay signed in.
Check the intended agent's tool permissions. A configured server isn't proof of tool discovery.
`hep install registry --harness openclaw` installs approved skills into `~/.openclaw/skills`, for every
agent.

To remove everything, first choose another default model if yours is a hepos one, and sign out while the plugin
is still there: `openclaw plugins uninstall` keeps both sign-ins, the hepm server and the default model. Run
these one at a time, because three of them ask you to confirm. Repeat the `models auth` line for each agent
you set up, with the credential's name if it is not `hep:hep-login`:

```sh
openclaw models set <provider/model>
openclaw mcp logout hepm
openclaw mcp unset hepm
openclaw models auth logout hep:hep-login --agent main
hep uninstall registry --harness openclaw --env prod
openclaw plugins uninstall hep
```

If you set `HEPOS_GATEWAY_API_KEY` for the OpenClaw Gateway, remove it from the service's environment. Then
restart the OpenClaw Gateway.

### Private provider access

In Hermes and OpenClaw use **one** credential source. For CLI login, check that
`hep gateway token --help` lists your harness, then run `hep login --env prod` privately
and turn it on as described for [Hermes Agent](#hermes-agent) or [OpenClaw](#openclaw). Do not invoke the token helper yourself. Keep `hep` on the
trusted machine's `PATH` or in `~/.local/bin`. Earlier CLIs can use the plugin's scoped key path without this helper.
A CLI workspace switch affects login-backed requests, not native hepm OAuth or independent
keys. Restart and verify destinations before combining services. Keep slashes inside model IDs.

Do not connect a personal account on a shared bot. Limit who may use the agent and its
tools **before** sign-in. An installed Registry skill is available on every surface of the
profile or agent, channels included.

Once `hepm` is configured, both plugins tell the agent to use Brain by default: in a private session
with you it recalls before relevant work without being asked, and where others can read the session it
uses Brain only when you ask. **This is an instruction to the model, not a block**: whoever can use
the agent's tools can still ask for Brain content, so keep `hepm`, and terminal access to a signed-in `hep`,
off agents you share. Restart after
adding or removing `hepm`; a Hermes session keeps the text it started with. The plugins add no session
notices and no [automatic task recall](#automatic-task-recall), whose Brain excerpts could reach a channel.

`mcp` alone
covers registered servers; product tools require `mcp.read` or `mcp.write`. Review these
permissions at sign-in. Neither plugin requests `mcp.admin`.

### The hepos team: `hep-qa`

`hep` is for customers and talks to prod. The hepos team dogfoods QA with `hep-qa`, the same plugin
built for the QA environment and following `main`. In Claude Code:

```text
/plugin marketplace add hepdevorg/hep-plugin
/plugin install hep-qa@hepos
```

Its skills are `/hep-qa:setup`, `/hep-qa:doctor` and so on, it sets up hep's `qa` environment, and its
MCP server is `plugin:hep-qa:hepm` (`https://gw.mcp.qa.hep.dev/`). With auto-update on, every
commit to `main` reaches it within Claude Code's update window; `git -C ~/.claude/plugins/marketplaces/hepos pull --ff-only && claude plugin update hep-qa@hepos` in a
terminal fetches it now. On the CLI-first path, `hep install --harness claude-code --env qa` installs `hep-qa@hepos`.

In omp, `omp plugin install hep-qa@hepos` installs `omp/hep-qa`: its skills are `/skill:hep-qa-setup` and
so on, and its MCP server is `hep-qa:hepm`. Its version is hep's last release with `-qa`, such as
`0.6.0-qa`, but it follows `main`: `omp plugin marketplace update hepos && omp plugin upgrade hep-qa@hepos`
fetches the latest commit, also when the version stays the same.

In Pi, install the branch `pi-qa`, whose root is `pi/hep-qa` (skills `/skill:hep-qa-setup` and so on, MCP
server `hepm-qa`):

```sh
pi install git:github.com/hepdevorg/hep-plugin@pi-qa
```

Pi pins a ref, but `pi update --extensions` still moves a branch ref to its latest commit. `pi-qa` moves
when hep is released, or when someone runs `scripts/package-branches` on an up-to-date `main` and pushes
`pi-qa` ([package branches](#package-branches)). Pi knows a git package by its URL without the ref, so `hep` and
`hep-qa` cannot be installed side by side in Pi: installing one replaces the other.

In OpenCode, install `opencode/hep-qa` (skills `@hep-qa-setup` and so on, panel `/hep-qa`, MCP server
`hepm-qa`), which follows `main` like `hep`:

```sh
opencode plugin add 'github:hepdevorg/hep-plugin#main::path:opencode/hep-qa'
```

In Codex, `codex plugin add hep-qa@hepos` installs `codex/hep-qa`: its skills are `$hep-qa:setup` and so
on, its MCP server is `hepm-qa` and its Gateway provider `hep-qa-infra` (`codex --profile
hep-qa-infra`). It has no version and follows `main`: Codex reinstalls it whenever the marketplace moves.

In Kiro, import `https://github.com/hepdevorg/hep-plugin/tree/main/kiro/hep-qa` (skills `/hep-qa-setup`
and so on, MCP server `power-hep-qa-hepm`); in Antigravity, `agy plugin install
https://github.com/hepdevorg/hep-plugin/tree/main/antigravity/hep-qa` (skills `/hep-qa:hep-qa-setup` and so
on, MCP server `hep-qa_hepm`). Kiro requires a version and Antigravity warns without one, so there
`hep-qa` carries hep's release version, but it is never released and follows `main` like `hep`; both
can be installed next to `hep`.

In Copilot CLI, `copilot plugin install hep-qa@hepos` installs `copilot/hep-qa` (skills
`/hep-qa:hep-qa-setup` and so on, MCP server `hepm-qa`, providers `hep-qa-infra` and
`hep-qa-infra-messages`); in Cursor CLI, copy `cursor/hep-qa` to `~/.cursor/plugins/local/hep-qa` (skills
`/hep-qa-setup` and so on, MCP server `hepm-qa`). Both carry hep's release version and can be installed next to `hep`.

In Hermes, install `hepdevorg/hep-plugin/hermes/hep-qa` and `hepdevorg/hep-plugin/hermes/hep-qa/provider`, and
update `hep-qa` and `hep-qa-infra-gateway`. In OpenClaw, install
`git:github.com/hepdevorg/hep-plugin@openclaw-qa` and update `hep-qa`. For both, replace the command `hep` with `hep-qa` (not the
`hep` CLI executable), provider `hep` with `hep-qa-infra`, server `hepm` with `hepm-qa` and
the URL with `https://gw.mcp.qa.hep.dev/`. Use `--env qa`, `HEPOS_QA_GATEWAY_API_KEY`,
`HEPOS_QA_HERMES_AUTH=login` or `openclaw models auth login --provider hep-qa-infra --method hep-login --agent main` as applicable.
Skills are `hep-qa:hep-qa-setup`
in Hermes and `/skill hep-qa-setup` (`$hep-qa-setup` in `openclaw tui --local`) in OpenClaw.

**In Claude Code, enable one of the two, not both.** Claude Code has one Gateway setup, and the last `hep install`
decides whether it points at prod or QA. When `hep status` shows Claude Code set up for both, the session-start
hook says so, and `/hep:doctor` (or `/hep-qa:doctor`) helps identify which configuration is active before you
choose what to keep. omp, OpenCode, Codex and Copilot CLI keep the prod and QA Gateways apart (`hep` and `hep-qa-infra` are separate
providers), so there `hep` and `hep-qa` can be installed side by side; in Codex only one of the two can
be the default provider (`--make-default`).

## What the plugin does

### Skills

The plugin's own skills, as Claude Code, omp or Pi, OpenCode, Codex, and Cursor or Kiro name
them (`hep-qa` names them `/hep-qa:setup`, `/skill:hep-qa-setup`, `@hep-qa-setup`, `$hep-qa:setup` and
`/hep-qa-setup`). Copilot CLI and Antigravity add the plugin's name to the last form: `/hep:hep-setup`.

| Claude Code | omp, Pi | OpenCode | Codex | Cursor, Kiro | What it does |
|---|---|---|---|---|---|
| `/hep:setup` | `/skill:hep-setup` | `@hep-setup` | `$hep:setup` | `/hep-setup` | Resume requested connections, offer hepm before Registry picks and preview changes. Cursor and Kiro keep their own models |
| `/hep:doctor` | `/skill:hep-doctor` | `@hep-doctor` | `$hep:doctor` | `/hep-doctor` | Compare local diagnostics with this session's provider, workspace and tool discovery. Give one next step without changing anything |
| `/hep:reload-models` | | | | | Runs a Model refresh now (`hep install gateway --models-only`) |
| `/hep:brain-init` | `/skill:hep-brain-init` | `@hep-brain-init` | `$hep:brain-init` | `/hep-brain-init` | Choose shared and personal scopes, review changes before sync, or explicitly remember a decline |
| `/hep:hepos-todo` | `/skill:hep-todo` | `@hep-todo` | `$hep:hepos-todo` | `/hep-todo` | Run tracked work on hepos Todo with `hep todo`: publish a spec and its tickets as a plan, ask for approval, claim, hand off, finish, verify and triage |
| `/hep:hepos-todo-grill-me` | `/skill:hep-todo-grill-me` | `@hep-todo-grill-me` | `$hep:hepos-todo-grill-me` | `/hep-todo-grill-me` | Interview you about a plan, round by round, until no decision is left assumed |
| `/hep:hepos-todo-spec` | `/skill:hep-todo-spec` | `@hep-todo-spec` | `$hep:hepos-todo-spec` | `/hep-todo-spec` | Write the spec of what was discussed and publish it as a plan |
| `/hep:hepos-todo-tickets` | `/skill:hep-todo-tickets` | `@hep-todo-tickets` | `$hep:hepos-todo-tickets` | `/hep-todo-tickets` | Break the plan into tasks with their blocking edges and ask for its approval |
| `/hep:hepos-todo-implement` | `/skill:hep-todo-implement` | `@hep-todo-implement` | `$hep:hepos-todo-implement` | `/hep-todo-implement` | Take the plan's tasks to pull requests, one each, test-first |

The last four are adapted to hepos Todo from Matt Pocock's `grilling`, `to-spec`, `to-tickets` and `implement`
([mattpocock/skills](https://github.com/mattpocock/skills), MIT; the license is in each skill's folder). They need
no skill from outside the plugin.

Built-in skills come from [hepdevorg/skills](https://github.com/hepdevorg/skills) at the commit pinned in
[`src/skills.lock`](src/skills.lock), which lists them: `hepos-brain`, `hepos-workspace` (sign-in,
workspaces, product access, keys), `hepos-gateway` (models, direct sessions, BYOK), `hepos-mcp` (hepm's
tools), `hepos-registry`, `hepos-approvals` and `hepos-publish`. Claude Code shows them as
`/hep:hepos-<name>` and Codex as `$hep:hepos-<name>`; elsewhere a Built-in `hepos-<name>` becomes
`hep-<name>` (`/skill:hep-gateway` in omp and Pi, `@hep-gateway` in OpenCode, `/hep-gateway` in Kiro,
`/hep:hep-gateway` in Antigravity). Kiro starts a power's skills by their bare names, and Antigravity CLI
completes a bare name, so they get the `hep-` prefix too, which keeps `/hep-setup` apart from other
plugins' `/setup`.

Use the Brain skill to search current guidance and history, compare a draft, capture a reusable
fix or a person's shareable decision, and report what worked. Shared captures start provisional:
check them against the current task before relying on them. Mandatory changes still need human
review in the console. Private memory stays personal. Ask for activity to inspect challenges
and correct an entry; the plugin does not poll for changes or vote from a session hook.
Use the matching environment throughout (`--env qa` for `hep-qa`, `--env prod` for `hep`).

### hepm

In Hermes and OpenClaw you add hepm yourself ([Hermes Agent](#hermes-agent), [OpenClaw](#openclaw)). Elsewhere
the plugin ships hepm, the hepos MCP Gateway, as its HTTP MCP server `hepm` (`https://gw.mcp.hep.dev/`;
`hep-qa`'s is `https://gw.mcp.qa.hep.dev/`), which the harness signs in to itself with OAuth: in
Claude Code it is `plugin:hep:hepm`, authenticated once in `/mcp`; in omp it is `hep:hepm`, signed in
with `/mcp reauth hep:hepm`; Pi reads no plugin `.mcp.json`, so the Pi extension registers it
(`pi.registerMcpServer`) as `hepm` (`hepm-qa` for `hep-qa`), signed in with `/mcp login hepm`; the
OpenCode plugin adds it (`ctx.mcp.transform`) as the remote server `hepm` (`hepm-qa`), signed in in
`/mcps` or with `opencode mcp auth hepm`; Codex, which does not prefix a plugin's MCP servers, shows the
plugin's `.mcp.json` server as `hepm` (`hepm-qa`), signed in with `/mcp login hepm` (older versions:
`codex mcp login hepm` in a terminal, with `--no-browser` over SSH); Kiro names a power's server `power-<power>-<server>`, so the
power's `mcp.json` server `hepm` is `power-hep-hepm` (`power-hep-qa-hepm`), signed in from Kiro CLI with
Ctrl+Y or in `/mcp`, which print an address to open yourself; Antigravity names a
plugin's server `<plugin>_<server>`, so its `mcp_config.json` server `hepm` is `hep_hepm`
(`hep-qa_hepm`), signed in with `/plugin` in the CLI (expand the plugin under Installed, **Sign in**) or
on the plugin's page in the App. Antigravity's OAuth client is a client ID metadata document
(`https://antigravity.google/oauth/client-metadata.json`, redirect
`https://antigravity.google/oauth-callback`): the CLI prints the sign-in address and asks for the
authorization code the callback page shows. Copilot CLI and Cursor CLI name the server `hepm`
(`hepm-qa`), signed in with `/mcp auth hepm` and from `/mcp list` (in Cursor CLI once in each repository and worktree); Copilot CLI's plugin server takes
precedence over a same-name one of your own.
The plugin never runs `hep install hepm`. An existing stdio server can shadow the plugin's server
or appear alongside it. OpenCode preserves existing entries, including disabled servers, timeouts,
headers and OAuth settings. Review conflicts before signing in.

The CLI, Gateway and hepm can each use a different workspace. A browser default is not proof.
Doctor uses authenticated workspace IDs where available, including `hepm://workspace/identity`
on the connected MCP server. If they differ, pause and reconnect only the affected service.
`hep workspaces use` changes every CLI terminal in that environment, not independent grants.
If a workspace cannot be verified, use a single verified connection rather than moving picks
between services.

### Automatic task recall

Opt in once per trusted Git repository. Check the workspace in `hep` first. In this example
the plugin is `hep-qa` and the project slug from `.brain.yaml` is `brain`. Use `prod` for `hep`.
The setting applies to all linked worktrees, not other clones.

```sh
env=qa
project=brain
company=$(hep --env "$env" brain scope show /company --json | jq -er .id) &&
  git config --local hep.brainRecall "$env:$project:$company"
```

The plugin asks Brain for guidance by project only. It matches the prompt locally, not
through an embedding provider. Up to five short excerpts from clean company and project
decisions and learnings go to your agent's model as reference data. Provisional matches
are nonbinding hypotheses: verify them independently or abstain. They never replace
accepted guidance. A suspension stops affected work: ask a maintainer rather than
substituting another rule.

Your harness may retain excerpts in session history. The hook never sends prompt text or
keywords to Brain, stores a copy of the response on disk, or records a vote. It needs Git,
`hep` (on `PATH` or in `~/.local/bin`) and, in Claude Code and Copilot CLI, Node.js on `PATH`; without
Node the hook does nothing. `jq` is only used in the setup example.

Task recall runs in these harnesses; in every other one the agent recalls guidance itself.

| Harness | Runs for | Does not run for |
|---|---|---|
| Claude Code | each prompt you type or pass to `claude -p`, and each task given to a subagent | commands and skills, reports from background agents, `/loop` and other prompts scheduled in the same session, saved recurring jobs, messages from other sessions; forks, and subagents in **auto mode, the default in interactive sessions**, which can deny a call that a hook changed. Those subagents still get the [Brain line](#session-start) |
| omp | each prompt or skill you submit, and each subagent's task | messages the agent or omp writes itself; subagents that omp starts without extensions, as in plan mode |
| Pi | each prompt you submit | messages from extensions. A separately launched Pi process is a session of its own |
| OpenCode | each prompt you submit | subagents |
| Copilot CLI | each prompt you submit | prompts that start a skill, subagents |

Every matching prompt gets its references again, so a rule that changed, stopped or applies again shows
with it. In Claude Code a text such as `/name …` counts as a command only when its name has a colon, starts
with `mcp__`, has a command or skill file, or is one of Claude Code's own; anything else, such as `/tmp is
full`, gets recall. So does a skill whose `name` differs from its directory. Copilot CLI skips every `/name …`.
To recognize scheduled prompts the plugin reads the project's `.claude/scheduled_tasks.json` and, where recall
is on, keeps keyed hashes of the prompts Claude schedules in its data directory for a week. A one-time job
saved by an earlier session gets recall: Claude Code removes it from that file before it fires.

A subagent's references follow its unchanged task; the hook makes no permission decision. **In Claude Code
this rewrites the Agent call. If another hook rewrites the same call, for example to set its model or
restrict its prompt, Claude Code keeps only one of the two changes, whichever finishes last.** With such a
hook, leave subagents out. This keeps recall for your own prompts, in Claude Code and omp:

```sh
git config --local hep.brainRecallSubagents false
```

In omp and Pi references live in model context only, from your prompt until the next one, through
compaction and background results. In omp a burst of subagents shares one successful Brain read for up to 30 seconds;
your own prompt always reads again. In OpenCode, the prompt hook starts the lookup and the context
hook adds the result only to the corresponding user message. Pi builds without native MCP registration
can still use `hep` for search.

Automatic matches are partial. For missing evidence or competing rules, deliberately use
`brain_search` with a specific, non-sensitive query and check the source revision.
An environment mismatch, missing company identity in the result, changed workspace,
denial, timeout or response over 2 MiB skips recall. The agent can still use the normal
Brain tools. To disable in this repository:

```sh
git config --local --unset-all hep.brainRecall
```

### Session start

At a fresh start the plugin checks the current setup with a short time limit. It says something only when
there is something to know: hep missing or signed out, no hepos models, a failed check, a repository
without Brain, a newer release. **It says each once, not at every session**, and again only after the
state has changed in between. In omp and Pi, where it is one short line for you, it comes at each start
until it is fixed; a newer release once a day, Brain once. One notice comes at every fresh start, and in
Copilot CLI also when you resume a session: when your models use hep's sign-in and it has ended, nothing answers
until you run `hep login`. Hermes and OpenClaw have no notices, not even this one.

When `hep status` takes longer than the start may wait, it finishes in the background and the next start
within an hour uses the answer. What the plugin keeps of it are a few words such as "configured" and a hash,
not who you are. omp and Pi use only a fresh answer. An offer is not a decision: only an explicit request to
remember a decline suppresses future Brain offers across profiles for that repository.

You read these notices yourself in omp and Pi. In Claude Code and Codex you read those about an ended
sign-in and a newer release, and in Copilot CLI the one about an ended sign-in, unless `model` in the repository's or your own
settings there names a model that is not a hepos one. A plugin sees neither `--model` nor that `copilot -p` ignores the repository's
`model`, so then the notice can come although your model works, or be missing although it does not. Everything else goes to the agent, which is asked to pass it on in a sentence.
Unattended runs hear nothing in Claude Code (`claude -p`), Codex (`codex exec`) and Cursor's background
agents, and the next session with you still does. Where Claude Code is not sure that nobody is there, as in a
background session, you still read what it shows you itself, and only the agent hears nothing. The other tools do not tell a plugin that a run is
unattended; there the agent is asked to leave the notices out. Such a run, `cursor-agent -p` for example, can
use up a notice that comes once.

In a repository with `.brain.yaml` the agent also gets a Brain line: a fixed statement that its agents
recall from Brain before relevant work and that this needs no request. It names hepm's `brain_recall` and, where
`hep` is installed, the command to use without it: `hep brain recall --env prod --project <slug> '<keywords>'`
(`--env qa` for `hep-qa`). In OpenCode it says how to reach the tool inside `execute`, in Codex to look again
for a tool that is still connecting, and in Antigravity how you sign in to hepm when the tool is missing. The slug is the only thing it takes from `.brain.yaml`, and only when it is a valid
one, besides `enabled`. It adds no Brain content and needs neither `hep` nor a Gateway install. The session start adds it, and again after `/clear` or compaction where the harness
reports them. Copilot CLI forgets it when you resume a session, so there the plugin adds it again. After
`/compact` Copilot CLI tells the plugin nothing, so the line is gone until you resume or start a session. In omp and Pi, whose notices go to you, the extension adds it to the system prompt instead, with
nothing to see. Subagents get it in Claude Code, omp, Codex and Copilot CLI.

After the first successful `git commit` of a session in such a repository, Claude Code, Codex and Copilot CLI
add one note beside the command's result: if the commit holds a verified reusable fix, the agent can offer to
capture it. It makes no model request, and nothing is captured unless you agree. In Codex and Copilot CLI a
quiet commit (`git commit -q`) gets no note: its output does not show that it succeeded.

A line `enabled: false` of its own in `.brain.yaml`, not indented and in a file of up to 16 KB, turns Brain off in that repository for everyone:
no offer, no Brain line, no automatic task recall and no note after a commit. Hermes and OpenClaw are told to use Brain
there only when you ask. `/hep:brain-init` writes that file on request; hep v0.1.21 and later offer it during
`hep install` too. The panel then says "Off in this repository". It is not a block: an agent that is asked to can still use Brain's tools.

Update checks run in the background; a later start can report a newer release. In Claude Code and
Copilot CLI a configured login-mode Gateway can refresh models every six hours. Conflicting environments, manual
changes and incomplete checks prevent that refresh. A timeout does not count as success.

- **omp and Pi:** interactive startup and `/new` show the notices to you, which name the panel (`/hep`), not as hidden messages for
  a later turn. Resuming, forking or reloading does not repeat offers. State lives under
  `$XDG_STATE_HOME/hep-plugin/<harness>-<plugin>/` (default `~/.local/state/…`).
- **OpenCode:** every request of a new top-level session has what its start said, because the agent can
  begin with a tool call. State uses the same layout as Pi.
- **Claude Code and Codex:** SessionStart hooks use the plugin data directory, normally
  `~/.claude/plugins/data/hep-hepos/` or `$CODEX_HOME/plugins/data/hep-hepos/` (`~/.codex/…`).
  Both show you the hook's `systemMessage`, the notices of an ended sign-in and a newer release. Trust the Codex hooks in
  `/hooks` first, after each update of the plugin again. Resume and compaction are not new setups.

- **Copilot CLI:** the `sessionStart` hook answers `{"additionalContext": "…"}`, after a
  `{"type": "progress", "message": "…"}` line for you when hep's sign-in has ended, and keeps its state in
  the plugin's data directory, `~/.copilot/plugin-data/hepos/hep/`.
- **Cursor CLI:** the `sessionStart` hook answers `{"additional_context": "…"}` or `{}`, looks for a Git
  repository in the first workspace root, and uses the same state layout as Pi.

In Kiro it runs as the power's Agent Plugins SessionStart hook (`kiro/hep/hooks.json`, `sh
session-start kiro`), in Kiro CLI 3.9.0 and later, once per new session before the first model request
(not in subagents), and answers `{"additional_context": "…"}`, or nothing when it has nothing to say.
In Antigravity it runs as the plugin's native SessionStart hook (`antigravity/hep/hooks.json`,
`sh ./scripts/session-start antigravity`, with a 5 s bound) in the App, the CLI and the IDE, and answers
`{"injectSteps": [{"systemMessage": {"systemMessage": "…"}}]}`, or `{}`. Both run it in the plugin's
directory and pass the session's directory as `cwd` in the JSON object on stdin, which is where it
looks for the git repository to offer Brain for. Both give hooks a `PLUGIN_DATA` directory, but neither
says where it is and the agent's shell does not see it, so the state is in
`$XDG_STATE_HOME/hep-plugin/kiro-hep/` and `…/antigravity-hep/` (`~/.local/state/…` when `XDG_STATE_HOME`
is unset), where the skill `hep-brain-init` records a decline. In Antigravity the hook also says, once, when
hepm has never connected. It knows this from the directory where Antigravity keeps the tools of each server
that connected, `~/.gemini/antigravity-cli/mcp/hep_hepm` (`~/.gemini/antigravity/…` for the App and the IDE).

## Repository layout

```text
.claude-plugin/marketplace.json   the hepos marketplace, as Claude Code reads it
.omp-plugin/marketplace.json      the same marketplace for omp (generated)
.agents/plugins/marketplace.json  the same marketplace for Codex (generated)
.github/plugin/marketplace.json   the same marketplace for Copilot CLI (generated)
.cursor-plugin/marketplace.json   the same marketplace for Cursor CLI (generated), which cannot add a repository with 64-character commit IDs yet
package.json                      the prod Pi package, loading pi/hep (generated)
.antigravity-plugin/plugin.json, mcp_config.json, hooks.json  antigravity/hep as the plugin of the repository root (generated)
src/                              the Plugin source; edit only here
  plugin.json                       hep's Claude Code manifest: name and version
  omp-marketplace.json              the omp catalog, without sources and versions
  hooks/hooks.json                  Claude Code's hooks
  hooks/panel.ts                    Claude Code's /hep panel (a template): draws it and takes its keys
  scripts/                          session-start, the Brain line (brain-line, subagent), task recall, the commit note, brain-decline and apart, which runs hep and the browser for the panel out of Claude Code's reach (both Claude Code only)
  extension.ts                      the omp and Pi extension (a template). scripts/panel.ts and panel-view.ts run and draw their panel; hub.ts, panel-steps.ts and panel-layout.ts word it, take its steps and lay it out for Claude Code and OpenCode too; only omp gets lesson.ts
  opencode.ts                       the OpenCode plugin's server part (a template)
  opencode-tui.ts                   its terminal part (a template): draws the panel in OpenCode's own dialog and takes its keys
  kiro-instructions.md              the Kiro power's dev.kiro/INSTRUCTIONS.md (a template)
  copilot/, cursor/                 native manifest, MCP server and hook templates
  hermes/, openclaw/                native plugin and provider templates
  skills/                           own skills (templates) and Built-in skills
  skills.lock                       the pinned hepdevorg/skills commit and its skills
plugins/hep/, plugins/hep-qa/     the Claude Code plugins (generated)
omp/hep/, omp/hep-qa/             the omp plugins (generated)
pi/hep/, pi/hep-qa/               the Pi packages (generated); pi/hep-qa is the root of branch pi-qa
opencode/hep/, opencode/hep-qa/   the OpenCode plugins (generated)
codex/hep/, codex/hep-qa/         the Codex plugins (generated)
copilot/hep/, copilot/hep-qa/     the Copilot CLI plugins (generated)
cursor/hep/, cursor/hep-qa/       the Cursor CLI plugins (generated)
kiro/hep/, kiro/hep-qa/           the Kiro powers (generated)
antigravity/hep/, antigravity/hep-qa/  the Antigravity plugins (generated)
hermes/hep/, hermes/hep-qa/       Hermes plugins with separate provider entry points (generated)
openclaw/hep/, openclaw/hep-qa/   OpenClaw plugin packages (generated)
scripts/generate                  generates every plugin from src/
scripts/package-branches          moves the package branches to HEAD's packages
scripts/release                   releases hep
scripts/validate                  claude plugin validate --strict, allowing hep-qa no version
scripts/vendor-skills             vendors the Built-in skills into src/
docs/hep-contract.md              every hep command and field the plugin uses
tests/run                         runs the tests, tests/*.sh, eight files at a time
tests/lib                         their assertions and fixtures
```

### One source

Every plugin directory is generated: edit `src/`, run `scripts/generate`, and commit both. For each
harness and Plugin environment it writes the plugin (`plugins/<plugin>` for Claude Code, `omp/<plugin>`
for omp, `pi/<plugin>` for Pi, `opencode/<plugin>` for OpenCode, `codex/<plugin>` for Codex,
`kiro/<plugin>` for Kiro, `antigravity/<plugin>` for Antigravity) with its
`env`, `scripts/session-start` and the skills, and except in Pi, OpenCode, Kiro and Antigravity its
`.mcp.json` (hepm at the environment's URL, in Codex named `hepm` or `hepm-qa`); for
Claude Code also `.claude-plugin/plugin.json` (`hep-qa`'s named `hep-qa` and without a `version`, so
Claude Code follows `main` by commit SHA), `hooks/hooks.json`, `brain-decline` and the panel
`hooks/panel.ts` with the scripts it shares with omp and Pi; for omp and Pi
`package.json` and the extension `<plugin>.ts`; for OpenCode `package.json`, `server.ts` from
`src/opencode.ts`, and `tui.ts` from `src/opencode-tui.ts` with the panel's scripts; for Codex
`.codex-plugin/plugin.json` (from `src/plugin.json`, `hep-qa`'s without a `version`) and `hooks/hooks.json`; for Kiro the Agent Plugins 1.1 `plugin.json`
(with the release version in both plugins), `mcp.json`, `hooks.json` and `dev.kiro/INSTRUCTIONS.md`
from `src/kiro-instructions.md`; for Antigravity the native `plugin.json` (with the release version in
both plugins), `mcp_config.json` and `hooks.json`.
Copilot CLI and Cursor CLI get the rendered `src/<harness>/` tree (manifest, `mcp.json` and hooks),
`env`, `session-start` and the skills, and in Copilot CLI the subagent, task recall and commit scripts.
Hermes and OpenClaw get the same without `session-start`, hooks or `mcp.json`. Both environments carry the release version. `plugin_provider`
selects their template blocks; `gateway_url` (also in Antigravity), `gateway_key` and `realm` identify the compiled
origin, environment variable name and CLI credential realm.
It also writes `.omp-plugin/marketplace.json`, `.agents/plugins/marketplace.json`,
`.github/plugin/marketplace.json` and `.cursor-plugin/marketplace.json` (the Codex, Copilot CLI and
Cursor CLI catalogs, listing the plugins of the omp one) and the root `package.json`, the prod Pi package.
At the root it also writes `.antigravity-plugin/plugin.json`, `mcp_config.json` and `hooks.json`. They make the
repository's own address install `antigravity/hep` in Antigravity, which without them takes the repository
for Claude Code's marketplace and installs both of its plugins.
In Codex, `setup` and `doctor` get an `agents/openai.yaml` with the name that Codex's skill list shows and sorts by.

Own skills are templates. `{{name}}` is replaced by a value of the plugin being written: `plugin`,
`other_plugin`, `env`, `other_env`, `harness` (hep's harness ID), `harness_name`, `version` (`hep`, and `hep-qa` in Copilot CLI,
Cursor CLI, Hermes and OpenClaw), `brain_guidance` (the system prompt text of Hermes and OpenClaw),
`hepm` (the server as the harness names it), `hepm_url`, `hepm_sign_in`, `hepm_switch` (how to move hepm to
another workspace), `gateway_name` (the Gateway's name in a harness's list of providers), `accounts_console` (hepos
Accounts' console origin), `provider` (the Gateway's
model provider, `hep` or `hep-qa-infra`), `gateway_prod` and `gateway_qa` (the Gateways' origins), `data` (the session start's
data directory), `harness_config` and `plugin_update`, except in Kiro and Antigravity `registry_kinds`,
in Pi and OpenCode `gateway_target` and `gateway_module`, in omp, Pi, Cursor CLI, Hermes and OpenClaw
`registry_flag`, and in Copilot CLI, Cursor CLI, Kiro and
Antigravity `install_command` (how the user installs the plugin from `main`). `{{skill:<name>}}` becomes
how the user starts that skill in the harness (`/hep:setup`, `/skill:hep-setup`, `@hep-setup`,
`$hep:setup`, `/hep-setup`), and fails when the harness does not get it. A line `{{#if <a>,<b>}}` keeps the lines up to `{{else}}` or `{{/if}}` when the plugin's harness,
environment or `versioned` is one of the names; blocks nest, and each has at most one `{{else}}`. A skill whose frontmatter has
`harnesses: <harness>…` is written only for those (`reload-models` is Claude Code only). Built-in skills
are copied as they are, with a harness-specific usage note in Hermes and OpenClaw.
In Claude Code and Codex, which prefix a plugin's skills with its name
themselves, skills keep their names (`/hep:setup`, `$hep:setup`); elsewhere they are
`<plugin>-<name>`, and a `hepos-<name>` becomes `<plugin>-<name>`; the folder name always
equals the frontmatter `name`.

`make check` (and CI) fails when a generated file is not what `scripts/generate` makes from `src/`.

## Package branches

Pi and OpenClaw install a Git repository's root, so three branches carry one package each at their
root: `pi-qa` (`pi/hep-qa`), `openclaw-qa` (`openclaw/hep-qa`) and `openclaw` (`openclaw/hep`).
`scripts/release` moves all three. Between releases `scripts/package-branches`, on an up-to-date `main`,
moves the two QA ones; push them after. Each commit builds on the newer of the branch and its `origin`
branch, records the `main` commit it comes from in a `Source:` trailer, and refuses a `main` that lacks
the previous `Source`, so a branch needs no force push and never goes back to older content.

## Releasing hep

`hep` users get a release when `version` in `src/plugin.json` changes on `main` (it reaches
`plugins/hep`, `omp/hep/package.json`, the omp catalog, the Pi packages, `opencode/hep/package.json`,
`codex/hep/.codex-plugin/plugin.json`, both Copilot CLI and Cursor CLI plugins and their catalogs, and
the `plugin.json` of `kiro/hep`, `kiro/hep-qa`,
`antigravity/hep` and `antigravity/hep-qa`); with auto-update on, Claude
Code installs it at the next start, omp upgrades it with `omp plugin upgrade hep@hepos` (or at start,
with `marketplace.autoUpdate: auto`), Pi, which follows `main`, with `pi update --extensions`,
OpenCode, which follows `main` too and updates itself at server start and every 24 hours (or now with
`opencode plugin update`), Codex, which follows `main` as well, at
a start after it refreshed the marketplace in the background, or with `codex plugin marketplace upgrade
hepos`, Kiro, which follows `main`, with **Check for updates** in the Powers panel, and Antigravity,
which follows `main` too, when the user runs `agy plugin install` with the plugin's URL again. Copilot CLI
also follows `main`: `copilot plugin update hep@hepos` installs its latest commit even when the version has
not changed. Hermes follows `main` with `hermes plugins update`; OpenClaw gets the release from the branch `openclaw` with
`openclaw plugins update hep`. The
tag `hep--vX.Y.Z` is
what the session-start hook and `/hep:doctor` read to tell users a release is out. From a clean
checkout of an up-to-date `main`:

```sh
scripts/release 0.2.0                # or: scripts/release 0.2.0 <hepdevorg/skills commit>
git push --atomic origin main hep--v0.2.0 pi-qa openclaw-qa openclaw
```

`scripts/release <X.Y.Z> [<skills commit>]` refuses a dirty tree, a branch other than `main`, a
version that is not `X.Y.Z` or is older than the current one, and an existing tag. It sets the
version, re-vendors the Built-in skills at `<skills commit>` when given (`scripts/vendor-skills`),
regenerates every plugin, commits `Release hep X.Y.Z`, moves the [package branches](#package-branches) to
that commit's packages, and tags the
commit `hep--vX.Y.Z`. It pushes nothing: it prints the push command. A refused or failed release leaves
the tree, the package branches and the tags as they were. The first release keeps the version already in `plugin.json` and only tags it.

## Development

```sh
make check   # the plugins are current, scripts/validate, tests/run, perl -c and shellcheck when installed
```

`tests/run` runs the hook against fake `hep` executables and local git repositories, with no network,
loads the omp and Pi extensions, both parts of the OpenCode plugin and the Claude Code panel into fake APIs, and
tests the generator, `scripts/validate`
(against a fake `claude`) and the release flow. It needs `python3`, `perl`, `git` and Node.js 22.18 or
later. `tests/run tests/<file>.sh` runs one file. Set `HERMES_PYTHON` to the Python of a Hermes Agent
1.0.8 install to also load the plugins in the real Hermes; without it, as in CI, those tests are skipped.
With the Antigravity CLI installed,
`agy plugin validate --strict antigravity/hep` checks an Antigravity plugin against its own loader.

To change the Built-in skills, run `scripts/vendor-skills <commit>` with a `hepdevorg/skills` commit:
it replaces the skills the previous pin vendored, refuses a skill named like one of the plugin's own,
and rewrites `src/skills.lock`. `scripts/vendor-skills` alone re-vendors the pinned commit; then run
`scripts/generate`.

MIT licensed.
