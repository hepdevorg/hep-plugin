#!/bin/sh
# The session-start hook's time budget with a hanging hep.
# shellcheck source=tests/lib
. "$(dirname -- "$0")/lib"

# --- Time budget and failures ------------------------------------------------------------

new_case hanging
set_up prod
: > "$case_dir/fake/hang"
run_hook
check 'hanging hep: the hook exits 0' eq "$status" 0
check "hanging hep: the hook returns within 3 s (took ${elapsed_ms} ms)" [ "$elapsed_ms" -lt 3000 ]
check 'hanging hep: labels the check pending without guessing Setup' contains "$context" 'is pending'
check 'hanging hep: offers a terminal check' contains "$context" 'hep doctor --harness claude-code --env prod'
check 'hanging hep: no Setup guess' lacks "$context" '/hep:setup'

new_case hanging-omp omp/hep
: > "$case_dir/fake/hang"
run_omp_hook OMP_PROFILE=default
check 'omp, hanging hep: a check still running is nothing to tell the person' eq "$context" ''

exit "$failed"
