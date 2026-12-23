#!/bin/sh
# scripts/generate.
# shellcheck source=tests/lib disable=SC2329,SC2016 # helpers run through check; backticks are Markdown
. "$(dirname -- "$0")/lib"

generated_tree

json_field() { # json_field <file> <Python expression over j>
  "$python" -c 'import json, sys; j = json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$1" "$2"
}

# --- Claude Code ----------------------------------------------------------------------

manifests_apart=$("$python" - "$tree/src/plugin.json" "$tree/plugins/hep/.claude-plugin/plugin.json" "$tree/plugins/hep-qa/.claude-plugin/plugin.json" <<'EOF'
import json, sys
src, hep, qa = (json.load(open(path)) for path in sys.argv[1:])
print(hep == src, qa.get("name"), "version" in qa, {k: v for k, v in src.items() if k not in ("name", "version")} == {k: v for k, v in qa.items() if k != "name"})
EOF
)
check 'generate: hep has src/plugin.json; hep-qa is named hep-qa, has no version and keeps every other field' \
  eq "$manifests_apart" 'True hep-qa False True'
check 'generate: plugins/hep keeps the reload-models skill' [ -f "$tree/plugins/hep/skills/reload-models/SKILL.md" ]
check 'generate: plugins/hep-qa keeps the reload-models skill' [ -f "$tree/plugins/hep-qa/skills/reload-models/SKILL.md" ]

check 'plugins/hep-qa: the optional panel is one module beside the settings hooks, for its own environment' \
  eq "$(json_field "$tree/plugins/hep-qa/hooks/hooks.json" '(j["modules"], "SessionStart" in j["hooks"])'):$(grep -cE 'environment: "qa".*server: "plugin:hep-qa:hepm"' "$tree/plugins/hep-qa/hooks/panel.ts")" \
  "(['./panel.ts'], True):1"
check 'plugins/hep: the panel compares plugin releases with its own' \
  grep -q "loaded: string | undefined = \"$(json_field "$tree/src/plugin.json" 'j["version"]')\"" "$tree/plugins/hep/hooks/panel.ts"

# --- Every plugin -----------------------------------------------------------------------

built_in=$(sed -n 's/^skill hepos-\(.*\)$/hepos-\1 \1/p; s/^skill \(.*\)$/\1/p' "$tree/src/skills.lock" | tr '\n' ' ')

