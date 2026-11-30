#!/usr/bin/env bash
# Copia o schema public (estrutura + dados) de um Postgres para outro, com conferência.
#
# Uso (no WSL, com o app parado):
#   read -s -p "URL do banco ANTIGO: " ORIGEM_DATABASE_URL; echo; export ORIGEM_DATABASE_URL
#   read -s -p "URL do banco NOVO: " DESTINO_DATABASE_URL; echo; export DESTINO_DATABASE_URL
#   scripts/migrar_banco.sh
#
# Roteiro completo: docs/migracao-banco-sp.md.
#
# Garantias:
# - As URLs nunca são impressas, logadas nem passadas na linha de comando de um processo (o
#   `ps` não as mostra): o script separa as partes da URL e entrega ao container como
#   variáveis de ambiente do libpq (PGHOST, PGPASSWORD...), passadas pelo nome.
# - pg_dump e psql vêm da imagem postgres:17; nada é instalado no WSL.
# - Aborta se o public do destino não estiver vazio.
# - Restaura numa transação só (ON_ERROR_STOP): um erro e nada fica no destino.
# - No destino: ajusta as sequences, revoga anon/authenticated no public (e nos default
#   privileges), confere o RLS e as permissões e compara a contagem de linhas por tabela.
# - O dump temporário é apagado no fim, inclusive em erro ou Ctrl+C.
#
# Variáveis opcionais: MIGRAR_IMAGEM (padrão postgres:17) e MIGRAR_DOCKER_NETWORK (só para
# o teste local, scripts/testar_migracao_local.sh).

set -Eeuo pipefail
umask 077

IMAGEM="${MIGRAR_IMAGEM:-postgres:17}"
REDE="${MIGRAR_DOCKER_NETWORK:-}"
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
      vermelho "O destino JÁ TEM os dados copiados, mas a conferência falhou. Não troque a"
      vermelho "DATABASE_URL. Veja o roteiro (seção 'Se der errado')."
    else
      vermelho "Nada foi gravado no destino."
    fi
  fi
  exit "$status"
}
trap limpar EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# --- URLs -----------------------------------------------------------------------------

decodificar() {
  # Decodifica %XX (senha com caracteres especiais). Barras invertidas ficam literais.
  local s="${1//\\/\\\\}"
  printf '%b' "${s//%/\\x}"
}

# Separa uma URL postgres:// nas variáveis do libpq, com prefixo (ORIGEM_/DESTINO_).
separar_url() {
  local lado="$1" var="$1_DATABASE_URL"
  local url="${!var:-}"
  [[ -n "$url" ]] || falhar "$var não está definida. Veja o roteiro."
  local re='^postgres(ql)?://([^:@/?]+)(:([^@/?]*))?@([^:/?]+)(:([0-9]+))?(/([^?]*))?(\?(.*))?$'
  [[ "$url" =~ $re ]] ||
    falhar "$var não tem o formato postgres://usuario:senha@host:porta/banco (caracteres especiais da senha precisam estar codificados, ex.: @ → %40)."
  local usuario senha host porta banco consulta sslmode=require
  usuario="$(decodificar "${BASH_REMATCH[2]}")"
  senha="$(decodificar "${BASH_REMATCH[4]}")"
  host="${BASH_REMATCH[5]}"
  porta="${BASH_REMATCH[7]:-5432}"
  banco="$(decodificar "${BASH_REMATCH[9]:-postgres}")"
  consulta="${BASH_REMATCH[11]}"
  if [[ "$consulta" =~ (^|&)sslmode=([a-z-]+) ]]; then
    sslmode="${BASH_REMATCH[2]}"
  fi
  printf -v "${lado}_PGHOST" '%s' "$host"
  printf -v "${lado}_PGPORT" '%s' "$porta"
  printf -v "${lado}_PGUSER" '%s' "$usuario"
  printf -v "${lado}_PGPASSWORD" '%s' "$senha"
  printf -v "${lado}_PGDATABASE" '%s' "$banco"
  printf -v "${lado}_PGSSLMODE" '%s' "$sslmode"
}

regiao() {
  # Só a região do pooler do Supabase (ex.: sa-east-1); nunca o host inteiro.
  local host="$1"
  if [[ "$host" =~ (aws|gcp|fly)-[0-9]+-([a-z]{2}-[a-z]+-[0-9]) ]]; then
    printf '%s' "${BASH_REMATCH[2]}"
  else
    printf 'fora do padrão do Supabase'
  fi
}

# --- Docker ---------------------------------------------------------------------------

