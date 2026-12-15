.POSIX:

SHELL_SCRIPTS = plugins/hep/scripts/session-start plugins/hep/scripts/brain-decline scripts/vendor-skills tests/run

check: validate test lint

validate:
	claude plugin validate . --strict
	claude plugin validate plugins/hep --strict

test:
	tests/run

lint:
	@if command -v shellcheck >/dev/null 2>&1; then \
		shellcheck $(SHELL_SCRIPTS); \
	else \
		echo 'shellcheck is not installed; skipping lint'; \
	fi

.PHONY: check validate test lint