for plugin_dir in plugins/hep plugins/hep-qa omp/hep omp/hep-qa pi/hep pi/hep-qa opencode/hep opencode/hep-qa codex/hep codex/hep-qa \
  copilot/hep copilot/hep-qa cursor/hep cursor/hep-qa kiro/hep kiro/hep-qa antigravity/hep antigravity/hep-qa \
  hermes/hep hermes/hep-qa openclaw/hep openclaw/hep-qa; do
  dir=$tree/$plugin_dir
  case $plugin_dir in
    */hep) env=prod mcp=https://gw.mcp.hep.dev/ ;;
    */hep-qa) env=qa mcp=https://gw.mcp.qa.hep.dev/ ;;
  esac
  check "$plugin_dir: env is $env" eq "$(cat "$dir/env")" "$env"
  harness=${plugin_dir%/*}
  plugin=${plugin_dir#*/}
  prefix=$plugin-
  profile=''
  case $harness in
    plugins) harness=claude-code; prefix=''; server=plugin:$plugin:hepm ;;
    omp) profile=' --omp-profile "<profile>"'; server=$plugin:hepm ;;
    kiro) server=power-$plugin-hepm ;;
    antigravity) server=${plugin}_hepm ;;
    *) server=hepm${plugin#hep}; [ "$harness" != codex ] || prefix='' ;;
  esac
  setup=$(cat "$dir/skills/${prefix}setup/SKILL.md")
  doctor=$(cat "$dir/skills/${prefix}doctor/SKILL.md")
  diagnosis="hep doctor --harness $harness --env $env$profile --json"
  check "$plugin_dir: Setup gives a model-free check for the invoking scope" contains "$setup" "$diagnosis"
  check "$plugin_dir: Doctor checks the same scope" contains "$doctor" "$diagnosis"
  check "$plugin_dir: Doctor identifies the native server by name and endpoint" \
    contains "$doctor" "\`$server\` ($mcp)"
  todo=$dir/skills/${prefix}todo/SKILL.md
  [ -n "$prefix" ] || todo=$dir/skills/hepos-todo/SKILL.md
  check "$plugin_dir: the Todo skill passes hep the $env environment in every command" \
    eq "$(grep -oE 'hep (todo|login)( --env [a-z]+)?' "$todo" | sort -u | tr '\n' ',')" "hep login --env $env,hep todo --env $env,"
  flow=''
  for name in grill-me spec tickets implement; do
    skill=$(dirname "$(dirname "$todo")")/$(basename "$(dirname "$todo")")-$name
    grep -q 'Copyright (c) 2026 Matt Pocock' "$skill/LICENSE" || flow="$flow $name:license"
    grep -qF "$(basename "$skill")" "$todo" || flow="$flow $name:unnamed"
    ! grep -nE 'hep (todo|login)' "$skill/SKILL.md" | grep -vq -- "--env $env" || flow="$flow $name:env"
  done
  check "$plugin_dir: the Todo skill names the flow's skills, which carry their license and environment" eq "$flow" ''
  # What the flow needs ships with the plugin: names of skills a user may not have send the agent nowhere.
  check "$plugin_dir: the Todo skills name no skill from outside the plugin" \
    eq "$(grep -lE '/tdd|/code-review|setup-matt-pocock|to-spec|to-tickets|/grilling' "$(dirname "$(dirname "$todo")")"/*todo*/SKILL.md)" ''
  check "$plugin_dir: Doctor reads workspace identity without executing a tool" \
    contains "$doctor" '{"uri":"hepm://workspace/identity"}'
  case $harness in
    kiro | antigravity)
      check "$plugin_dir: Setup offers no Gateway or Registry installer" lacks "$setup" 'hep install '
      ;;
    cursor)
      check "$plugin_dir: Setup and Doctor offer no Gateway install, which Cursor CLI cannot use" \
        lacks "$setup$doctor" 'hep install gateway'
      check "$plugin_dir: Registry picker targets this harness and scope" \
        contains "$setup" "\`hep install registry --harness cursor --env $env\`"
      check "$plugin_dir: Registry installs skills" contains "$setup" "--env $env --skill <name>,… --yes"
      check "$plugin_dir: no Registry agents, which Cursor CLI does not load" lacks "$setup" '--agent <name>'
      ;;
    hermes | openclaw)
      check "$plugin_dir: Setup requests native OAuth for its own endpoint" \
        contains "$setup" "$mcp --auth oauth"
      check "$plugin_dir: Doctor targets the matching server" contains "$doctor" "$harness mcp login $server"
      check "$plugin_dir: Registry picker targets this harness and scope" \
        contains "$setup" "\`hep install registry --harness $harness --env $env\`"
      check "$plugin_dir: Registry installs skills, not agents" \
        eq "$(printf '%s' "$setup" | grep -c -e '--skill <name>,… --yes') $(printf '%s' "$setup" | grep -c -e '--agent <name>')" '1 0'
      check "$plugin_dir: Setup says channels can load an installed skill" contains "$setup" 'channels included'
      check "$plugin_dir: Doctor says so too" contains "$doctor" 'channels included'
      check "$plugin_dir: the Brain skill recalls unasked in private and on the owner's request elsewhere" \
        contains "$(cat "$dir/skills/${prefix}brain/SKILL.md")" 'recall without being asked. Where others can read the session, use Brain only when the owner asks.'
      check "$plugin_dir: no automatic recall, which these hosts could show to others" \
        eq "$(find "$dir" \( -name 'prompt*' -o -name task-recall.mjs \) -print)" ''
      ;;
    *)
      case $harness in
        claude-code) login="select \`$server\` and choose Authenticate" ;;
        omp) login="/mcp reauth $server" ;;
        pi | codex) login="/mcp login $server" ;;
        opencode) login="opencode mcp auth $server" ;;
        copilot)
          login="/mcp auth $server"
          check "$plugin_dir: Setup names the prefixed Brain skill even alongside personal skills" \
            contains "$setup" "\`/$plugin:$plugin-brain-init\`"
          ;;
      esac
      check "$plugin_dir: Gateway install targets this harness and scope" \
        contains "$setup" "hep install gateway --harness $harness --env $env$profile --yes"
      check "$plugin_dir: offers native hepm sign-in before the Registry picker" \
        contains "${setup%%hep install registry*}" "$login"
      check "$plugin_dir: Registry picker targets this harness and scope" \
        contains "$setup" "\`hep install registry --harness $harness --env $env$profile\`"
      ;;
  esac
  case $plugin_dir in
    hermes/* | openclaw/*)
      check "$plugin_dir: no automatic coding session hook on chat hosts" [ ! -e "$dir/scripts/session-start" ]
      check "$plugin_dir: no second implicit MCP connection" [ ! -e "$dir/.mcp.json" ]
      ;;
    copilot/*) check "$plugin_dir: $server is the only server, at the $env URL, and no .mcp.json" \
      eq "$(json_field "$dir/mcp.json" '[(k, v) for k, v in j["mcpServers"].items()]'):$([ -e "$dir/.mcp.json" ] && echo has)" \
      "[('$server', {'type': 'streamable-http', 'url': '$mcp'})]:" ;;
    cursor/*)
      check "$plugin_dir: $server is the only server, at the $env URL, and no .mcp.json" \
        eq "$(json_field "$dir/mcp.json" '[(k, v) for k, v in j["mcpServers"].items()]'):$([ -e "$dir/.mcp.json" ] && echo has)" \
        "[('$server', {'url': '$mcp'})]:"
      check "$plugin_dir: no automatic prompt hook or recall scripts" \
        eq "$(json_field "$dir/hooks/hooks.json" 'list(j["hooks"])'):$(find "$dir/scripts" \( -name 'prompt*' -o -name task-recall.mjs \) -print)" "['sessionStart']:"
      check "$plugin_dir: Doctor installs a copy, as Cursor cannot add this repository" \
        contains "$doctor" "cp -R hep-plugin/cursor/$plugin ~/.cursor/plugins/local/$plugin\`"
      ;;
    pi/* | opencode/*) check "$plugin_dir: no .mcp.json (the harness reads none; the extension or plugin registers hepm)" [ ! -e "$dir/.mcp.json" ] ;;
    kiro/*) check "$plugin_dir: hepm is the only server of the 1.1 mcp.json, streamable HTTP at the $env URL, and no .mcp.json" \
      eq "$(json_field "$dir/mcp.json" '(j["$schema"], [(k, v) for k, v in j["mcpServers"].items()])'):$([ -e "$dir/.mcp.json" ] && echo has)" \
      "('https://agent-plugins.org/schemas/1.1.0/mcp.schema.json', [('hepm', {'type': 'streamable-http', 'url': '$mcp'})]):" ;;
    antigravity/*) check "$plugin_dir: hepm is the only server of mcp_config.json, at the $env URL, and no .mcp.json or mcp.json" \
      eq "$(json_field "$dir/mcp_config.json" '[(k, v) for k, v in j["mcpServers"].items()]'):$([ -e "$dir/.mcp.json" ] || [ -e "$dir/mcp.json" ] && echo has)" \
      "[('hepm', {'url': '$mcp'})]:" ;;
    codex/hep) check "$plugin_dir: hepm is the only server, named hepm, at the $env URL" \
      eq "$(json_field "$dir/.mcp.json" '[(k, v["type"], v["url"]) for k, v in j["mcpServers"].items()]')" "[('hepm', 'http', '$mcp')]" ;;
    codex/hep-qa) check "$plugin_dir: hepm is the only server, named hepm-qa as hep names QA's, at the $env URL" \
      eq "$(json_field "$dir/.mcp.json" '[(k, v["type"], v["url"]) for k, v in j["mcpServers"].items()]')" "[('hepm-qa', 'http', '$mcp')]" ;;
    *) check "$plugin_dir: hepm is the $env URL" eq "$(json_field "$dir/.mcp.json" 'j["mcpServers"]["hepm"]["url"]')" "$mcp" ;;
  esac
  if [ "$harness" != hermes ] && [ "$harness" != openclaw ]; then
    check "$plugin_dir: the session start script is src/'s, executable" cmp "$tree/src/scripts/session-start" "$dir/scripts/session-start"
    check "$plugin_dir: the session start script stays executable" [ -x "$dir/scripts/session-start" ]
  fi
  misnamed=''
  for skill in "$dir"/skills/*/SKILL.md; do
    folder=$(basename "$(dirname "$skill")")
    [ "$(sed -n 's/^name: //p' "$skill" | head -n 1)" = "$folder" ] || misnamed="$misnamed $folder"
  done
  check "$plugin_dir: each skill's frontmatter name is its folder name" eq "$misnamed" ''
  leftover=''
  for file in "$dir"/*.ts "$dir"/hooks/*.ts "$dir"/*.js "$dir"/*.py "$dir"/*.json "$dir"/*.yaml "$dir"/provider/* "$dir"/skills/*/SKILL.md; do
    folder=$(basename "$(dirname "$file")")
    case " $built_in " in *" $folder "* | *" ${folder#hep-} "* | *" ${folder#hep-qa-} "*) continue ;; esac
    [ ! -f "$file" ] || ! grep -q '{{' "$file" || leftover="$leftover $file"
  done
  check "$plugin_dir: no template syntax is left in the own skills and the extension" eq "$leftover" ''
