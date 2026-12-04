#!/usr/bin/env bash
# Restaura um backup diário (apps.backup) num Postgres VAZIO, com conferência.
#
# Uso (no WSL, na raiz do repositório):
#   scripts/restaurar_backup.sh
# O script pergunta o que faltar (as perguntas secretas não aparecem na tela):
#   BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_REGION (padrão auto),
#   BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY      (secretas)
#   BACKUP_CHAVE_PRIVADA   caminho do arquivo da chave privada do age
#                          (padrão ~/.config/financeiro/backup-age.key)
#   DESTINO_DATABASE_URL   o banco vazio que vai receber os dados  (secreta)
#   BACKUP_ESCOLHA         número do backup na lista (padrão 1 = o mais recente)
# Também dá para exportar as variáveis antes (ex.: read -s -p "..." VAR; export VAR).
#
# Roteiro completo: docs/backup.md.
#
# Garantias:
# - URLs, senhas e credenciais do bucket nunca são impressas nem vão na linha de comando de
#   um processo: vão ao container por variáveis de ambiente passadas pelo nome.
# - Tudo roda na imagem da API (pg_dump/psql 17, age e boto3); nada é instalado no WSL. A
#   imagem é construída do repositório na primeira vez (RESTAURAR_IMAGEM muda o nome).
# - A chave privada é montada só para leitura e nunca é copiada nem mostrada.
# - Aborta se o public do destino não estiver vazio.
# - Antes de restaurar, descriptografa e confere a integridade do gzip (chave errada ou
#   arquivo corrompido param aqui, sem tocar no destino). Depois restaura numa transação só
#   (ON_ERROR_STOP): um erro e nada fica no destino. O dump em texto puro nunca vai para o
#   disco: passa de age para gunzip e para o psql.
# - No destino: ajusta as sequences, revoga anon/authenticated, confere o RLS e as
#   permissões e compara a contagem de linhas de cada tabela com a gravada no backup.
# - Os arquivos temporários são apagados no fim, inclusive em erro ou Ctrl+C.
#
# Variável opcional só para o teste local: RESTAURAR_DOCKER_NETWORK.

set -Eeuo pipefail
umask 077

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
IMAGEM="${RESTAURAR_IMAGEM:-financeiro-restaurar:local}"
REDE="${RESTAURAR_DOCKER_NETWORK:-}"
PAPEIS_DATA_API=(anon authenticated)

ETAPA="início"
TRABALHO=""
DESTINO_ALTERADO=0

vermelho() { printf '\033[31m%s\033[0m\n' "$*" >&2; }
verde() { printf '\033[32m%s\033[0m\n' "$*"; }
titulo() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
falhar() {
  vermelho "ERRO: $*"
  exit 1
}

limpar() {
  local status=$?
  if [[ -n "$TRABALHO" && -d "$TRABALHO" ]]; then
    rm -rf -- "$TRABALHO"
  fi
  if [[ $status -ne 0 ]]; then
    vermelho "Falhou na etapa: $ETAPA."
    if [[ $DESTINO_ALTERADO -eq 1 ]]; then
      vermelho "O destino JÁ TEM os dados restaurados, mas a conferência falhou. Não aponte o"
      vermelho "app para ele. Veja docs/backup.md (seção 'Se der errado')."
    else
      vermelho "Nada foi gravado no destino."
    fi
  fi
  exit "$status"
}
trap limpar EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# --- Entradas --------------------------------------------------------------------------

# perguntar VAR "texto" secreta|aberta [padrão]: só pergunta se VAR estiver vazia.
perguntar() {
  local var="$1" texto="$2" modo="$3" padrao="${4:-}" valor=""
  if [[ -n "${!var:-}" ]]; then return; fi
  if [[ ! -t 0 ]]; then
    [[ -n "$padrao" ]] || falhar "$var não está definida (e não há terminal para perguntar)."
    printf -v "$var" '%s' "$padrao"
    export "${var?}"
    return
  fi
  if [[ "$modo" == "secreta" ]]; then
    read -r -s -p "$texto: " valor
    echo
  else
    read -r -p "$texto${padrao:+ [$padrao]}: " valor
  fi
  valor="${valor:-$padrao}"
  [[ -n "$valor" ]] || falhar "$var é obrigatória."
  printf -v "$var" '%s' "$valor"
  export "${var?}"
}

