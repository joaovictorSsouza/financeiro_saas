"""Settings comuns a todos os ambientes.

Toda configuração sensível ou que varia por ambiente vem de variáveis de ambiente
(django-environ). Em desenvolvimento, um arquivo `.env` na raiz é lido se existir.
"""

from datetime import date, timedelta
from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env", overwrite=False)


def _data_opcional(valor: str):
    """AAAA-MM-DD → date; vazio → None."""
    if not valor:
        return None
    try:
        return date.fromisoformat(valor)
    except ValueError as erro:
        raise ImproperlyConfigured(f"Data inválida (use AAAA-MM-DD): {valor!r}") from erro


SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])
CSRF_TRUSTED_ORIGINS = env.list("DJANGO_CSRF_TRUSTED_ORIGINS", default=[])

# Commit em execução, exposto no /api/health/ (campo "versao"). Em produção o Easypanel
# passa GIT_SHA como build arg e o Dockerfile o grava na imagem. Vazio fora do Docker.
VERSAO = env("GIT_SHA", default="")

DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "whitenoise.runserver_nostatic",
    "django.contrib.staticfiles",
]
THIRD_PARTY_APPS = [
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "corsheaders",
    "django_filters",
    "django_q",
]
LOCAL_APPS = [
    "apps.core",
    "apps.accounts",
    "apps.financas",
    "apps.dashboard",
    "apps.backup",
    "apps.bancos",
]
INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    # Primeiro, para medir a requisição inteira (Server-Timing e log de lentas).
    "apps.core.middleware.TempoRequisicaoMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# --- Banco de dados -------------------------------------------------------------
# DATABASE_URL, ex.: postgres://usuario:senha@host:5432/banco?sslmode=require
#
# Supabase (Session pooler, porta 5432): funciona com conexões persistentes
# (CONN_MAX_AGE > 0) e server-side cursors normalmente.
#
# ATENÇÃO: se um dia usarmos o Transaction pooler (porta 6543), é obrigatório:
#   DB_DISABLE_SERVER_SIDE_CURSORS=True  e  DB_CONN_MAX_AGE=0
DATABASES = {"default": env.db("DATABASE_URL")}
DATABASES["default"]["CONN_MAX_AGE"] = env.int("DB_CONN_MAX_AGE", default=60)
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True
DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = env.bool(
    "DB_DISABLE_SERVER_SIDE_CURSORS", default=False
)

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_USER_MODEL = "accounts.Usuario"

# --- Cache ----------------------------------------------------------------------
# DatabaseCache: compartilhado entre todos os workers do gunicorn (usado pelo
# throttling do DRF). A tabela é criada com `manage.py createcachetable`
# (entrypoint e `make setup`). Será trocado por Redis na fase da Pluggy.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "django_cache",
    }
}

# --- Django REST Framework -----------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    # Paginação por página (?page=2&page_size=100) e filtros com django-filter.
    "DEFAULT_PAGINATION_CLASS": "apps.core.paginacao.Paginacao",
    "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
    # Throttling por escopo (ScopedRateThrottle) nas views de login e registro.
    # O contador fica no cache "default" (DatabaseCache), compartilhado entre workers.
    "DEFAULT_THROTTLE_RATES": {
        "login": env("THROTTLE_LOGIN", default="5/min"),
        "registro": env("THROTTLE_REGISTRO", default="10/hour"),
    },
    # Quantos proxies confiáveis existem na frente (para ler o IP real em X-Forwarded-For).
    # 0 = usa REMOTE_ADDR. Em produção (Easypanel/Traefik) o padrão é 1.
    "NUM_PROXIES": env.int("DRF_NUM_PROXIES", default=0),
}