done

skills_of() { for skill in "$tree/$1"/skills/*/; do basename "$skill"; done | LC_ALL=C sort | tr '\n' ' '; }
# skill_names <prefix> [keep]: the names of the own skills (but reload-models) and the Built-in ones,
# sorted: <prefix><name>, a hepos-<name> <prefix><name>; with keep, the names themselves.
skill_names() {
  for skill in brain-init doctor hepos-todo hepos-todo-grill-me hepos-todo-implement hepos-todo-spec hepos-todo-tickets setup $(sed -n "s/^skill //p" "$tree/src/skills.lock"); do
    if [ -n "${2:-}" ]; then echo "$skill"; else echo "$1${skill#hepos-}"; fi
  done | LC_ALL=C sort | tr "\n" " "
}
check 'omp/hep: skills are named hep-<name>, the Built-in hepos-brain hep-brain, without reload-models' \
  eq "$(skills_of omp/hep)" "$(skill_names hep-)"
check 'omp/hep-qa: skills are named hep-qa-<name>' eq "$(skills_of omp/hep-qa)" "$(skill_names hep-qa-)"
check 'pi/hep: skills are named hep-<name>, without reload-models' eq "$(skills_of pi/hep)" "$(skill_names hep-)"
check 'pi/hep-qa: the skills pass hep the qa environment and the pi harness, and install Registry skills' \
  contains "$(cat "$tree/pi/hep-qa/skills/hep-qa-setup/SKILL.md")" 'hep install registry --harness pi --env qa --skill <name>,… --yes'
check 'package.json: the repository root is the prod Pi package, loading pi/hep with the release version' \
  eq "$(json_field "$tree/package.json" '(j["pi"], j["version"])')" \
  "({'extensions': ['./pi/hep/hep.ts'], 'skills': ['./pi/hep/skills']}, '$(json_field "$tree/src/plugin.json" 'j["version"]')')"
check 'pi/hep-qa: its package.json is a Pi package root of its own (the pi-qa branch), without a version' \
  eq "$(json_field "$tree/pi/hep-qa/package.json" '(j["pi"], "version" in j)')" "({'extensions': ['./hep-qa.ts'], 'skills': ['./skills']}, False)"
check 'opencode/hep: skills are named hep-<name>, without reload-models' eq "$(skills_of opencode/hep)" "$(skill_names hep-)"
check 'opencode/hep-qa: the skills pass hep the qa environment and the opencode harness, and install Registry skills and agents' \
  contains "$(cat "$tree/opencode/hep-qa/skills/hep-qa-setup/SKILL.md")" 'hep install registry --harness opencode --env qa --skill <name>,… --agent <name>,… --yes'
check 'opencode/hep-qa: a skill names the other skills as OpenCode starts them' \
  contains "$(cat "$tree/opencode/hep-qa/skills/hep-qa-setup/SKILL.md")" '`@hep-qa-brain-init` skill'
check 'opencode/hep: its package.json loads server.ts as the server part and tui.ts as the terminal part, with the release version' \
  eq "$(json_field "$tree/opencode/hep/package.json" '(j["exports"], j["version"])')" \
  "({'.': './server.ts', './tui': './tui.ts'}, '$(json_field "$tree/src/plugin.json" 'j["version"]')')"
check 'opencode/hep: the server part needs nothing of the terminal part' \
  eq "$(grep -c 'tui\|opentui\|solid-js\|scripts/panel\|opencode-live' "$tree/opencode/hep/server.ts")" 0
check 'opencode/hep-qa: its package.json has no version' eq "$(json_field "$tree/opencode/hep-qa/package.json" '"version" in j')" False
check 'omp/hep: the Built-in skill is copied as it is, but for its name' \
  eq "$(sed 1,2d "$tree/omp/hep/skills/hep-brain/SKILL.md")" "$(sed 1,2d "$tree/src/skills/hepos-brain/SKILL.md")"
check 'omp/hep-qa: a skill names the other skills as omp starts them' \
  contains "$(cat "$tree/omp/hep-qa/skills/hep-qa-setup/SKILL.md")" '`/skill:hep-qa-brain-init` skill'
check 'plugins/hep-qa: a skill names the other skills as Claude Code starts them' \
  contains "$(cat "$tree/plugins/hep-qa/skills/setup/SKILL.md")" '`/hep-qa:brain-init` skill'
for plugin in hep hep-qa; do
  env=$(cat "$tree/omp/$plugin/env")
  setup=$(cat "$tree/omp/$plugin/skills/$plugin-setup/SKILL.md")
  check "omp/$plugin: Gateway changes stay in the running profile" \
    contains "$setup" "hep install gateway --harness omp --env $env --omp-profile \"<profile>\" --yes"
  check "omp/$plugin: selected agents stay in the running profile" \
    contains "$setup" "hep install registry --harness omp --env $env --omp-profile \"<profile>\" --agent <name>,… --yes"
done

check 'omp/hep: package.json loads the extension named after the plugin, with the release version' \
  eq "$(json_field "$tree/omp/hep/package.json" '(j["omp"]["extensions"], j["version"])')" "(['./hep.ts'], '$(json_field "$tree/src/plugin.json" 'j["version"]')')"
check 'omp/hep-qa: package.json loads hep-qa.ts, with the release version and -qa' \
  eq "$(json_field "$tree/omp/hep-qa/package.json" '(j["omp"]["extensions"], j["version"])')" \
  "(['./hep-qa.ts'], '$(json_field "$tree/src/plugin.json" 'j["version"]')-qa')"
check 'omp catalog: each plugin from omp/ with its version, hep-qa with -qa' \
  eq "$(json_field "$tree/.omp-plugin/marketplace.json" '[(p["name"], p["source"], p.get("version")) for p in j["plugins"]]')" \
  "[('hep', './omp/hep', '$(json_field "$tree/src/plugin.json" 'j["version"]')'), ('hep-qa', './omp/hep-qa', '$(json_field "$tree/src/plugin.json" 'j["version"]')-qa')]"
check 'omp catalog: named like the Claude Code one, so the install commands are the same' \
  eq "$(json_field "$tree/.omp-plugin/marketplace.json" 'j["name"]')" "$(json_field "$tree/.claude-plugin/marketplace.json" 'j["name"]')"

# --- Codex ----------------------------------------------------------------------------

check 'codex/hep: skills keep their names, as Codex prefixes them with the plugin (hep:setup), without reload-models' \
  eq "$(skills_of codex/hep)" "$(skill_names '' keep)"
check 'codex/hep-qa: a skill names the other skills as Codex mentions them' \
  contains "$(cat "$tree/codex/hep-qa/skills/setup/SKILL.md")" '`$hep-qa:brain-init` skill'
check 'codex/hep-qa: the skills pass hep the qa environment and the codex harness, and install Registry skills and agents' \
  contains "$(cat "$tree/codex/hep-qa/skills/setup/SKILL.md")" 'hep install registry --harness codex --env qa --skill <name>,… --agent <name>,… --yes'
check 'codex/hep-qa: setup names the QA provider'"'"'s profile' \
  contains "$(cat "$tree/codex/hep-qa/skills/setup/SKILL.md")" 'codex --profile hep-qa-infra'
check 'codex/hep: a Brain decline goes to the data directory Codex gives the hook' \
  contains "$(cat "$tree/codex/hep/skills/brain-init/SKILL.md")" 'data="${CODEX_HOME:-$HOME/.codex}/plugins/data/hep-hepos"'
check 'brain-init offers task recall only where a hook runs it' \
  sh -c 'grep -q hep.brainRecall "$1/plugins/hep/skills/brain-init/SKILL.md" &&
    grep -q hep.brainRecall "$1/omp/hep/skills/hep-brain-init/SKILL.md" &&
    grep -q hep.brainRecall "$1/copilot/hep/skills/hep-brain-init/SKILL.md" &&
    ! grep -q hep.brainRecall "$1/cursor/hep/skills/hep-brain-init/SKILL.md" "$1/codex/hep/skills/brain-init/SKILL.md" "$1/kiro/hep/skills/hep-brain-init/SKILL.md" "$1/antigravity/hep/skills/hep-brain-init/SKILL.md" &&
    [ ! -e "$1/codex/hep/scripts/task-recall.mjs" ] && [ ! -e "$1/kiro/hep/scripts/task-recall.mjs" ] && [ ! -e "$1/antigravity/hep/scripts/task-recall.mjs" ]' sh "$tree"
check 'codex/hep: the manifest has the release version and points at the skills, hepm and the hook' \
  eq "$(json_field "$tree/codex/hep/.codex-plugin/plugin.json" '(j["name"], j["version"], j["skills"], j["mcpServers"], j["hooks"])')" \
  "('hep', '$(json_field "$tree/src/plugin.json" 'j["version"]')', './skills/', './.mcp.json', './hooks/hooks.json')"
check 'codex/hep-qa: the manifest is named hep-qa and has no version' \
  eq "$(json_field "$tree/codex/hep-qa/.codex-plugin/plugin.json" '(j["name"], "version" in j)')" "('hep-qa', False)"
check 'codex/hep: the SessionStart hook runs the session start for Codex from the installed plugin' \
  eq "$(json_field "$tree/codex/hep/hooks/hooks.json" '[h["command"] for g in j["hooks"]["SessionStart"] for h in g["hooks"]]')" \
  "['sh -c \\'[ ! -r \"\$1\" ] || sh \"\$@\" || :\\' sh \"\${PLUGIN_ROOT}/scripts/session-start\" codex']"
for plugin in hep hep-qa; do
  check "codex/$plugin: each hook has a name to decide on its trust, as Codex calls one without a statusMessage \"Unnamed hook\"" \
    eq "$(json_field "$tree/codex/$plugin/hooks/hooks.json" 'len({h["statusMessage"] for g in j["hooks"].values() for e in g for h in e["hooks"] if h["statusMessage"].startswith("'"$plugin"': ")}) == len(j["hooks"])')" True
  check "codex/$plugin: Setup and Doctor match \$$plugin at the start of their name in Codex's list, like the hepos- skills" \
    eq "$(sed -n 's/^  display_name: //p' "$tree/codex/$plugin"/skills/*/agents/openai.yaml | tr '\n' ' ')" "\"$plugin doctor\" \"$plugin setup\" "
  check "codex/$plugin: its starter prompts name skills it has" \
    eq "$(json_field "$tree/codex/$plugin/.codex-plugin/plugin.json" '[p.split("$")[1] for p in j["interface"]["defaultPrompt"]]')" "['$plugin:setup', '$plugin:doctor']"