# Roda um programa do postgres:17 conectado a um lado. As credenciais vão por variáveis de
# ambiente passadas pelo nome (-e PGHOST), nunca na linha de comando.
no_banco() {
  local lado="$1"
  shift
  local args=(run --rm -i --user "$(id -u):$(id -g)" -e HOME=/tmp)
  [[ -n "$REDE" ]] && args+=(--network "$REDE")
  [[ -n "$TRABALHO" ]] && args+=(-v "$TRABALHO:/trabalho" -w /trabalho)
  args+=(-e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE
    -e PGCONNECT_TIMEOUT=20 -e PGAPPNAME=migrar_banco "$IMAGEM")
  local h="${lado}_PGHOST" p="${lado}_PGPORT" u="${lado}_PGUSER" s="${lado}_PGPASSWORD"
  local d="${lado}_PGDATABASE" m="${lado}_PGSSLMODE"
  # As mensagens de erro do libpq citam o host e o usuário (que, no Supabase, tem a
  # referência do projeto): a saída de erro passa por `mascarar`.
  PGHOST="${!h}" PGPORT="${!p}" PGUSER="${!u}" PGPASSWORD="${!s}" PGDATABASE="${!d}" \
    PGSSLMODE="${!m}" docker "${args[@]}" "$@" 2> >(mascarar "$lado" >&2)
}

mascarar() {
  local lado="$1" linha
  local h="${lado}_PGHOST" u="${lado}_PGUSER" s="${lado}_PGPASSWORD"
  while IFS= read -r linha || [[ -n "$linha" ]]; do
    [[ -n "${!s}" ]] && linha="${linha//"${!s}"/<senha>}"
    linha="${linha//"${!h}"/<host-$lado>}"
    linha="${linha//"${!u}"/<usuario-$lado>}"
    printf '%s\n' "$linha"
  done
}

# psql sem .psqlrc, parando no primeiro erro, saída sem enfeites (campos separados por |).
sql() {
  local lado="$1"
  shift
  no_banco "$lado" psql -X -q -v ON_ERROR_STOP=1 -tA "$@"
}

# --- SQL ------------------------------------------------------------------------------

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

# Contagem exata de cada tabela do public, numa query só: 'tabela|linhas'.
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

# Defesa extra contra a Data API do Supabase: tira de anon e authenticated tudo no public e
# impede que os default privileges do dono (o papel que conecta: postgres no Supabase) as
# concedam de novo em tabelas criadas por migrations futuras.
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
      RAISE NOTICE 'Permissões de % revogadas no public.', papel;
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

SQL_DEFAULT_PRIVILEGES_DATA_API="
SELECT count(*) FROM pg_default_acl a JOIN pg_namespace n ON n.oid = a.defaclnamespace
 WHERE n.nspname = 'public' AND a.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
   AND EXISTS (SELECT 1 FROM aclexplode(a.defaclacl) x JOIN pg_roles r ON r.oid = x.grantee
               WHERE r.rolname IN ('${PAPEIS_DATA_API[0]}', '${PAPEIS_DATA_API[1]}'));"

# --- Etapas ---------------------------------------------------------------------------

titulo "Pré-checagens"
ETAPA="pré-checagens"
command -v docker >/dev/null || falhar "docker não encontrado."
docker info >/dev/null 2>&1 || falhar "o Docker não está respondendo (ele está aberto?)."
separar_url ORIGEM
separar_url DESTINO
if [[ "$ORIGEM_PGHOST:$ORIGEM_PGPORT/$ORIGEM_PGDATABASE@$ORIGEM_PGUSER" == \
  "$DESTINO_PGHOST:$DESTINO_PGPORT/$DESTINO_PGDATABASE@$DESTINO_PGUSER" ]]; then
  falhar "ORIGEM e DESTINO apontam para o mesmo banco."
fi
docker image inspect "$IMAGEM" >/dev/null 2>&1 || docker pull -q "$IMAGEM" >/dev/null

for lado in ORIGEM DESTINO; do
  ETAPA="conexão com $lado"
  host_var="${lado}_PGHOST"
  versao="$(sql "$lado" -c 'SHOW server_version')" ||
    falhar "não consegui conectar em $lado (confira a URL, a senha e o sslmode)."
  printf '%-8s região: %-28s Postgres %s\n' "$lado" "$(regiao "${!host_var}")" "$versao"
done

ETAPA="conferência do destino vazio"
objetos="$(sql DESTINO -c "$SQL_OBJETOS_PUBLIC")"
if [[ -n "$objetos" ]]; then
  vermelho "O schema public do destino não está vazio:"
  printf '  %s\n' "$objetos" | head -20 >&2
  falhar "use um projeto novo (vazio) como destino."
fi
verde "Destino vazio."

