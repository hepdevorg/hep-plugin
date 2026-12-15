.POSIX:

SHELL_SCRIPTS = plugins/hep/scripts/session-start plugins/hep/scripts/brain-decline \
	scripts/generate-hep-qa scripts/release scripts/validate scripts/vendor-skills tests/run tests/lib tests/*.sh

check: generated validate test lint

generated:
	scripts/generate-hep-qa --check

validate:
	scripts/validate . plugins/hep plugins/hep-qa

test:
	tests/run

lint:
	@if command -v shellcheck >/dev/null 2>&1; then \
		shellcheck -x $(SHELL_SCRIPTS); \
	else \
		echo 'shellcheck is not installed; skipping lint'; \
	fi

.PHONY: check generated validate test lint