done
check 'Codex catalog: each plugin from codex/, named like the Claude Code catalog' \
  eq "$(json_field "$tree/.agents/plugins/marketplace.json" '(j["name"], [(p["name"], p["source"]["path"], p["policy"]["installation"]) for p in j["plugins"]])')" \
  "('$(json_field "$tree/.claude-plugin/marketplace.json" 'j["name"]')', [('hep', './codex/hep', 'AVAILABLE'), ('hep-qa', './codex/hep-qa', 'AVAILABLE')])"

# --- Kiro and Antigravity -------------------------------------------------------------

release=$(json_field "$tree/src/plugin.json" 'j["version"]')
for target in kiro antigravity; do
  check "$target/hep: skills are named hep-<name>, the Built-in hepos-brain hep-brain, without reload-models" \
    eq "$(skills_of "$target/hep")" "$(skill_names hep-)"
  check "$target/hep-qa: skills are named hep-qa-<name>" eq "$(skills_of "$target/hep-qa")" "$(skill_names hep-qa-)"
  for plugin in hep hep-qa; do
    setup=$(cat "$tree/$target/$plugin/skills/$plugin-setup/SKILL.md")
    check "$target/$plugin: setup runs no hep install gateway, as hep has no Gateway install for it" lacks "$setup" 'hep install gateway'
    check "$target/$plugin: setup runs no hep install registry, as hep has no Registry install for it" lacks "$setup" 'hep install registry'
    check "$target/$plugin: setup says why it skips the Registry" contains "$setup" 'hep has no Registry install for'
    check "$target/$plugin: doctor checks no Gateway or Registry install" \
      lacks "$(cat "$tree/$target/$plugin/skills/$plugin-doctor/SKILL.md")" 'gateway.installs'
    check "$target/$plugin: a Brain decline goes to the state directory the session start reads" \
      contains "$(cat "$tree/$target/$plugin/skills/$plugin-brain-init/SKILL.md")" "data=\"\${XDG_STATE_HOME:-\$HOME/.local/state}/hep-plugin/$target-$plugin\""
  done
