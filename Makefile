.DEFAULT_GOAL := help
MANAGE := uv run python manage.py

.PHONY: help setup up up-api down run worker sincronizar backup testar-backup test lint format migrate makemigrations superuser convite shell \
	front-install front-dev front-test front-e2e front-lint front-format front-build front-gen-api

help: ## Lista os comandos disponíveis
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

setup: ## Instala dependências, cria .env, sobe o Postgres, migra e cria a tabela de cache
	uv sync
	@test -f .env || (cp .env.example .env && echo ".env criado a partir do .env.example")
	uv run pre-commit install
	docker compose up -d --wait postgres
	$(MANAGE) migrate
	$(MANAGE) createcachetable

up: ## Sobe o Postgres local
	docker compose up -d --wait postgres

up-api: ## Sobe Postgres, API (:8000) e frontend (:8080) com as imagens de produção
	docker compose --profile api up -d --build --wait

down: ## Para os containers
	docker compose --profile api down

run: ## Roda a API em modo desenvolvimento (http://localhost:8000)
	$(MANAGE) runserver 0.0.0.0:8000

worker: ## Roda o worker da fila (django-q2): sincronizações e a rotina diária
	$(MANAGE) qcluster

sincronizar: ## Sincroniza agora as conexões com a Pluggy (ex.: make sincronizar ARGS="--email x@y.com")
	$(MANAGE) sincronizar_pluggy $(ARGS)

backup: ## Faz o backup do banco agora (precisa das variáveis BACKUP_* no .env)
	$(MANAGE) fazer_backup

testar-backup: ## Backup e restauração de ponta a ponta em Docker (Postgres + S3 de teste)
	scripts/testar_backup_local.sh

test: ## Roda os testes
	uv run pytest

lint: ## Verifica lint e formatação
	uv run ruff check .
	uv run ruff format --check .

format: ## Corrige lint e formata o código
	uv run ruff check --fix .
	uv run ruff format .

migrate: ## Aplica as migrations
	$(MANAGE) migrate

makemigrations: ## Gera novas migrations
	$(MANAGE) makemigrations

superuser: ## Cria um superusuário
	$(MANAGE) createsuperuser

convite: ## Gera um convite (ex.: make convite ARGS="--email fulano@x.com --dias 7")
	$(MANAGE) criar_convite $(ARGS)

shell: ## Abre o shell do Django
	$(MANAGE) shell

# --- Frontend (frontend/, PWA em React) ----------------------------------------------
FRONT := pnpm --dir frontend

front-install: ## Instala as dependências do frontend (pnpm)
	$(FRONT) install --frozen-lockfile

front-dev: ## Roda o frontend em http://localhost:5173 (proxy de /api para o make run)
	$(FRONT) dev

front-test: ## Testes do frontend (Vitest)
	$(FRONT) test

# Ponta a ponta (Playwright, WebKit emulando o iPhone) na imagem oficial do Playwright, que já
# traz o WebKit e as bibliotecas do sistema. A versão da imagem é a do @playwright/test instalado.
PLAYWRIGHT_VERSAO = $(shell node -p "require('./frontend/node_modules/@playwright/test/package.json').version" 2>/dev/null)

front-e2e: ## Testes de ponta a ponta do frontend (Playwright/WebKit, via Docker; API falsa)
	@test -n "$(PLAYWRIGHT_VERSAO)" || { echo "Rode make front-install antes."; exit 1; }
	docker run --rm --ipc=host --user "$$(id -u):$$(id -g)" -e HOME=/tmp \
		-v "$(CURDIR)/frontend:/app" -w /app \
		mcr.microsoft.com/playwright:v$(PLAYWRIGHT_VERSAO)-noble npx playwright test $(ARGS)

front-lint: ## Lint do frontend (ESLint + Prettier) e checagem de tipos
	$(FRONT) lint
	$(FRONT) typecheck

front-format: ## Formata o frontend (Prettier + ESLint --fix)
	$(FRONT) format

front-build: ## Build de produção do frontend (frontend/dist)
	$(FRONT) build

front-gen-api: ## Regenera os tipos da API (frontend/src/api) a partir do OpenAPI do backend
	$(FRONT) gen:api
