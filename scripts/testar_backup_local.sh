#!/usr/bin/env bash
# Teste de ponta a ponta do backup diário, local e no CI (job backup-e2e):
#
#   scripts/testar_backup_local.sh
#
# Sobe em Docker um Postgres 17 de origem (com dados criados pelos serviços do app), um
# Postgres 17 de destino vazio (simulando o Supabase: papéis anon e authenticated) e um S3
# de teste (adobe/s3mock: o MinIO não publica mais imagens públicas). O que vale para ele
# vale para o R2: o app só fala S3 (boto3) com endpoint próprio. Usa a imagem de produção da API, construída do repositório. Casos:
#   1. sem as variáveis BACKUP_*: o backup fica desligado, sem erro do sistema;
#   2. fazer_backup: sobe só arquivos criptografados (cabeçalho do age, sem SQL legível);
#      listar_backups mostra o backup;
#   3. restaurar_backup.sh num banco vazio: contagens iguais às da origem, RLS e permissões
#      conferidos, login e INSERT novo funcionando;
#   4. restaurar de novo no mesmo destino: aborta sem mexer nele;
#   5. chave privada errada: para antes de tocar no destino;
#   6. nenhuma senha, credencial do bucket ou chave privada aparece nas saídas.
# Precisa só do Docker e do python3. No CI: job backup-e2e.

set -Eeuo pipefail
cd "$(dirname "$0")/.."

SUFIXO="$$"
REDE="backup-teste-$SUFIXO"
ORIGEM="backup-origem-$SUFIXO"
DESTINO="backup-destino-$SUFIXO"
DESTINO2="backup-destino2-$SUFIXO"
S3="backup-s3-$SUFIXO"
S3_IMAGEM="${S3_TESTE_IMAGEM:-adobe/s3mock:5.2.3}"
IMAGEM="${BACKUP_TESTE_IMAGEM:-financeiro-api:backup-teste}"
SENHA_ORIGEM="origem-S3nha@local"
SENHA_DESTINO="destino-S3nha#local"
S3_USUARIO="s3-usuario-teste"
S3_SEGREDO="s3-segredo-de-teste-123"
BUCKET="financeiro-backups"
TEMP="$(mktemp -d)"

