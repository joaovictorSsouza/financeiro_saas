"""Backup diário do banco: dump do schema public, criptografado com age (chave pública) e
enviado a um armazenamento compatível com S3, com retenção e registro de cada execução.

Sem as variáveis BACKUP_*, o backup fica desligado: registra a execução como "desligado",
avisa no log e o resto do sistema funciona normalmente.
"""

import datetime
import logging
import os
import tempfile
from collections.abc import Callable
from dataclasses import dataclass

from django.conf import settings
from django.utils import timezone

from . import retencao
from .armazenamento import Armazenamento, ConfigS3
from .models import ExecucaoBackup

logger = logging.getLogger(__name__)

ATRASO_ALERTA = datetime.timedelta(hours=36)
RETENCAO_REGISTROS = datetime.timedelta(days=180)
MENSAGEM_DESLIGADO = "Backup desligado: faltam as variáveis {faltando} no worker."


class BackupDesligado(Exception):
    pass


class BackupInvalido(Exception):
    """Configuração errada (ex.: chave privada no lugar da pública)."""


@dataclass(frozen=True)
class Configuracao:
    s3: ConfigS3
    chave_publica: str


def _ambiente_das_settings() -> dict:
    return {
        "BACKUP_S3_ENDPOINT": settings.BACKUP_S3_ENDPOINT,
        "BACKUP_S3_BUCKET": settings.BACKUP_S3_BUCKET,
        "BACKUP_S3_ACCESS_KEY_ID": settings.BACKUP_S3_ACCESS_KEY_ID,
        "BACKUP_S3_SECRET_ACCESS_KEY": settings.BACKUP_S3_SECRET_ACCESS_KEY,
        "BACKUP_S3_REGION": settings.BACKUP_S3_REGION,
    }


def configuracao() -> Configuracao:
    """Lê as settings. Levanta BackupDesligado (faltam variáveis) ou BackupInvalido."""
    ambiente = _ambiente_das_settings()
    chave = (settings.BACKUP_CHAVE_CRIPTOGRAFIA or "").strip()
    faltando = ConfigS3.faltando(ambiente) + ([] if chave else ["BACKUP_CHAVE_CRIPTOGRAFIA"])
    if faltando:
        raise BackupDesligado(MENSAGEM_DESLIGADO.format(faltando=", ".join(faltando)))
    if chave.upper().startswith("AGE-SECRET-KEY"):
        # Nunca repita a chave em mensagem nenhuma.
        raise BackupInvalido(
            "BACKUP_CHAVE_CRIPTOGRAFIA tem a chave PRIVADA. Coloque só a pública (age1...) e "
            "gere um par novo: esta já foi exposta no servidor."
        )
    if not chave.startswith("age1") or " " in chave:
        raise BackupInvalido(
            "BACKUP_CHAVE_CRIPTOGRAFIA deve ser a chave pública do age (começa com age1)."
        )
    return Configuracao(ConfigS3.de(ambiente), chave)


def _despejo_padrao(destino_dump: str, destino_contagens: str, chave_publica: str) -> dict:
    from .despejo import despejar

    return despejar(destino_dump, destino_contagens, chave_publica)


def _esta_cifrado(caminho: str) -> bool:
    from .despejo import esta_cifrado

    return esta_cifrado(caminho)