done
check 'kiro/hep-qa: setup names hepm as Kiro namespaces a power'"'"'s server' \
  contains "$(cat "$tree/kiro/hep-qa/skills/hep-qa-setup/SKILL.md")" '`power-hep-qa-hepm` (https://gw.mcp.qa.hep.dev/)'
check 'antigravity/hep-qa: setup names hepm as Antigravity namespaces a plugin'"'"'s server' \
  contains "$(cat "$tree/antigravity/hep-qa/skills/hep-qa-setup/SKILL.md")" '`hep-qa_hepm` (https://gw.mcp.qa.hep.dev/)'
check 'antigravity/hep-qa: a skill names the other skills as Antigravity starts them' \
  contains "$(cat "$tree/antigravity/hep-qa/skills/hep-qa-setup/SKILL.md")" '`/hep-qa:hep-qa-brain-init` skill'
for plugin in hep hep-qa; do
  setup=$(cat "$tree/antigravity/$plugin/skills/$plugin-setup/SKILL.md")
  case $plugin in hep) host=https://gw.llm.hep.dev ;; *) host=https://gw.llm.qa.hep.dev ;; esac
  check "antigravity/$plugin: Setup points Antigravity CLI at its own environment's Gateway, and says who cannot use it" \
    eq "$(contains "$setup" "export GOOGLE_GEMINI_BASE_URL=$host" && contains "$setup" 'The Antigravity App and IDE cannot' && echo ok)" ok
