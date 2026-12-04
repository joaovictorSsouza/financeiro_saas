from .base import *  # noqa: F403

DEBUG = False
ALLOWED_HOSTS = ["testserver", "localhost"]

# Hash rápido para acelerar os testes.
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# Cache em memória: isola os testes e evita depender da tabela de cache.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

REST_FRAMEWORK = {**REST_FRAMEWORK, "TEST_REQUEST_DEFAULT_FORMAT": "json"}  # noqa: F405

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

# Pluggy: valores fictícios. Os testes nunca chamam a Pluggy de verdade (respx/fakes) e
# nunca usam as credenciais do .env.
PLUGGY_CLIENT_ID = "client-id-de-teste"
PLUGGY_CLIENT_SECRET = "client-secret-de-teste"  # noqa: S105
PLUGGY_API_URL = "https://api.pluggy.teste"
PLUGGY_CLIENT_SECRET_CRIADO_EM = None
PLUGGY_WEBHOOK_SECRET = "segredo-do-webhook-de-teste-com-tamanho-suficiente"  # noqa: S105
PLUGGY_WEBHOOK_SIGNING_SECRET = ""
API_URL_PUBLICA = "https://api.exemplo.com"
PLUGGY_DIAS_PRIMEIRA_SYNC = 365

# Backup: desligado nos testes (cada teste liga com valores fictícios quando precisa).
BACKUP_S3_ENDPOINT = ""
BACKUP_S3_BUCKET = ""
BACKUP_S3_ACCESS_KEY_ID = ""
BACKUP_S3_SECRET_ACCESS_KEY = ""
BACKUP_S3_REGION = "auto"
BACKUP_CHAVE_CRIPTOGRAFIA = ""