limpar() {
  docker rm -f "$ORIGEM" "$DESTINO" "$DESTINO2" "$S3" >/dev/null 2>&1 || true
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

echo "== Imagem da API (com pg_dump 17 e age)"
docker build -q -t "$IMAGEM" . >/dev/null
ok "imagem $IMAGEM"

echo "== Subindo Postgres (origem e 2 destinos) e o S3 de teste"
docker network create "$REDE" >/dev/null
docker run -d --name "$ORIGEM" --network "$REDE" -e POSTGRES_PASSWORD="$SENHA_ORIGEM" \
  postgres:17 >/dev/null
for d in "$DESTINO" "$DESTINO2"; do
  docker run -d --name "$d" --network "$REDE" -e POSTGRES_PASSWORD="$SENHA_DESTINO" \
    postgres:17 >/dev/null
done
docker run -d --name "$S3" --network "$REDE" \
  -e COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS="$BUCKET" "$S3_IMAGEM" >/dev/null
for c in "$ORIGEM" "$DESTINO" "$DESTINO2"; do
  for _ in $(seq 60); do
    docker exec "$c" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1 && break
    sleep 1
  done
  docker exec "$c" pg_isready -U postgres -h 127.0.0.1 >/dev/null || erro "$c não subiu"
done
# Lê o bucket com o boto3 da própria imagem (mesmo código do app).
s3py() {
  docker run --rm -i --network "$REDE" --entrypoint python -e PYTHONPATH=/app \
    -e BACKUP_S3_ENDPOINT="http://$S3:9090" -e BACKUP_S3_BUCKET="$BUCKET" \
    -e BACKUP_S3_REGION=us-east-1 -e BACKUP_S3_ACCESS_KEY_ID="$S3_USUARIO" \
    -e BACKUP_S3_SECRET_ACCESS_KEY="$S3_SEGREDO" "$IMAGEM" -c "$1" "${@:2}"
}
LISTAR='from apps.backup.armazenamento import Armazenamento, ConfigS3
for o in Armazenamento(ConfigS3.de()).listar(""): print(o.chave)'
LER='import sys
from apps.backup.armazenamento import Armazenamento, ConfigS3
a = Armazenamento(ConfigS3.de())
sys.stdout.buffer.write(a.cliente.get_object(Bucket=a.bucket, Key=sys.argv[1])["Body"].read())'
for _ in $(seq 90); do
  s3py "$LISTAR" >/dev/null 2>&1 && break
  sleep 1
done
s3py "$LISTAR" >/dev/null || erro "o S3 de teste não subiu"
ok "bancos e bucket prontos"

psql_em() { docker exec -i "$1" psql -X -q -v ON_ERROR_STOP=1 -U postgres -tA "${@:2}"; }
SIMULAR_SUPABASE="
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;"
for c in "$ORIGEM" "$DESTINO" "$DESTINO2"; do psql_em "$c" -c "$SIMULAR_SUPABASE"; done

URL_ORIGEM="postgres://postgres:$(codificar "$SENHA_ORIGEM")@$ORIGEM:5432/postgres?sslmode=disable"

# A imagem de produção (settings prod) na rede de teste, apontando para a origem.
app() {
  docker run --rm -i --network "$REDE" \
    -e DATABASE_URL="$URL_ORIGEM" -e DJANGO_SECRET_KEY=teste-de-backup-local-com-tamanho-suficiente-32 \
    -e DJANGO_ALLOWED_HOSTS=localhost -e RODAR_MIGRATIONS="${RODAR_MIGRATIONS:-false}" \
    "$@"
}
COM_BACKUP=(-e BACKUP_S3_ENDPOINT="http://$S3:9090" -e BACKUP_S3_BUCKET="$BUCKET"
  -e BACKUP_S3_REGION=us-east-1 -e BACKUP_S3_ACCESS_KEY_ID="$S3_USUARIO"
  -e BACKUP_S3_SECRET_ACCESS_KEY="$S3_SEGREDO")

echo "== Origem: migrate + dados de exemplo"
RODAR_MIGRATIONS=true app "$IMAGEM" python manage.py shell -v0 <<'PY' >"$TEMP/semeadura.txt" 2>&1 || {
import datetime
from django.utils import timezone
from apps.accounts.models import Usuario
from apps.accounts.services import gerar_tokens
from apps.accounts.signals import usuario_registrado
from apps.financas.models import Categoria, ContaFinanceira, Orcamento, Recorrencia
from apps.financas.services.casamento import preparar_meses
from apps.financas.services.ocorrencias import sincronizar_recorrencia
from apps.financas.services.transacoes import criar_transacao, dividir_transacao

hoje = timezone.localdate()
u = Usuario.objects.create_user(email="dono@exemplo.com", password="Senha-de-teste-42", nome="Dono")
usuario_registrado.send(sender=Usuario, usuario=u)
gerar_tokens(u)
corrente = ContaFinanceira.objects.create(usuario=u, nome="Corrente", saldo_inicial_centavos=150_000)
gastos = list(Categoria.objects.filter(usuario=u, tipo="gasto"))
for i in range(60):
    criar_transacao(u, conta=corrente, data=hoje - datetime.timedelta(days=i),
                    descricao=f"Compra {i} ação ç", valor_centavos=1_000 + i, tipo="saida",
                    categoria=gastos[i % len(gastos)])
grande = criar_transacao(u, conta=corrente, data=hoje, descricao="Mercado", valor_centavos=9_000,
                         tipo="saida", categoria=gastos[0])
dividir_transacao(grande, [{"valor_centavos": 4_000, "categoria": gastos[0]},
                           {"valor_centavos": 5_000, "categoria": gastos[1]}])
for nome, dia in (("Aluguel", 5), ("Internet", 15)):
    sincronizar_recorrencia(Recorrencia.objects.create(
        usuario=u, nome=nome, valor_previsto_centavos=10_000, dia_do_mes=dia,
        categoria=gastos[0], inicio=hoje.replace(day=1) - datetime.timedelta(days=60)))
preparar_meses(u, [hoje])
Orcamento.objects.create(usuario=u, categoria=gastos[0], mes_referencia=hoje.replace(day=1),
                         limite_centavos=50_000)
PY
  cat "$TEMP/semeadura.txt"
  erro "não consegui preparar a origem"
}
ok "origem preparada"

echo "== Caso 1: sem as variáveis BACKUP_*, o backup fica desligado"
app "$IMAGEM" python manage.py fazer_backup >"$TEMP/caso1.txt" 2>&1 &&
  erro "fazer_backup deveria avisar que está desligado"
grep -q "Backup desligado: faltam as variáveis" "$TEMP/caso1.txt" || {
  cat "$TEMP/caso1.txt"
  erro "não explicou que o backup está desligado"
}
ok "desligado, com a lista do que falta"

echo "== Par de chaves do age (como o dono faria no WSL)"
docker run --rm --entrypoint age-keygen "$IMAGEM" >"$TEMP/chave-privada.txt" 2>/dev/null
chmod 600 "$TEMP/chave-privada.txt"
CHAVE_PUBLICA="$(sed -n 's/^# public key: //p' "$TEMP/chave-privada.txt")"
[[ "$CHAVE_PUBLICA" == age1* ]] || erro "não gerei a chave pública"
CHAVE_PRIVADA="$(grep '^AGE-SECRET-KEY-' "$TEMP/chave-privada.txt")"
ok "chave pública ${CHAVE_PUBLICA:0:12}..."

echo "== Caso 2: fazer_backup e listar_backups"
app "${COM_BACKUP[@]}" -e BACKUP_CHAVE_CRIPTOGRAFIA="$CHAVE_PUBLICA" "$IMAGEM" \
  python manage.py fazer_backup >"$TEMP/caso2.txt" 2>&1 || {
  cat "$TEMP/caso2.txt"
  erro "fazer_backup falhou"
}
cat "$TEMP/caso2.txt"
grep -q "Backup enviado: diario/financeiro-" "$TEMP/caso2.txt" || erro "não confirmou o envio"
app "${COM_BACKUP[@]}" -e BACKUP_CHAVE_CRIPTOGRAFIA="$CHAVE_PUBLICA" "$IMAGEM" \
  python manage.py listar_backups >"$TEMP/lista.txt" 2>&1 || {
  cat "$TEMP/lista.txt"
  erro "listar_backups falhou"
}
grep -q "1 backup(s) no bucket." "$TEMP/lista.txt" || erro "listar_backups não mostrou o backup"
grep -q "(mensal)" "$TEMP/lista.txt" || erro "o primeiro backup do mês deveria ser o mensal"
ok "backup enviado e listado"

mapfile -t objetos < <(s3py "$LISTAR")
[[ ${#objetos[@]} -eq 2 ]] || erro "esperava 2 objetos (dump e contagens), achei ${#objetos[@]}"
for objeto in "${objetos[@]}"; do
  s3py "$LER" "$objeto" >"$TEMP/objeto"
  [[ "$(head -c 21 "$TEMP/objeto")" == "age-encryption.org/v1" ]] ||
    erro "$objeto não começa com o cabeçalho do age"
  if grep -aqE "CREATE TABLE|COPY public|financas_transacao|dono@exemplo" "$TEMP/objeto"; then
    erro "$objeto tem conteúdo legível"
  fi
  if gzip -t "$TEMP/objeto" 2>/dev/null; then erro "$objeto é um gzip sem criptografia"; fi
done
ok "no bucket só há arquivos criptografados pelo age (${objetos[*]})"

restaurar() {
  local destino="$1" chave="$2"
  BACKUP_S3_ENDPOINT="http://$S3:9090" BACKUP_S3_BUCKET="$BUCKET" BACKUP_S3_REGION=us-east-1 \
    BACKUP_S3_ACCESS_KEY_ID="$S3_USUARIO" BACKUP_S3_SECRET_ACCESS_KEY="$S3_SEGREDO" \
    BACKUP_CHAVE_PRIVADA="$chave" BACKUP_ESCOLHA=1 \
    DESTINO_DATABASE_URL="postgres://postgres:$(codificar "$SENHA_DESTINO")@$destino:5432/postgres?sslmode=disable" \
    RESTAURAR_IMAGEM="$IMAGEM" RESTAURAR_DOCKER_NETWORK="$REDE" TMPDIR="$TEMP" \
    scripts/restaurar_backup.sh </dev/null
}

sem_vazamento() {
  local arquivo="$1" segredo
  for segredo in "$SENHA_ORIGEM" "$SENHA_DESTINO" "$(codificar "$SENHA_DESTINO")" "$S3_SEGREDO" \
    "$CHAVE_PRIVADA" "postgres://"; do
    if grep -qF -- "$segredo" "$arquivo"; then erro "a saída mostrou um segredo ($arquivo)"; fi
  done
  if compgen -G "$TEMP/restaurar_backup.*" >/dev/null; then erro "o temporário sobrou"; fi
}

echo "== Caso 3: restaurar num banco vazio"
restaurar "$DESTINO" "$TEMP/chave-privada.txt" >"$TEMP/caso3.txt" 2>&1 || {
  cat "$TEMP/caso3.txt"
  erro "a restauração falhou"
}
cat "$TEMP/caso3.txt"
grep -q "Chave certa e arquivo íntegro." "$TEMP/caso3.txt" || erro "não conferiu a integridade"
grep -q "Contagens iguais às do backup em" "$TEMP/caso3.txt" || erro "não comparou as contagens"
grep -q "RLS ativo em todas" "$TEMP/caso3.txt" || erro "não conferiu o RLS"
grep -q "anon e authenticated sem SELECT" "$TEMP/caso3.txt" || erro "não conferiu as permissões"

contagens() { psql_em "$1" -c "
  SELECT c.relname || '|' || (xpath('/row/n/text()', query_to_xml(format(
           'SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1"; }
contagens "$ORIGEM" >"$TEMP/c-origem.txt"
contagens "$DESTINO" >"$TEMP/c-destino.txt"
diff "$TEMP/c-origem.txt" "$TEMP/c-destino.txt" || erro "contagens diferentes entre origem e destino"
transacoes="$(psql_em "$DESTINO" -c 'SELECT count(*) FROM financas_transacao')"
[[ "$transacoes" -gt 60 ]] || erro "o destino deveria ter as transações"
acentos="$(psql_em "$DESTINO" -c "SELECT count(*) FROM financas_transacao WHERE descricao LIKE '%ação ç'")"
[[ "$acentos" == "60" ]] || erro "os acentos não sobreviveram ($acentos)"
ok "origem e destino com as mesmas contagens ($transacoes transações, acentos intactos)"

URL_DESTINO="postgres://postgres:$(codificar "$SENHA_DESTINO")@$DESTINO:5432/postgres?sslmode=disable"
docker run --rm -i --network "$REDE" -e DATABASE_URL="$URL_DESTINO" \
  -e DJANGO_SECRET_KEY=teste-de-backup-local-com-tamanho-suficiente-32 \
  -e DJANGO_ALLOWED_HOSTS=localhost -e RODAR_MIGRATIONS=false \
  "$IMAGEM" sh -c 'python manage.py migrate --check -v0 && python manage.py verificar_rls >/dev/null &&
    python manage.py shell -v0' <<'PY' || erro "o app não funciona contra o destino restaurado"
from django.contrib.auth import authenticate
from apps.accounts.models import Usuario
from apps.accounts.services import gerar_tokens
u = Usuario.objects.get(email="dono@exemplo.com")
assert authenticate(email="dono@exemplo.com", password="Senha-de-teste-42") == u
gerar_tokens(u)  # INSERT com id serial: a sequence precisa estar certa
PY
ok "no destino: sem migration pendente, verificar_rls ok, login e INSERT novo"
sem_vazamento "$TEMP/caso3.txt"
ok "caso 3 sem segredos na saída"

echo "== Caso 4: restaurar de novo no mesmo destino"
antes="$(psql_em "$DESTINO" -c 'SELECT count(*) FROM financas_transacao')"
restaurar "$DESTINO" "$TEMP/chave-privada.txt" >"$TEMP/caso4.txt" 2>&1 &&
  erro "deveria abortar com o destino preenchido"
grep -q "não está vazio" "$TEMP/caso4.txt" || {
  cat "$TEMP/caso4.txt"
  erro "não explicou que o destino não está vazio"
}
grep -q "Nada foi gravado no destino" "$TEMP/caso4.txt" || erro "não avisou que nada foi gravado"
[[ "$(psql_em "$DESTINO" -c 'SELECT count(*) FROM financas_transacao')" == "$antes" ]] ||
  erro "mexeu no destino"
sem_vazamento "$TEMP/caso4.txt"
ok "abortou sem mexer no destino"

echo "== Caso 5: chave privada errada"
docker run --rm --entrypoint age-keygen "$IMAGEM" >"$TEMP/outra-chave.txt" 2>/dev/null
chmod 600 "$TEMP/outra-chave.txt"
restaurar "$DESTINO2" "$TEMP/outra-chave.txt" >"$TEMP/caso5.txt" 2>&1 &&
  erro "deveria falhar com a chave errada"
grep -q "Nada foi gravado no destino" "$TEMP/caso5.txt" || {
  cat "$TEMP/caso5.txt"
  erro "não avisou que nada foi gravado"
}
tabelas="$(psql_em "$DESTINO2" -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
[[ "$tabelas" == "0" ]] || erro "a chave errada deixou $tabelas tabelas no destino"
sem_vazamento "$TEMP/caso5.txt"
ok "parou antes de tocar no destino"

printf '\n\033[32mTodos os casos passaram.\033[0m\n'