done
check 'repository root: as an Antigravity plugin it is antigravity/hep, with every path in place, so that its address installs no other tool'"'"'s version' \
  "$python" - "$tree" <<'EOF'
import json, os, re, sys
root = sys.argv[1]
load = lambda path: json.load(open(f"{root}/{path}"))
manifest, native = load(".antigravity-plugin/plugin.json"), load("antigravity/hep/plugin.json")
[skills] = manifest.pop("skills")
assert manifest == native and os.path.samefile(f"{root}/{skills}", f"{root}/antigravity/hep/skills")
assert load("mcp_config.json") == load("antigravity/hep/mcp_config.json")
[hook] = load("hooks.json")["hep-session-start"]["SessionStart"]
script = re.fullmatch(r"sh (\S+) antigravity", hook["command"])[1]
assert os.path.samefile(f"{root}/{script}", f"{root}/antigravity/hep/scripts/session-start")
EOF

# Agent Plugins 1.1's closed manifest: a field outside it, or an author field outside name, email and url, keeps Kiro from loading the power.
for plugin in hep hep-qa; do
  check "kiro/$plugin: an Agent Plugins 1.1 manifest named $plugin with the release version and only the spec's fields" \
    eq "$(json_field "$tree/kiro/$plugin/plugin.json" '(j["$schema"], j["name"], j["version"], set(j) <= {"$schema", "name", "displayName", "version", "description", "author", "homepage", "repository", "license", "privacyPolicyUrl", "termsOfServiceUrl", "keywords", "extensions"}, set(j["author"]) <= {"name", "email", "url"}, bool(j["keywords"]))')" \
    "('https://agent-plugins.org/schemas/1.1.0/plugin.schema.json', '$plugin', '$release', True, True, True)"
  check "kiro/$plugin: the 1.1 hooks.json runs the session start for Kiro with sh, from the installed power" \
    eq "$(json_field "$tree/kiro/$plugin/hooks.json" '(j["$schema"], j["hooks"])')" \
    "('https://agent-plugins.org/schemas/1.1.0/hooks.schema.json', {'SessionStart': [{'args': ['\${PLUGIN_ROOT}/scripts/session-start', 'kiro'], 'command': 'sh'}]})"
  check "kiro/$plugin: dev.kiro/INSTRUCTIONS.md introduces the power's skills" \
    contains "$(cat "$tree/kiro/$plugin/dev.kiro/INSTRUCTIONS.md")" "\`/$plugin-setup\`"
  check "antigravity/$plugin: a native manifest named $plugin with the release version and only the schema's fields" \
    eq "$(json_field "$tree/antigravity/$plugin/plugin.json" '(j["$schema"], j["name"], j["version"], set(j) <= {"$schema", "name", "displayName", "description", "version", "disabled", "logo", "suggestedPrompts", "skills", "author", "homepage", "repository", "license", "keywords", "extensions"}, len(j["suggestedPrompts"]) <= 3)')" \
    "('https://antigravity.google/schemas/v1/plugin.json', '$plugin', '$release', True, True)"
  check "antigravity/$plugin: the native hooks.json runs the session start for Antigravity from the plugin root" \
    eq "$(json_field "$tree/antigravity/$plugin/hooks.json" 'j')" \
    "{'$plugin-session-start': {'SessionStart': [{'type': 'command', 'command': 'sh ./scripts/session-start antigravity', 'timeout': 5}]}}"
