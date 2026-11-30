# syntax=docker/dockerfile:1

# Imagem do frontend: build com Node e servido pelo nginx (que também faz o proxy de
# /api/, /admin/ e /static/ para o backend). Build path no Easypanel: frontend/.

# ---------- Estágio 1: build -----------------------------------------------------------
FROM node:22-alpine AS build

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app

# Dependências (camada cacheada enquanto o lockfile não mudar).
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# Commit do build, exposto em /versao.json (o job de deploy espera esse valor mudar). O
# Easypanel passa GIT_SHA como build arg. Declarado só aqui, depois do build, para não
# invalidar o cache das camadas anteriores.
ARG GIT_SHA=""
RUN printf '{"versao":"%s"}\n' "$GIT_SHA" > dist/versao.json

# ---------- Estágio 2: nginx (não root, porta 8080) ------------------------------------
FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime

# Endereço interno da API no Easypanel: http://<projeto>_<serviço>:8000.
ENV API_UPSTREAM=http://api:8000 \
    NGINX_RESOLVER=127.0.0.11 \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|NGINX_RESOLVER)$"

COPY nginx/seguranca.conf /etc/nginx/snippets/seguranca.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/versao.json || exit 1
