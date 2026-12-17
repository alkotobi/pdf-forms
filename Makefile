SHELL := /bin/bash
NV_DIR ?= ../nativeView
NV_LIB_DIR ?= $(NV_DIR)/build-go-shared
MACOSX_MIN ?= 13.0
NV_LDFLAGS ?= -L$(abspath $(NV_LIB_DIR)) -Wl,-rpath,$(abspath $(NV_LIB_DIR)) -mmacosx-version-min=$(MACOSX_MIN)
APP_NAME ?= PDF Forms
APP_BUNDLE ?= dist/$(APP_NAME).app

.PHONY: deps web go-build build app run run-app test web-test web-check go-check e2e check size fmt clean

deps:
	cd web && npm ci

web:
	cd web && npm run build
	mkdir -p internal/webassets/dist
	rsync -a --delete --exclude .gitkeep web/dist/ internal/webassets/dist/

go-build:
	mkdir -p bin
	MACOSX_DEPLOYMENT_TARGET=$(MACOSX_MIN) CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go build -trimpath -o bin/pdf-forms ./cmd/pdf-forms

build: app

app: web go-build
	APP_BUNDLE="$(APP_BUNDLE)" NV_LIB_DIR="$(abspath $(NV_LIB_DIR))" ./scripts/make-app-bundle.sh

run: build
	./bin/pdf-forms

run-app: build
	open "$(APP_BUNDLE)"

test: web-test go-check

web-test:
	cd web && npm test

web-check:
	cd web && npm run typecheck
	cd web && npm run lint
	cd web && npm test

go-check:
	MACOSX_DEPLOYMENT_TARGET=$(MACOSX_MIN) CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go vet ./cmd/... ./internal/...
	MACOSX_DEPLOYMENT_TARGET=$(MACOSX_MIN) CGO_ENABLED=1 CGO_LDFLAGS="$(NV_LDFLAGS)" go test ./cmd/... ./internal/...

e2e:
	cd web && npm run e2e

check: web-check go-check size

size:
	./scripts/check-size.sh

fmt:
	cd web && npm run format
	gofmt -w $$(find . -name '*.go' -not -path './web/node_modules/*' -not -path './web/dist/*')

clean:
	rm -rf bin dist web/dist web/test-results web/playwright-report internal/webassets/dist
	mkdir -p internal/webassets/dist
	touch internal/webassets/dist/.gitkeep
