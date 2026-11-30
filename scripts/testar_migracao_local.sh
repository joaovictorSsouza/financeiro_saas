#!/usr/bin/env bash
# Teste local do scripts/migrar_banco.sh com dois Postgres 17 em Docker.
#
#   scripts/testar_migracao_local.sh
#
# Simula o Supabase: papéis anon e authenticated, e default privileges do postgres no
# public concedendo tudo a eles (como no projeto novo). A origem é preparada pelo fluxo real
# (migrate + dados criados pelos serviços do app). Casos:
#   1. destino vazio: copia, contagens iguais, RLS ativo, anon/authenticated sem SELECT,
#      sequences certas e `verificar_rls` do Django passando contra o destino;
#   2. destino já preenchido: aborta antes de copiar, sem mexer no destino;
#   3. saída: nenhuma URL nem senha aparece e o diretório temporário não sobra (também
#      quando a conexão falha).
# Precisa do Docker e do ambiente do backend (uv sync). Não toca no banco do docker-compose.

set -Eeuo pipefail
cd "$(dirname "$0")/.."

SUFIXO="$$"
REDE="migrar-teste-$SUFIXO"
ORIGEM="migrar-origem-$SUFIXO"
DESTINO="migrar-destino-$SUFIXO"
SENHA_ORIGEM="origem-S3nha@local"
SENHA_DESTINO="destino-S3nha#local"
PORTA_ORIGEM="${PORTA_ORIGEM:-55432}"
PORTA_DESTINO="${PORTA_DESTINO:-55433}"
TEMP="$(mktemp -d)"
TEMP_SCRIPT="$TEMP/tmp-do-script"
mkdir -p "$TEMP_SCRIPT"

limpar() {
  docker rm -f "$ORIGEM" "$DESTINO" >/dev/null 2>&1 || true
  docker network rm "$REDE" >/dev/null 2>&1 || true
  rm -rf -- "$TEMP"
}
trap limpar EXIT

ok() { printf '\033[32m  ok\033[0m %s\n' "$*"; }
erro() {
  printf '\033[31m  FALHOU\033[0m %s\n' "$*" >&2
  exit 1
}

