from django.db import models

from apps.core.models import ModeloBase


class ExecucaoBackup(ModeloBase):
    """Registro de cada backup (infraestrutura: sem `usuario`). O dashboard dos
    superusuários avisa quando o último com sucesso passa de 36 h."""

    class Origem(models.TextChoices):
        AGENDADA = "agendada", "Agendada"
        MANUAL = "manual", "Manual"

    origem = models.CharField(max_length=10, choices=Origem.choices, default=Origem.AGENDADA)
    sucesso = models.BooleanField(default=False)
    concluido_em = models.DateTimeField(null=True, blank=True)
    chave = models.CharField("objeto no bucket", max_length=255, blank=True)
    tamanho_bytes = models.BigIntegerField(null=True, blank=True)
    apagados = models.PositiveIntegerField("apagados pela retenção", default=0)
    erro = models.TextField("erro (sem segredos)", blank=True)

    class Meta(ModeloBase.Meta):
        verbose_name = "execução de backup"
        verbose_name_plural = "execuções de backup"
        indexes = [models.Index(fields=["sucesso", "-criado_em"], name="backup_sucesso_criado")]

    def __str__(self):
        estado = "ok" if self.sucesso else "falhou"
        return f"Backup {self.criado_em:%Y-%m-%d %H:%M} ({estado})"