done

# --- generate --check -----------------------------------------------------------------

setup_order() { grep -oE 'hep install brain .*--yes|For hepm only, finish here' "$1" | cut -d ' ' -f 1-3 | tr '\n' ';'; }
check 'Setup: someone who wants hepm only also hears the offer to allow Brain reads' \
  eq "$(setup_order "$tree/plugins/hep/skills/setup/SKILL.md")" 'hep install brain;For hepm only,;'
check 'Setup: other harnesses have no such offer' eq "$(setup_order "$tree/codex/hep/skills/setup/SKILL.md")" 'For hepm only,;'

check 'generate --check: passes on fresh outputs' "$tree/scripts/generate" --check

scratch() { # scratch <name>: a fresh copy of the tree to change
  stale=$work/stale-$1
  cp -R "$tree" "$stale"
}
refuses_stale() { ! "$stale/scripts/generate" --check > /dev/null 2>&1; }
refuses_generating() { ! "$stale/scripts/generate" > /dev/null 2>&1; }

scratch source
printf 'Run it twice.\n' >> "$stale/src/skills/setup/SKILL.md"
check 'generate --check: fails when src/ changed after generating' refuses_stale
scratch edited
printf '\n' >> "$stale/omp/hep-qa/skills/hep-qa-doctor/SKILL.md"
check 'generate --check: fails when an output was edited by hand' refuses_stale
scratch extra
: > "$stale/plugins/hep/skills/extra.md"
check 'generate --check: fails on a file only the committed output has' refuses_stale
scratch mode
chmod -x "$stale/omp/hep/scripts/session-start"
check 'generate --check: fails when a script lost its executable bit' refuses_stale
scratch missing
rm -rf "$stale/omp/hep-qa"
check 'generate --check: fails when an output is missing' refuses_stale
scratch catalog
rm "$stale/.omp-plugin/marketplace.json"
check 'generate --check: fails when the omp catalog is missing' refuses_stale
scratch root-package
printf '\n' >> "$stale/package.json"
check 'generate --check: fails when the root package.json was edited' refuses_stale
scratch codex-catalog
rm "$stale/.agents/plugins/marketplace.json"
check 'generate --check: fails when the Codex catalog is missing' refuses_stale
for target in copilot cursor; do
  case $target in copilot) catalog=.github/plugin ;; cursor) catalog=.cursor-plugin ;; esac
  check "$target catalog: lists both plugins, in $target/, with the release version" \
    eq "$(json_field "$tree/$catalog/marketplace.json" '(j["name"], [(p["name"], p["source"], p["version"]) for p in j["plugins"]], "omp" in json.dumps(j))')" \
    "('hepos', [('hep', './$target/hep', '$release'), ('hep-qa', './$target/hep-qa', '$release')], False)"
  scratch "$target-catalog"
  rm "$stale/$catalog/marketplace.json"
  check "generate --check: fails when the $target catalog is missing" refuses_stale
