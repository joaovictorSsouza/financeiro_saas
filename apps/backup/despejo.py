"""O dump de verdade: pg_dump (formato texto comprimido) direto para o age, sem o conteúdo
em texto puro passar pelo disco. As contagens por tabela saem do mesmo snapshot do dump.

As credenciais do banco vão ao pg_dump por variáveis de ambiente do libpq (PGPASSWORD...),
nunca na linha de comando. Os erros passam por `mascarar` antes de ir para o log ou o
registro da execução.
"""

import json
import os
import subprocess

from django.db import connection, transaction

CABECALHO_AGE = b"age-encryption.org/v1"
# Contagem exata de cada tabela do public numa query só (a mesma do migrar_banco.sh).
SQL_CONTAGENS = """
SELECT c.relname, (xpath('/row/n/text()',
         query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')
       ))[1]::text::bigint
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
 ORDER BY c.relname
"""


class ErroNoDump(Exception):
    """Falha do pg_dump ou do age, com a mensagem já mascarada."""


def ambiente_libpq() -> dict:
    banco = connection.settings_dict
    opcoes = banco.get("OPTIONS", {})
    return {
        "PGHOST": str(banco.get("HOST") or ""),
        "PGPORT": str(banco.get("PORT") or "5432"),
        "PGUSER": str(banco.get("USER") or ""),
        "PGPASSWORD": str(banco.get("PASSWORD") or ""),
        "PGDATABASE": str(banco.get("NAME") or ""),
        "PGSSLMODE": str(opcoes.get("sslmode") or "prefer"),
        "PGCONNECT_TIMEOUT": "20",
        "PGAPPNAME": "backup_diario",
    }


def mascarar(texto: str, ambiente: dict) -> str:
    for nome, rotulo in (("PGPASSWORD", "<senha>"), ("PGHOST", "<host>"), ("PGUSER", "<usuario>")):
        valor = ambiente.get(nome)
        if valor:
            texto = texto.replace(valor, rotulo)
    return texto.strip()[:500]


def cifrar_bytes(conteudo: bytes, destinatario: str, destino: str) -> None:
    resultado = subprocess.run(  # noqa: S603
        ["age", "--recipient", destinatario, "--output", destino],  # noqa: S607
        input=conteudo,
        capture_output=True,
        check=False,
    )
    if resultado.returncode != 0:
        raise ErroNoDump(f"age falhou: {resultado.stderr.decode(errors='replace')[:300]}")


def despejar(destino_dump: str, destino_contagens: str, destinatario: str) -> dict:
    """Grava o dump e as contagens já criptografados. Retorna as contagens."""
    ambiente = {**os.environ, **ambiente_libpq()}
    with transaction.atomic(), connection.cursor() as cursor:
        # O snapshot exportado vale enquanto esta transação estiver aberta: as contagens e o
        # pg_dump enxergam exatamente os mesmos dados.
        cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        cursor.execute("SELECT pg_export_snapshot()")
        snapshot = cursor.fetchone()[0]
        cursor.execute(SQL_CONTAGENS)
        contagens = dict(cursor.fetchall())

        dump = subprocess.Popen(  # noqa: S603
            [  # noqa: S607
                "pg_dump",
                "--schema=public",
                "--no-owner",
                "--no-privileges",
                "--no-comments",
                "--format=plain",
                "--compress=6",
                f"--snapshot={snapshot}",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=ambiente,
        )
        cifra = subprocess.Popen(  # noqa: S603
            ["age", "--recipient", destinatario, "--output", destino_dump],  # noqa: S607
            stdin=dump.stdout,
            stderr=subprocess.PIPE,
        )
        dump.stdout.close()  # o age recebe o EOF quando o pg_dump terminar
        _, erro_cifra = cifra.communicate()
        erro_dump = dump.stderr.read()
        dump.wait()
        if dump.returncode != 0:
            raise ErroNoDump(
                "pg_dump falhou: " + mascarar(erro_dump.decode(errors="replace"), ambiente)
            )
        if cifra.returncode != 0:
            raise ErroNoDump(f"age falhou: {erro_cifra.decode(errors='replace')[:300]}")

    manifesto = json.dumps({"versao": 1, "contagens": contagens}, sort_keys=True).encode()
    cifrar_bytes(manifesto, destinatario, destino_contagens)
    return contagens


def esta_cifrado(caminho: str) -> bool:
    with open(caminho, "rb") as arquivo:
        return arquivo.read(len(CABECALHO_AGE)) == CABECALHO_AGE