TRABALHO="$(mktemp -d "${TMPDIR:-/tmp}/migrar_banco.XXXXXXXX")"
chmod 700 "$TRABALHO"

titulo "Dump da origem (schema public)"
ETAPA="dump da origem"
no_banco ORIGEM pg_dump --schema=public --no-owner --no-privileges --no-comments \
  --format=plain --file=/trabalho/dump.sql
# O pg_dump 17 com --schema=public escreve "CREATE SCHEMA public;", mas o public já existe
# no destino (no Supabase também). Só essa linha sai do dump.
grep -qx 'CREATE SCHEMA public;' "$TRABALHO/dump.sql" &&
  sed -i '/^CREATE SCHEMA public;$/d' "$TRABALHO/dump.sql"
grep -q '^CREATE SCHEMA ' "$TRABALHO/dump.sql" && falhar "o dump cria outro schema; revise."
printf 'Dump: %s\n' "$(du -h "$TRABALHO/dump.sql" | cut -f1)"

titulo "Restauração no destino (uma transação)"
ETAPA="restauração no destino"
no_banco DESTINO psql -X -q -v ON_ERROR_STOP=1 --single-transaction -f /trabalho/dump.sql \
  >/dev/null
DESTINO_ALTERADO=1
rm -f -- "$TRABALHO/dump.sql"
verde "Restaurado."

titulo "Ajustes no destino"
ETAPA="ajuste das sequences"
printf 'Sequences ajustadas: %s\n' "$(sql DESTINO -c "$SQL_SEQUENCES")"
ETAPA="revogação de anon/authenticated"
sql DESTINO -c "$SQL_REVOGAR" 2>&1 | sed 's/^NOTICE: */  /'

titulo "Conferência"
erros=0

ETAPA="conferência do RLS"
sem_rls="$(sql DESTINO -c "$SQL_SEM_RLS")"
if [[ -n "$sem_rls" ]]; then
  vermelho "Tabelas sem RLS no destino:"
  printf '  %s\n' "$sem_rls" >&2
  erros=1
else
  verde "RLS ativo em todas as tabelas do public."
fi

ETAPA="conferência das permissões de anon/authenticated"
com_select="$(sql DESTINO -c "$SQL_SELECT_DATA_API")"
padroes="$(sql DESTINO -c "$SQL_DEFAULT_PRIVILEGES_DATA_API")"
if [[ -n "$com_select" ]]; then
  vermelho "anon/authenticated ainda têm SELECT em:"
  printf '  %s\n' "$com_select" >&2
  erros=1
elif [[ "$padroes" != "0" ]]; then
  vermelho "Os default privileges do public ainda concedem algo a anon/authenticated."
  erros=1
else
  verde "anon e authenticated sem SELECT em nenhuma tabela do public (e sem default privileges)."
fi

ETAPA="comparação das contagens"
sql ORIGEM -c "$SQL_CONTAGENS" >"$TRABALHO/origem.txt"
sql DESTINO -c "$SQL_CONTAGENS" >"$TRABALHO/destino.txt"
LC_ALL=C join -t '|' -a 1 -a 2 -e 'FALTA' -o 0,1.2,2.2 \
  <(LC_ALL=C sort -t '|' -k1,1 "$TRABALHO/origem.txt") \
  <(LC_ALL=C sort -t '|' -k1,1 "$TRABALHO/destino.txt") \
  >"$TRABALHO/lado_a_lado.txt"
printf '\n%-45s %10s %10s  %s\n' "tabela" "origem" "destino" ""
printf '%-45s %10s %10s  %s\n' "$(printf '%.0s-' {1..45})" "----------" "----------" "--"
divergentes=0
total_origem=0
while IFS='|' read -r tabela n_origem n_destino; do
  marca="ok"
  if [[ "$n_origem" != "$n_destino" ]]; then
    marca="DIVERGE"
    divergentes=$((divergentes + 1))
  else
    total_origem=$((total_origem + n_origem))
  fi
  printf '%-45s %10s %10s  %s\n' "$tabela" "$n_origem" "$n_destino" "$marca"
done <"$TRABALHO/lado_a_lado.txt"
tabelas="$(wc -l <"$TRABALHO/lado_a_lado.txt")"
if [[ $divergentes -gt 0 ]]; then
  vermelho "$divergentes tabela(s) com contagem diferente (o app estava parado?)."
  erros=1
else
  verde "Contagens iguais em $tabelas tabelas ($total_origem linhas)."
fi

ETAPA="conferência final"
[[ $erros -eq 0 ]] || falhar "a conferência encontrou problemas (veja acima)."

titulo "Tudo certo"
echo "Próximo passo: trocar a DATABASE_URL da API e do worker no Easypanel (roteiro, passo 4)."