done
scratch kiro
rm "$stale/kiro/hep/hooks.json"
check 'generate --check: fails when a Kiro output is missing' refuses_stale
scratch antigravity
printf '\n' >> "$stale/antigravity/hep-qa/plugin.json"
check 'generate --check: fails when an Antigravity output was edited' refuses_stale

# --- Templates ------------------------------------------------------------------------

scratch hermes_cache
mkdir "$stale/hermes/hep/__pycache__"
touch "$stale/hermes/hep/__pycache__/__init__.cpython-314.pyc"
check 'generate: loading a linked Hermes plugin does not invalidate its source tree' "$stale/scripts/generate" --check

scratch dangling
printf '\nSee the {{skill:reload-models}} skill.\n' >> "$stale/src/skills/doctor/SKILL.md"
check 'generate: refuses a {{skill:…}} naming a skill the harness does not get' refuses_generating
scratch unknown
printf '\n{{nonesuch}}\n' >> "$stale/src/skills/doctor/SKILL.md"
check 'generate: refuses an unknown variable' refuses_generating
scratch unversioned
printf '\n{{#if qa}}\n{{version}}\n{{/if}}\n' >> "$stale/src/skills/doctor/SKILL.md"
check 'generate: refuses {{version}} in hep-qa, which has none' refuses_generating
scratch two-else
printf '\n{{#if omp}}\na\n{{else}}\nb\n{{else}}\nc\n{{/if}}\n' >> "$stale/src/skills/doctor/SKILL.md"
check 'generate: refuses a second {{else}} in one {{#if}}' refuses_generating
scratch unclosed
printf '\n{{#if omp}}\nomp only\n' >> "$stale/src/skills/doctor/SKILL.md"
check 'generate: refuses an {{#if}} without {{/if}}' refuses_generating
scratch clash
mkdir "$stale/src/skills/brain"
printf -- '---\nname: brain\ndescription: x\n---\n' > "$stale/src/skills/brain/SKILL.md"
check 'generate: refuses an own skill named like a Built-in one outside Claude Code (brain, hepos-brain)' refuses_generating
scratch failed
outputs() { # the generated files and their checksums
  # shellcheck disable=SC2046 # the generated paths are words
  (cd "$stale" && find $(scripts/generate --paths) -type f -exec cksum {} + | sort)
}
before=$(outputs)
check 'generate --paths: names every generated path' contains "$before" ' openclaw/hep-qa/index.js'
printf '\n{{nonesuch}}\n' >> "$stale/src/skills/setup/SKILL.md"
"$stale/scripts/generate" > /dev/null 2>&1
check 'generate: a failed run leaves the committed plugins as they were' \
  eq "$(outputs)" "$before"

scratch conditions
mkdir "$stale/src/skills/fixture"
cat > "$stale/src/skills/fixture/SKILL.md" <<'EOF'
---
name: fixture
description: x
---
{{#if claude-code}}
claude {{plugin}}
{{else}}
{{#if prod}}
prod {{harness_name}}
{{else}}
qa {{harness}}
{{/if}}
{{/if}}
{{#if omp,versioned}}
omp-or-versioned
{{/if}}
---
harnesses: not frontmatter
---
EOF
"$stale/scripts/generate"
body() { sed 1,4d "$stale/$1/SKILL.md" | tr '\n' ' '; }
check 'generate: {{#if}}, {{else}} and nesting by harness, environment and version' \
  eq "$(body plugins/hep/skills/fixture)|$(body plugins/hep-qa/skills/fixture)|$(body omp/hep/skills/hep-fixture)|$(body omp/hep-qa/skills/hep-qa-fixture)|$(body pi/hep-qa/skills/hep-qa-fixture)|$(body codex/hep-qa/skills/fixture)" \
  'claude hep omp-or-versioned --- harnesses: not frontmatter --- |claude hep-qa --- harnesses: not frontmatter --- |prod omp omp-or-versioned --- harnesses: not frontmatter --- |qa omp omp-or-versioned --- harnesses: not frontmatter --- |qa pi --- harnesses: not frontmatter --- |qa codex --- harnesses: not frontmatter --- '

exit "$failed"
