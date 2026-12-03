SHELL := /bin/bash
NV_DIR ?= ../nativeView
NV_LIB_DIR ?= $(NV_DIR)/build-go-shared
NV_LDFLAGS ?= -L$(abspath $(NV_LIB_DIR)) -Wl,-rpath,$(abspath $(NV_LIB_DIR))

.PHONY: deps web go-build build run test web-test web-check go-check e2e check size fmt clean

deps:
	cd web && npm ci

web:
	cd web && npm run build
	mkdir -p internal/webassets/dist
	rsync -a --delete --exclude .gitkeep web/dist/ internal/webassets/dist/

go-build:
	mkdir -p bin
	CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go build -trimpath -o bin/pdf-forms ./cmd/pdf-forms

build: web go-build

run: build
	./bin/pdf-forms

test: web-test go-check

web-test:
	cd web && npm test

web-check:
	cd web && npm run typecheck
	cd web && npm run lint
	cd web && npm test

go-check:
	CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go vet ./cmd/... ./internal/...
	CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go test ./cmd/... ./internal/...

e2e:
	cd web && npm run e2e

check: web-check go-check size

size:
	./scripts/check-size.sh

fmt:
	cd web && npm run format
	gofmt -w $$(find . -name '*.go' -not -path './web/node_modules/*' -not -path './web/dist/*')

clean:
	rm -rf bin web/dist web/test-results web/playwright-report internal/webassets/dist
	mkdir -p internal/webassets/dist
	touch internal/webassets/dist/.gitkeep