decodificar() {
  # Decodifica %XX (senha com caracteres especiais). Barras invertidas ficam literais.
  local s="${1//\\/\\\\}"
  printf '%b' "${s//%/\\x}"
}

# Separa DESTINO_DATABASE_URL nas variáveis do libpq.
separar_url() {
  local url="${DESTINO_DATABASE_URL:-}"
  local re='^postgres(ql)?://([^:@/?]+)(:([^@/?]*))?@([^:/?]+)(:([0-9]+))?(/([^?]*))?(\?(.*))?$'
  [[ "$url" =~ $re ]] ||
    falhar "DESTINO_DATABASE_URL não tem o formato postgres://usuario:senha@host:porta/banco (caracteres especiais da senha precisam estar codificados, ex.: @ → %40)."
  DESTINO_PGUSER="$(decodificar "${BASH_REMATCH[2]}")"
  DESTINO_PGPASSWORD="$(decodificar "${BASH_REMATCH[4]}")"
  DESTINO_PGHOST="${BASH_REMATCH[5]}"
  DESTINO_PGPORT="${BASH_REMATCH[7]:-5432}"
  DESTINO_PGDATABASE="$(decodificar "${BASH_REMATCH[9]:-postgres}")"
  DESTINO_PGSSLMODE=require
  if [[ "${BASH_REMATCH[11]}" =~ (^|&)sslmode=([a-z-]+) ]]; then
    DESTINO_PGSSLMODE="${BASH_REMATCH[2]}"
  fi
}

regiao() {
  # Só a região do pooler do Supabase (ex.: sa-east-1); nunca o host inteiro.
  if [[ "$1" =~ (aws|gcp|fly)-[0-9]+-([a-z]{2}-[a-z]+-[0-9]) ]]; then
    printf '%s' "${BASH_REMATCH[2]}"
  else
    printf 'fora do padrão do Supabase'
  fi
}

mascarar() {
  local linha segredo
  while IFS= read -r linha || [[ -n "$linha" ]]; do
    for segredo in "$DESTINO_PGPASSWORD" "${BACKUP_S3_SECRET_ACCESS_KEY:-}" \
      "${BACKUP_S3_ACCESS_KEY_ID:-}"; do
      [[ -n "$segredo" ]] && linha="${linha//"$segredo"/<segredo>}"
    done
    linha="${linha//"$DESTINO_PGHOST"/<host-destino>}"
    linha="${linha//"$DESTINO_PGUSER"/<usuario-destino>}"
    printf '%s\n' "$linha"
  done
}

# --- Docker ----------------------------------------------------------------------------

# Roda um comando bash na imagem, com o destino (PG*), o bucket (BACKUP_S3_*), a pasta de
# trabalho e a chave privada (só leitura). Tudo por variáveis passadas pelo nome.
na_imagem() {
  local args=(run --rm -i --user "$(id -u):$(id -g)" -e HOME=/tmp -e PYTHONPATH=/app
    --entrypoint bash)
  [[ -n "$REDE" ]] && args+=(--network "$REDE")
  [[ -n "$TRABALHO" ]] && args+=(-v "$TRABALHO:/trabalho" -w /trabalho)
  args+=(-v "$CHAVE_ABSOLUTA:/chave/identidade:ro")
  args+=(-e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE
    -e PGCONNECT_TIMEOUT=20 -e PGAPPNAME=restaurar_backup
    -e BACKUP_S3_ENDPOINT -e BACKUP_S3_BUCKET -e BACKUP_S3_REGION
    -e BACKUP_S3_ACCESS_KEY_ID -e BACKUP_S3_SECRET_ACCESS_KEY
    -e CHAVE_DUMP -e CHAVE_CONTAGENS "$IMAGEM" -c "$1")
  PGHOST="$DESTINO_PGHOST" PGPORT="$DESTINO_PGPORT" PGUSER="$DESTINO_PGUSER" \
    PGPASSWORD="$DESTINO_PGPASSWORD" PGDATABASE="$DESTINO_PGDATABASE" \
    PGSSLMODE="$DESTINO_PGSSLMODE" docker "${args[@]}" 2> >(mascarar >&2)
}

