# Convenience targets for Linux/macOS development. Windows users: use the direct commands in
# docs/development.md (PowerShell).

BLOOD ?= blood
DIST ?= dist

.PHONY: lock check lint test build verify docker clean

lock:
	$(BLOOD) pkg lock && $(BLOOD) pkg fetch

check:
	$(BLOOD) check

lint:
	$(BLOOD) lint

test:
	$(BLOOD) test

build:
	mkdir -p $(DIST)
	$(BLOOD) build vessel.main -o $(DIST)/vessel

# Full local gate (on Linux/macOS where package.lock matches the host).
verify: lock check lint test build

docker:
	docker build -t vessel:local .

clean:
	rm -rf $(DIST)
