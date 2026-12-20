PREFIX ?= $(HOME)/.local
SRC_HOME ?= $(CURDIR)
VERSION := $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
COMMIT := $(shell git rev-parse --short HEAD 2>/dev/null || echo unknown)

.PHONY: install
install:
	mkdir -p $(PREFIX)/bin
	bun build --compile --define BAKED_CANON_HOME='"$(SRC_HOME)"' --define BAKED_CANON_VERSION='"$(VERSION)"' --define BAKED_CANON_COMMIT='"$(COMMIT)"' --outfile $(PREFIX)/bin/canon src/cli.ts