# O SQL vai por variável (não na linha de comando do docker).
na_imagem_sql() { SQL_CONSULTA="$1" na_imagem_com_sql; }
na_imagem_com_sql() {
  local args=(run --rm -i --user "$(id -u):$(id -g)" -e HOME=/tmp --entrypoint psql)
  [[ -n "$REDE" ]] && args+=(--network "$REDE")
  args+=(-e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE
    -e PGCONNECT_TIMEOUT=20 -e PGAPPNAME=restaurar_backup "$IMAGEM"
    -X -q -v ON_ERROR_STOP=1 -tA)
  printf '%s\n' "$SQL_CONSULTA" |
    PGHOST="$DESTINO_PGHOST" PGPORT="$DESTINO_PGPORT" PGUSER="$DESTINO_PGUSER" \
      PGPASSWORD="$DESTINO_PGPASSWORD" PGDATABASE="$DESTINO_PGDATABASE" \
      PGSSLMODE="$DESTINO_PGSSLMODE" docker "${args[@]}" 2> >(mascarar >&2)
}

# --- SQL (o mesmo do scripts/migrar_banco.sh) -----------------------------------------

SQL_OBJETOS_PUBLIC="
SELECT tipo || ' ' || nome FROM (
  SELECT CASE c.relkind WHEN 'S' THEN 'sequence' WHEN 'v' THEN 'view'
           WHEN 'm' THEN 'view materializada' ELSE 'tabela' END AS tipo, c.relname AS nome, c.oid
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
  UNION ALL
  SELECT 'função', p.proname, p.oid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
  UNION ALL
  SELECT 'tipo', t.typname, t.oid
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
   WHERE n.nspname = 'public' AND t.typtype IN ('e','d','r','m')
) o
WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = o.oid AND d.deptype = 'e')
ORDER BY 1;"

SQL_CONTAGENS="
SELECT c.relname || '|' || (xpath('/row/n/text()',
         query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')
       ))[1]::text
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
 ORDER BY c.relname;"

SQL_SEQUENCES="
DO \$\$
DECLARE r record; maximo bigint;
BEGIN
  FOR r IN
    SELECT s.oid::regclass AS seq, t.oid::regclass AS tab, a.attname AS col
      FROM pg_class s
      JOIN pg_namespace n ON n.oid = s.relnamespace
      JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass
                      AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a','i')
      JOIN pg_class t ON t.oid = d.refobjid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
     WHERE s.relkind = 'S' AND n.nspname = 'public'
  LOOP
    EXECUTE format('SELECT max(%I) FROM %s', r.col, r.tab) INTO maximo;
    IF maximo IS NULL THEN
      PERFORM setval(r.seq, 1, false);
    ELSE
      PERFORM setval(r.seq, maximo, true);
    END IF;
  END LOOP;
END \$\$;
SELECT count(*) FROM pg_class s JOIN pg_namespace n ON n.oid = s.relnamespace
 WHERE s.relkind = 'S' AND n.nspname = 'public';"

SQL_REVOGAR="
DO \$\$
DECLARE papel text;
BEGIN
  FOREACH papel IN ARRAY ARRAY['${PAPEIS_DATA_API[0]}', '${PAPEIS_DATA_API[1]}'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', papel);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', papel);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', papel);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
                     'REVOKE ALL ON TABLES FROM %I', current_user, papel);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
                     'REVOKE ALL ON SEQUENCES FROM %I', current_user, papel);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
                     'REVOKE ALL ON FUNCTIONS FROM %I', current_user, papel);
    END IF;
  END LOOP;
END \$\$;"

SQL_SEM_RLS="
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
 ORDER BY 1;"

SQL_SELECT_DATA_API="
SELECT r.rolname || ' ' || c.relname
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_roles r ON r.rolname IN ('${PAPEIS_DATA_API[0]}', '${PAPEIS_DATA_API[1]}')
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m')
   AND has_table_privilege(r.oid, c.oid, 'SELECT')
 ORDER BY 1;"

# Download, conferência da chave e da integridade, depois a restauração em fluxo.
RESTAURAR='
set -Eeuo pipefail
cd /trabalho
python -m apps.backup.cli baixar "$CHAVE_DUMP" backup.sql.gz.age
python -m apps.backup.cli baixar "$CHAVE_CONTAGENS" contagens.json.age
age --decrypt --identity /chave/identidade --output contagens.json contagens.json.age
age --decrypt --identity /chave/identidade backup.sql.gz.age | gzip --test
echo "Chave certa e arquivo íntegro."
age --decrypt --identity /chave/identidade backup.sql.gz.age | gunzip |
  sed "/^CREATE SCHEMA public;\$/d" |
  psql -X -q -v ON_ERROR_STOP=1 --single-transaction >/dev/null