codificar() { python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"; }

echo "== Subindo os dois Postgres 17"
docker network create "$REDE" >/dev/null
docker run -d --name "$ORIGEM" --network "$REDE" -p "127.0.0.1:$PORTA_ORIGEM:5432" \
  -e POSTGRES_PASSWORD="$SENHA_ORIGEM" postgres:17 >/dev/null
docker run -d --name "$DESTINO" --network "$REDE" -p "127.0.0.1:$PORTA_DESTINO:5432" \
  -e POSTGRES_PASSWORD="$SENHA_DESTINO" postgres:17 >/dev/null
for c in "$ORIGEM" "$DESTINO"; do
  for _ in $(seq 60); do
    docker exec "$c" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1 && break
    sleep 1
  done
  docker exec "$c" pg_isready -U postgres -h 127.0.0.1 >/dev/null || erro "$c não subiu"
done

psql_em() { docker exec -i "$1" psql -X -q -v ON_ERROR_STOP=1 -U postgres -tA "${@:2}"; }

SIMULAR_SUPABASE="
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO anon, authenticated;"
psql_em "$ORIGEM" -c "$SIMULAR_SUPABASE"
psql_em "$DESTINO" -c "$SIMULAR_SUPABASE"

URL_ORIGEM_HOST="postgres://postgres:$(codificar "$SENHA_ORIGEM")@127.0.0.1:$PORTA_ORIGEM/postgres?sslmode=disable"
URL_DESTINO_HOST="postgres://postgres:$(codificar "$SENHA_DESTINO")@127.0.0.1:$PORTA_DESTINO/postgres?sslmode=disable"

echo "== Preparando a origem (migrate + dados de exemplo)"
export DJANGO_SETTINGS_MODULE=config.settings.dev
DATABASE_URL="$URL_ORIGEM_HOST" uv run python manage.py migrate --noinput -v0
DATABASE_URL="$URL_ORIGEM_HOST" uv run python manage.py createcachetable
DATABASE_URL="$URL_ORIGEM_HOST" uv run python manage.py shell -v0 <<'PY'
import datetime
from django.utils import timezone
from apps.accounts.models import Usuario
from apps.accounts.services import gerar_tokens
from apps.accounts.signals import usuario_registrado
from apps.financas.models import Categoria, ContaFinanceira, Orcamento, Recorrencia
from apps.financas.services.casamento import preparar_mes
from apps.financas.services.ocorrencias import sincronizar_recorrencia
from apps.financas.services.transacoes import criar_transacao, dividir_transacao

hoje = timezone.localdate()
u = Usuario.objects.create_user(email="dono@exemplo.com", password="Senha-de-teste-42", nome="Dono")
usuario_registrado.send(sender=Usuario, usuario=u)
gerar_tokens(u)
corrente = ContaFinanceira.objects.create(usuario=u, nome="Corrente", saldo_centavos=150_000)
cartao = ContaFinanceira.objects.create(
    usuario=u, nome="Cartão", tipo="cartao_credito", saldo_centavos=-30_000, limite_centavos=500_000
)
gastos = list(Categoria.objects.filter(usuario=u, tipo="gasto"))
receita = Categoria.objects.filter(usuario=u, tipo="receita").first()
for i in range(40):
    criar_transacao(
        u, conta=cartao if i % 2 else corrente, data=hoje - datetime.timedelta(days=i),
        descricao=f"Compra {i}", valor_centavos=1_000 + i * 10, tipo="saida",
        categoria=gastos[i % len(gastos)],
    )
criar_transacao(u, conta=corrente, data=hoje, descricao="Salário", valor_centavos=800_000,
                tipo="entrada", categoria=receita)
grande = criar_transacao(u, conta=corrente, data=hoje, descricao="Mercado", valor_centavos=9_000,
                         tipo="saida", categoria=gastos[0])
dividir_transacao(grande, [{"valor_centavos": 4_000, "categoria": gastos[0]},
                           {"valor_centavos": 5_000, "categoria": gastos[1]}])
for nome, dia in (("Aluguel", 5), ("Internet", 15), ("Luz", 20)):
    sincronizar_recorrencia(Recorrencia.objects.create(
        usuario=u, nome=nome, valor_previsto_centavos=10_000, dia_do_mes=dia,
        categoria=gastos[0], inicio=hoje.replace(day=1) - datetime.timedelta(days=90)))
preparar_mes(u, hoje)
Orcamento.objects.create(usuario=u, categoria=gastos[0], mes_referencia=hoje.replace(day=1),
                         limite_centavos=50_000)
PY
ok "origem preparada"

# O script roda os containers na mesma rede dos bancos: hosts pelo nome do container.
export MIGRAR_DOCKER_NETWORK="$REDE"
export TMPDIR="$TEMP_SCRIPT"
ORIGEM_DATABASE_URL="postgres://postgres:$(codificar "$SENHA_ORIGEM")@$ORIGEM:5432/postgres?sslmode=disable"
DESTINO_DATABASE_URL="postgres://postgres:$(codificar "$SENHA_DESTINO")@$DESTINO:5432/postgres?sslmode=disable"
export ORIGEM_DATABASE_URL DESTINO_DATABASE_URL

sem_vazamento() {
  local arquivo="$1"
  for segredo in "$SENHA_ORIGEM" "$SENHA_DESTINO" "$(codificar "$SENHA_ORIGEM")" \
    "$(codificar "$SENHA_DESTINO")" "$ORIGEM_DATABASE_URL" "$DESTINO_DATABASE_URL" "postgres://"; do
    if grep -qF -- "$segredo" "$arquivo"; then erro "a saída mostrou uma URL ou senha"; fi
  done
  # Só os diretórios do script: o uv e o Python do teste também usam o TMPDIR.
  if compgen -G "$TEMP_SCRIPT/migrar_banco.*" >/dev/null; then
    erro "o diretório temporário do script sobrou"
  fi
}

echo "== Caso 1: destino vazio"
if ! scripts/migrar_banco.sh >"$TEMP/caso1.txt" 2>&1; then
  cat "$TEMP/caso1.txt"
  erro "a migração falhou"
fi
cat "$TEMP/caso1.txt"
grep -q "Contagens iguais em" "$TEMP/caso1.txt" || erro "não comparou as contagens"
grep -q "RLS ativo em todas" "$TEMP/caso1.txt" || erro "não conferiu o RLS"
grep -q "anon e authenticated sem SELECT" "$TEMP/caso1.txt" || erro "não conferiu as permissões"
ok "migração concluída com contagens iguais, RLS e permissões conferidos"

contagem() { psql_em "$1" -c "SELECT count(*) FROM financas_transacao"; }
[[ "$(contagem "$DESTINO")" == "$(contagem "$ORIGEM")" ]] || erro "transações diferentes"
[[ "$(contagem "$DESTINO")" -gt 40 ]] || erro "o destino deveria ter as transações"
ok "transações copiadas ($(contagem "$DESTINO"))"

com_select="$(psql_em "$DESTINO" -c "
  SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
     AND (has_table_privilege('anon', c.oid, 'SELECT')
          OR has_table_privilege('authenticated', c.oid, 'SELECT'))")"
[[ "$com_select" == "0" ]] || erro "anon/authenticated ainda leem $com_select tabelas"
na_origem="$(psql_em "$ORIGEM" -c "SELECT has_table_privilege('anon', 'financas_transacao', 'SELECT')")"
[[ "$na_origem" == "t" ]] || erro "a simulação do Supabase não concedeu SELECT na origem"
psql_em "$DESTINO" -c "CREATE TABLE public.tabela_nova_de_migration (id int)"
nova="$(psql_em "$DESTINO" -c "SELECT has_table_privilege('anon', 'tabela_nova_de_migration', 'SELECT')")"
psql_em "$DESTINO" -c "DROP TABLE public.tabela_nova_de_migration"
[[ "$nova" == "f" ]] || erro "os default privileges ainda concedem a anon"
ok "anon/authenticated sem SELECT (na origem tinham) e tabelas novas não voltam a conceder"

echo "-- Django contra o destino"
DATABASE_URL="$URL_DESTINO_HOST" uv run python manage.py verificar_rls >"$TEMP/rls.txt" 2>&1 ||
  {
    cat "$TEMP/rls.txt"
    erro "verificar_rls falhou no destino"
  }
ok "verificar_rls passou no destino"
DATABASE_URL="$URL_DESTINO_HOST" uv run python manage.py migrate --check -v0 ||
  erro "o destino tem migrations pendentes"
DATABASE_URL="$URL_DESTINO_HOST" uv run python manage.py shell -v0 <<'PY' || erro "escrita no destino falhou"
from apps.accounts.models import Usuario
from apps.accounts.services import gerar_tokens
from django.contrib.auth import authenticate
u = Usuario.objects.get(email="dono@exemplo.com")
assert authenticate(email="dono@exemplo.com", password="Senha-de-teste-42") == u
gerar_tokens(u)  # INSERT com id serial (token_blacklist): a sequence precisa estar certa
PY
ok "login funciona e as sequences aceitam INSERT novo"
sem_vazamento "$TEMP/caso1.txt"
ok "caso 1: sem URL/senha na saída e sem temporário sobrando"

echo "== Caso 2: destino já preenchido"
antes="$(contagem "$DESTINO")"
if scripts/migrar_banco.sh >"$TEMP/caso2.txt" 2>&1; then
  cat "$TEMP/caso2.txt"
  erro "deveria abortar com o destino preenchido"
fi
grep -q "não está vazio" "$TEMP/caso2.txt" || {
  cat "$TEMP/caso2.txt"
  erro "não explicou que o destino não está vazio"
}
grep -q "Nada foi gravado no destino" "$TEMP/caso2.txt" || erro "não avisou que nada foi gravado"
[[ "$(contagem "$DESTINO")" == "$antes" ]] || erro "mexeu no destino"
sem_vazamento "$TEMP/caso2.txt"
ok "caso 2: abortou sem mexer no destino"

echo "== Caso 3: saída sem segredos, também em erro de conexão"
DESTINO_DATABASE_URL="postgres://postgres:senha-errada-123@$DESTINO:5432/postgres?sslmode=disable" \
  scripts/migrar_banco.sh >"$TEMP/caso3.txt" 2>&1 && erro "deveria falhar com a senha errada"
grep -q "não consegui conectar em DESTINO" "$TEMP/caso3.txt" || {
  cat "$TEMP/caso3.txt"
  erro "não explicou a falha de conexão"
}
grep -qF "senha-errada-123" "$TEMP/caso3.txt" && erro "a senha errada apareceu na saída"
grep -qF "$DESTINO" "$TEMP/caso3.txt" && erro "o host apareceu na saída"
sem_vazamento "$TEMP/caso3.txt"
unset ORIGEM_DATABASE_URL
scripts/migrar_banco.sh >"$TEMP/caso3b.txt" 2>&1 && erro "deveria falhar sem a variável"
grep -q "ORIGEM_DATABASE_URL não está definida" "$TEMP/caso3b.txt" || erro "não pediu a variável"
ok "caso 3: erros sem URL, senha ou host e sem temporário sobrando"

printf '\n\033[32mTodos os casos passaram.\033[0m\n'