# --- OpenAPI (drf-spectacular) --------------------------------------------------
# Swagger UI em /api/docs/: liberado em DEBUG ou para usuário logado (sessão do admin
# ou Bearer). Sem login, redireciona para /admin/login/.
SPECTACULAR_SETTINGS = {
    "TITLE": "Financeiro API",
    "DESCRIPTION": "API do app de controle financeiro pessoal.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v1",
    "COMPONENT_SPLIT_REQUEST": True,
    "SERVE_AUTHENTICATION": [
        "rest_framework.authentication.SessionAuthentication",
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "SERVE_PERMISSIONS": ["apps.core.permissions.AutenticadoOuDebug"],
    # Vários models têm `tipo`/`status` com escolhas diferentes: nomes fixos para os enums.
    "ENUM_NAME_OVERRIDES": {
        "TipoCategoriaEnum": "apps.financas.models.Categoria.Tipo",
        "TipoContaEnum": "apps.financas.models.ContaFinanceira.Tipo",
        "TipoTransacaoEnum": "apps.financas.models.Transacao.Tipo",
        "StatusTransacaoEnum": "apps.financas.models.Transacao.Status",
        "TipoRecorrenciaEnum": "apps.financas.models.Recorrencia.Tipo",
        "StatusOcorrenciaEnum": "apps.financas.models.Ocorrencia.Status",
        "TipoProjecaoEnum": "apps.dashboard.projecao.TIPOS_DE_MES",
    },
}

# --- CORS -----------------------------------------------------------------------
# Origens do PWA, ex.: https://app.seudominio.com.br (lista separada por vírgulas).
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_URLS_REGEX = r"^/api/.*$"
CORS_ALLOW_CREDENTIALS = False  # JWT vai no header Authorization, não em cookie.

# --- JWT (simplejwt) ------------------------------------------------------------
# Access curto; refresh com rotação e blacklist (cada refresh só pode ser usado uma vez).
# Nesta fase o refresh vai no corpo da resposta (melhoria futura: cookie HttpOnly).
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_MINUTOS", default=15)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_DIAS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "SIGNING_KEY": env("JWT_SIGNING_KEY", default=SECRET_KEY),
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

# --- Senhas ---------------------------------------------------------------------
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# --- Internacionalização --------------------------------------------------------
LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

# --- Estáticos (admin) ----------------------------------------------------------
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# --- Pluggy (Meu Pluggy / Open Finance) ----------------------------------------
# Credenciais da aplicação na Pluggy: só no backend, nunca em logs nem no frontend.
PLUGGY_CLIENT_ID = env("PLUGGY_CLIENT_ID", default="")
PLUGGY_CLIENT_SECRET = env("PLUGGY_CLIENT_SECRET", default="")
PLUGGY_API_URL = env("PLUGGY_API_URL", default="https://api.pluggy.ai")
PLUGGY_TIMEOUT = env.float("PLUGGY_TIMEOUT", default=20.0)
# O client_secret vale 180 dias. Com a data de criação, o dashboard (superusuários) e a
# sincronização diária avisam a partir de 15 dias antes de vencer.
PLUGGY_CLIENT_SECRET_CRIADO_EM = _data_opcional(env("PLUGGY_CLIENT_SECRET_CRIADO_EM", default=""))
# Segredo que vai no path da URL do webhook. Vazio = webhook desligado (404).
PLUGGY_WEBHOOK_SECRET = env("PLUGGY_WEBHOOK_SECRET", default="")
# Segredo de assinatura (whsec_...) gerado no Dashboard da Pluggy. Definido = HMAC obrigatório.
PLUGGY_WEBHOOK_SIGNING_SECRET = env("PLUGGY_WEBHOOK_SIGNING_SECRET", default="")
# URL pública da API (https), usada para montar a URL do webhook no connect token.
API_URL_PUBLICA = env("API_URL_PUBLICA", default="").rstrip("/")
PLUGGY_DIAS_PRIMEIRA_SYNC = env.int("PLUGGY_DIAS_PRIMEIRA_SYNC", default=365)

# --- Backup diário (apps.backup) -------------------------------------------------
# Armazenamento compatível com S3 (Cloudflare R2, Backblaze B2, AWS S3). Sem estas
# variáveis, o backup fica desligado (aviso no log). Só o worker precisa delas.
BACKUP_S3_ENDPOINT = env("BACKUP_S3_ENDPOINT", default="")
BACKUP_S3_BUCKET = env("BACKUP_S3_BUCKET", default="")
BACKUP_S3_ACCESS_KEY_ID = env("BACKUP_S3_ACCESS_KEY_ID", default="")
BACKUP_S3_SECRET_ACCESS_KEY = env("BACKUP_S3_SECRET_ACCESS_KEY", default="")
BACKUP_S3_REGION = env("BACKUP_S3_REGION", default="auto")
# Chave PÚBLICA do age (age1...). A privada fica só com o dono, fora do servidor.
BACKUP_CHAVE_CRIPTOGRAFIA = env("BACKUP_CHAVE_CRIPTOGRAFIA", default="")

# --- Fila de tarefas (django-q2, broker no próprio Postgres) ----------------------
# Pensado para não pesar no pooler do Supabase: 1 worker e polling a cada 5 s. O cluster
# (`manage.py qcluster`) abre cerca de 3 + Q_WORKERS conexões (sentinela, pusher, monitor
# e workers).
Q_CLUSTER = {
    "name": "financeiro",
    "orm": "default",
    "workers": env.int("Q_WORKERS", default=1),
    "poll": env.float("Q_POLL", default=5.0),
    "timeout": env.int("Q_TIMEOUT", default=600),
    "retry": env.int("Q_TIMEOUT", default=600) + 60,
    "max_attempts": 1,
    "queue_limit": 10,
    "save_limit": 200,
    "catch_up": False,
    "ack_failures": True,
    "label": "Fila de tarefas",
}

# --- Desempenho ----------------------------------------------------------------
# Requisições acima disto (ms) são logadas como lentas (rota, queries e tempo de banco).
LOG_REQUISICAO_LENTA_MS = env.int("LOG_REQUISICAO_LENTA_MS", default=500)

# --- Logging --------------------------------------------------------------------
LOG_LEVEL = env("DJANGO_LOG_LEVEL", default="INFO")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"mascarar_segredos": {"()": "apps.core.logs.MascararSegredos"}},
    "formatters": {
        "simples": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"},
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "simples",
            "filters": ["mascarar_segredos"],
        },
    },
    "root": {"handlers": ["console"], "level": LOG_LEVEL},
}