rm -f backup.sql.gz.age contagens.json.age
'

# --- Etapas ----------------------------------------------------------------------------

titulo "Dados do bucket, da chave e do destino"
ETAPA="entradas"
command -v docker >/dev/null || falhar "docker não encontrado."
docker info >/dev/null 2>&1 || falhar "o Docker não está respondendo (ele está aberto?)."
perguntar BACKUP_S3_ENDPOINT "Endpoint S3 (ex.: https://<conta>.r2.cloudflarestorage.com)" aberta
perguntar BACKUP_S3_BUCKET "Bucket" aberta
perguntar BACKUP_S3_REGION "Região" aberta auto
perguntar BACKUP_S3_ACCESS_KEY_ID "Access Key ID (não aparece)" secreta
perguntar BACKUP_S3_SECRET_ACCESS_KEY "Secret Access Key (não aparece)" secreta
perguntar BACKUP_CHAVE_PRIVADA "Arquivo da chave privada do age" aberta \
  "$HOME/.config/financeiro/backup-age.key"
perguntar DESTINO_DATABASE_URL "URL do banco VAZIO de destino (não aparece)" secreta

ETAPA="chave privada"
CHAVE_ABSOLUTA="$(realpath -- "${BACKUP_CHAVE_PRIVADA/#\~/$HOME}" 2>/dev/null)" ||
  falhar "o arquivo da chave privada não existe."
[[ -f "$CHAVE_ABSOLUTA" && -r "$CHAVE_ABSOLUTA" ]] || falhar "não consigo ler a chave privada."
grep -q '^AGE-SECRET-KEY-' "$CHAVE_ABSOLUTA" ||
  falhar "o arquivo não parece uma chave privada do age (falta a linha AGE-SECRET-KEY-...)."
permissoes="$(stat -c '%a' "$CHAVE_ABSOLUTA")"
if [[ "$permissoes" != "600" && "$permissoes" != "400" ]]; then
  vermelho "Aviso: a chave privada tem permissões $permissoes. Rode: chmod 600 \"$BACKUP_CHAVE_PRIVADA\""
fi
separar_url

titulo "Imagem"
ETAPA="imagem"
if ! docker image inspect "$IMAGEM" >/dev/null 2>&1; then
  echo "Construindo $IMAGEM a partir do repositório (só na primeira vez)..."
  docker build -q -t "$IMAGEM" "$RAIZ" >/dev/null
fi
echo "Usando $IMAGEM."

titulo "Destino"
ETAPA="conexão com o destino"
versao="$(na_imagem_sql 'SHOW server_version')" ||
  falhar "não consegui conectar no destino (confira a URL, a senha e o sslmode)."
printf 'Destino  região: %-28s Postgres %s\n' "$(regiao "$DESTINO_PGHOST")" "$versao"
ETAPA="conferência do destino vazio"
objetos="$(na_imagem_sql "$SQL_OBJETOS_PUBLIC")"
if [[ -n "$objetos" ]]; then
  vermelho "O schema public do destino não está vazio:"
  printf '  %s\n' "$objetos" | head -20 >&2
  falhar "use um banco novo (vazio) como destino."
fi
verde "Destino vazio."

titulo "Backups no bucket"
ETAPA="lista de backups"
lista="$(na_imagem 'python -m apps.backup.cli listar')" ||
  falhar "não consegui listar o bucket (confira o endpoint, o bucket e as credenciais)."
[[ -n "$lista" ]] || falhar "nenhum backup no bucket."
mapfile -t backups <<<"$lista"
for i in "${!backups[@]}"; do
  IFS='|' read -r chave bytes momento <<<"${backups[$i]}"
  quando="$(TZ=America/Sao_Paulo date -d "$momento" '+%d/%m/%Y %H:%M')"
  printf '%3d) %s  %8s KB  %s\n' "$((i + 1))" "$quando" "$((bytes / 1024))" "$chave"
  [[ $i -ge 39 ]] && {
    echo "     ... (mostrando os 40 mais recentes)"
    break
  }
done
perguntar BACKUP_ESCOLHA "Qual restaurar" aberta 1
[[ "$BACKUP_ESCOLHA" =~ ^[0-9]+$ ]] && ((BACKUP_ESCOLHA >= 1 && BACKUP_ESCOLHA <= ${#backups[@]})) ||
  falhar "escolha um número da lista."
IFS='|' read -r CHAVE_DUMP _ _ <<<"${backups[$((BACKUP_ESCOLHA - 1))]}"
CHAVE_CONTAGENS="${CHAVE_DUMP%.sql.gz.age}.contagens.json.age"
export CHAVE_DUMP CHAVE_CONTAGENS
echo "Escolhido: $CHAVE_DUMP"

TRABALHO="$(mktemp -d "${TMPDIR:-/tmp}/restaurar_backup.XXXXXXXX")"
chmod 700 "$TRABALHO"

titulo "Download, descriptografia e restauração (uma transação)"
ETAPA="restauração"
na_imagem "$RESTAURAR"
DESTINO_ALTERADO=1
verde "Restaurado."

titulo "Ajustes no destino"
ETAPA="ajuste das sequences"
printf 'Sequences ajustadas: %s\n' "$(na_imagem_sql "$SQL_SEQUENCES")"
ETAPA="revogação de anon/authenticated"
na_imagem_sql "$SQL_REVOGAR" >/dev/null

titulo "Conferência"
erros=0
ETAPA="conferência do RLS"
sem_rls="$(na_imagem_sql "$SQL_SEM_RLS")"
if [[ -n "$sem_rls" ]]; then
  vermelho "Tabelas sem RLS no destino:"
  printf '  %s\n' "$sem_rls" >&2
  erros=1
else
  verde "RLS ativo em todas as tabelas do public."
fi

ETAPA="conferência das permissões de anon/authenticated"
com_select="$(na_imagem_sql "$SQL_SELECT_DATA_API")"
if [[ -n "$com_select" ]]; then
  vermelho "anon/authenticated ainda têm SELECT em:"
  printf '  %s\n' "$com_select" >&2
  erros=1
else
  verde "anon e authenticated sem SELECT em nenhuma tabela do public."
fi

ETAPA="comparação das contagens"
python3 -c '
import json, sys
dados = json.load(open(sys.argv[1]))
for tabela, linhas in sorted(dados["contagens"].items()):
    print(f"{tabela}|{linhas}")
' "$TRABALHO/contagens.json" >"$TRABALHO/backup.txt"
rm -f -- "$TRABALHO/contagens.json"
na_imagem_sql "$SQL_CONTAGENS" >"$TRABALHO/destino.txt"
LC_ALL=C join -t '|' -a 1 -a 2 -e 'FALTA' -o 0,1.2,2.2 \
  <(LC_ALL=C sort -t '|' -k1,1 "$TRABALHO/backup.txt") \
  <(LC_ALL=C sort -t '|' -k1,1 "$TRABALHO/destino.txt") >"$TRABALHO/lado_a_lado.txt"
printf '\n%-45s %10s %10s  %s\n' "tabela" "backup" "destino" ""
divergentes=0
total=0
while IFS='|' read -r tabela n_backup n_destino; do
  marca="ok"
  if [[ "$n_backup" != "$n_destino" ]]; then
    marca="DIVERGE"
    divergentes=$((divergentes + 1))
  else
    total=$((total + n_backup))
  fi
  printf '%-45s %10s %10s  %s\n' "$tabela" "$n_backup" "$n_destino" "$marca"
done <"$TRABALHO/lado_a_lado.txt"
tabelas="$(wc -l <"$TRABALHO/lado_a_lado.txt")"
if [[ $divergentes -gt 0 ]]; then
  vermelho "$divergentes tabela(s) com contagem diferente da gravada no backup."
  erros=1
else
  verde "Contagens iguais às do backup em $tabelas tabelas ($total linhas)."
fi

ETAPA="conferência final"
[[ $erros -eq 0 ]] || falhar "a conferência encontrou problemas (veja acima)."

titulo "Tudo certo"
echo "O destino tem o backup de $CHAVE_DUMP. Próximos passos em docs/backup.md."
