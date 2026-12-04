"""Armazenamento compatível com S3 (Cloudflare R2, Backblaze B2, AWS S3, MinIO).

Sem Django: é usado também pelo `apps.backup.cli`, que o script de restauração roda dentro
da imagem sem banco nem settings. Nunca logue as credenciais.
"""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime

import boto3
from botocore.config import Config

VARIAVEIS_S3 = (
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
)


@dataclass(frozen=True)
class ConfigS3:
    endpoint: str
    bucket: str
    access_key_id: str
    secret_access_key: str
    region: str = "auto"

    def __repr__(self) -> str:  # nunca mostra as credenciais
        return f"ConfigS3(bucket={self.bucket!r}, region={self.region!r})"

    @classmethod
    def faltando(cls, ambiente: Mapping[str, str]) -> list[str]:
        return [nome for nome in VARIAVEIS_S3 if not (ambiente.get(nome) or "").strip()]

    @classmethod
    def de(cls, ambiente: Mapping[str, str] | None = None) -> "ConfigS3 | None":
        """A partir das variáveis BACKUP_S3_*; None se faltar alguma."""
        ambiente = os.environ if ambiente is None else ambiente
        if cls.faltando(ambiente):
            return None
        return cls(
            endpoint=ambiente["BACKUP_S3_ENDPOINT"].strip(),
            bucket=ambiente["BACKUP_S3_BUCKET"].strip(),
            access_key_id=ambiente["BACKUP_S3_ACCESS_KEY_ID"].strip(),
            secret_access_key=ambiente["BACKUP_S3_SECRET_ACCESS_KEY"].strip(),
            region=(ambiente.get("BACKUP_S3_REGION") or "auto").strip(),
        )


@dataclass(frozen=True)
class Objeto:
    chave: str
    tamanho: int
    modificado: datetime


class Armazenamento:
    def __init__(self, config: ConfigS3, cliente=None):
        self.bucket = config.bucket
        self.cliente = cliente or boto3.client(
            "s3",
            endpoint_url=config.endpoint,
            region_name=config.region,
            aws_access_key_id=config.access_key_id,
            aws_secret_access_key=config.secret_access_key,
            config=Config(
                signature_version="s3v4",
                retries={"max_attempts": 5, "mode": "standard"},
                # R2 e outros compatíveis não aceitam todos os checksums novos do boto3.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def enviar(self, caminho: str, chave: str) -> None:
        self.cliente.upload_file(
            caminho, self.bucket, chave, ExtraArgs={"ContentType": "application/octet-stream"}
        )

    def baixar(self, chave: str, caminho: str) -> None:
        self.cliente.download_file(self.bucket, chave, caminho)

    def listar(self, prefixo: str) -> list[Objeto]:
        objetos = []
        paginas = self.cliente.get_paginator("list_objects_v2").paginate(
            Bucket=self.bucket, Prefix=prefixo
        )
        for pagina in paginas:
            for item in pagina.get("Contents", []):
                objetos.append(Objeto(item["Key"], item["Size"], item["LastModified"]))
        return objetos

    def apagar(self, chaves: list[str]) -> None:
        for i in range(0, len(chaves), 1000):
            lote = [{"Key": c} for c in chaves[i : i + 1000]]
            self.cliente.delete_objects(Bucket=self.bucket, Delete={"Objects": lote, "Quiet": True})