def fazer_backup(
    origem: str = ExecucaoBackup.Origem.AGENDADA,
    *,
    armazenamento: Armazenamento | None = None,
    despejar: Callable[[str, str, str], dict] | None = None,
    agora: datetime.datetime | None = None,
) -> ExecucaoBackup:
    """Faz o backup agora. Levanta BackupDesligado ou BackupInvalido (registrados) ou o erro
    da execução (também registrado, sem segredos)."""
    agora = agora or timezone.now()
    despejar = despejar or _despejo_padrao
    execucao = ExecucaoBackup.objects.create(origem=origem)
    try:
        config = configuracao()
    except (BackupDesligado, BackupInvalido) as erro:
        _falhou(execucao, str(erro))
        logger.warning("%s", erro)
        raise

    try:
        armazenamento = armazenamento or Armazenamento(config.s3)
        chave_dump, chave_contagens = retencao.chaves_do_backup(agora)
        with tempfile.TemporaryDirectory(prefix="backup-") as pasta:
            os.chmod(pasta, 0o700)
            arquivo_dump = os.path.join(pasta, "dump.sql.gz.age")
            arquivo_contagens = os.path.join(pasta, "contagens.json.age")
            contagens = despejar(arquivo_dump, arquivo_contagens, config.chave_publica)
            # Garantia final: nada sem a criptografia do age sobe para o bucket.
            for arquivo in (arquivo_dump, arquivo_contagens):
                if not _esta_cifrado(arquivo):
                    raise BackupInvalido(
                        "O arquivo gerado não está criptografado; nada foi enviado."
                    )
            tamanho = os.path.getsize(arquivo_dump)
            armazenamento.enviar(arquivo_dump, chave_dump)
            armazenamento.enviar(arquivo_contagens, chave_contagens)

        existentes = [o.chave for o in armazenamento.listar(retencao.PREFIXO)]
        apagar = retencao.chaves_para_apagar(existentes, agora)
        if apagar:
            armazenamento.apagar(apagar)
    except Exception as erro:
        _falhou(execucao, f"{type(erro).__name__}: {_mensagem_segura(erro)}")
        logger.error("Backup falhou (%s).", type(erro).__name__)
        raise

    execucao.sucesso = True
    execucao.concluido_em = timezone.now()
    execucao.chave = chave_dump
    execucao.tamanho_bytes = tamanho
    execucao.apagados = sum(1 for c in apagar if c.endswith(retencao.SUFIXO_DUMP))
    execucao.save()
    ExecucaoBackup.objects.filter(criado_em__lt=agora - RETENCAO_REGISTROS).delete()
    logger.info(
        "Backup enviado: %s (%s bytes, %s tabelas); %s backups antigos apagados.",
        chave_dump,
        tamanho,
        len(contagens),
        execucao.apagados,
    )
    return execucao


def _mensagem_segura(erro: Exception) -> str:
    """Mensagens do pg_dump já vêm mascaradas; as do boto3 não têm credenciais, mas cortamos
    e tiramos qualquer resto das variáveis secretas por garantia."""
    texto = str(erro)
    for segredo in (
        settings.BACKUP_S3_SECRET_ACCESS_KEY,
        settings.BACKUP_S3_ACCESS_KEY_ID,
        settings.DATABASES["default"].get("PASSWORD"),
    ):
        if segredo:
            texto = texto.replace(str(segredo), "<segredo>")
    return texto[:500]


def _falhou(execucao: ExecucaoBackup, mensagem: str) -> None:
    execucao.sucesso = False
    execucao.concluido_em = timezone.now()
    execucao.erro = mensagem[:1000]
    execucao.save(update_fields=["sucesso", "concluido_em", "erro", "atualizado_em"])


def alertas_do_backup(agora: datetime.datetime | None = None) -> list[dict]:
    """Para o dashboard dos superusuários: sem backup com sucesso nas últimas 36 h. Olha os
    registros (a API não precisa das variáveis BACKUP_*, só o worker)."""
    agora = agora or timezone.now()
    ultimo_ok = ExecucaoBackup.objects.filter(sucesso=True).order_by("-criado_em").first()
    if ultimo_ok and agora - ultimo_ok.criado_em <= ATRASO_ALERTA:
        return []
    ultima = ExecucaoBackup.objects.order_by("-criado_em").first()
    if ultimo_ok:
        horas = int((agora - ultimo_ok.criado_em).total_seconds() // 3600)
        mensagem = f"O último backup do banco com sucesso foi há {horas} h."
    else:
        mensagem = "Nenhum backup do banco foi feito com sucesso ainda."
    if ultima and not ultima.sucesso and ultima.erro:
        detalhe = ultima.erro.split(":")[0] if "desligado" not in ultima.erro else ultima.erro
        mensagem += f" Última tentativa: {detalhe}"
    return [{"tipo": "backup_atrasado", "mensagem": mensagem, "transacao": None}]
