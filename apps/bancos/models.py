"""Integração com a Pluggy (Meu Pluggy / Open Finance).

Cada `ConexaoPluggy` é um item da Pluggy (um banco conectado no Meu Pluggy) de um usuário.
As contas e transações importadas ficam no app `financas` (`ContaFinanceira.conexao_pluggy`
e `Transacao.pluggy_transaction_id`).
"""

from django.conf import settings
from django.db import models

from apps.core.models import ModeloBase


class ConexaoPluggy(ModeloBase):
    """Um item da Pluggy vinculado a um usuário. `status` espelha o status do item."""

    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conexoes_pluggy"
    )
    pluggy_item_id = models.CharField("item Pluggy", max_length=64, unique=True)
    instituicao = models.CharField("instituição", max_length=120, blank=True)
    # Espelho do item: UPDATED, UPDATING, LOGIN_ERROR, OUTDATED, WAITING_USER_INPUT...
    status = models.CharField("status", max_length=40, blank=True)
    status_execucao = models.CharField("status da execução", max_length=60, blank=True)
    ultimo_erro = models.CharField("último erro", max_length=500, blank=True)
    ultima_sincronizacao = models.DateTimeField("última sincronização", null=True, blank=True)
    atualizado_na_pluggy_em = models.DateTimeField("atualizado na Pluggy em", null=True, blank=True)
    consentimento_expira_em = models.DateTimeField("consentimento expira em", null=True, blank=True)
    ativa = models.BooleanField("ativa", default=True)
    # Controle da fila: evita enfileirar duas vezes e rodar duas sincronizações juntas.
    sincronizacao_solicitada_em = models.DateTimeField(null=True, blank=True, editable=False)
    sincronizando_desde = models.DateTimeField(null=True, blank=True, editable=False)
    ultima_sincronizacao_manual_em = models.DateTimeField(null=True, blank=True, editable=False)

    class Meta(ModeloBase.Meta):
        verbose_name = "conexão Pluggy"
        verbose_name_plural = "conexões Pluggy"
        indexes = [models.Index(fields=["usuario", "ativa"], name="conexao_usuario_ativa")]

    def __str__(self):
        return f"{self.instituicao or 'Banco'} ({self.pluggy_item_id})"


class SincronizacaoLog(ModeloBase):
    """Resultado de uma sincronização. A mensagem nunca traz descrições nem valores."""

    class Resultado(models.TextChoices):
        SUCESSO = "sucesso", "Sucesso"
        PARCIAL = "parcial", "Parcial"
        ERRO = "erro", "Erro"

    class Motivo(models.TextChoices):
        VINCULO = "vinculo", "Vínculo"
        WEBHOOK = "webhook", "Webhook"
        AGENDADA = "agendada", "Agendada"
        MANUAL = "manual", "Manual"

    conexao = models.ForeignKey(
        ConexaoPluggy, on_delete=models.CASCADE, related_name="logs", verbose_name="conexão"
    )
    motivo = models.CharField("motivo", max_length=10, choices=Motivo.choices)
    iniciada_em = models.DateTimeField("iniciada em")
    finalizada_em = models.DateTimeField("finalizada em")
    resultado = models.CharField("resultado", max_length=10, choices=Resultado.choices)
    contas_atualizadas = models.PositiveIntegerField("contas atualizadas", default=0)
    transacoes_criadas = models.PositiveIntegerField("transações criadas", default=0)
    transacoes_atualizadas = models.PositiveIntegerField("transações atualizadas", default=0)
    transacoes_removidas = models.PositiveIntegerField("transações removidas na origem", default=0)
    # Ex.: CLIENT_SECRET_EXPIRED, ITEM_NAO_ENCONTRADO, ERRO_PLUGGY.
    codigo_erro = models.CharField("código do erro", max_length=40, blank=True)
    mensagem = models.TextField("mensagem", blank=True)

    class Meta(ModeloBase.Meta):
        verbose_name = "log de sincronização"
        verbose_name_plural = "logs de sincronização"
        ordering = ["-iniciada_em"]
        indexes = [models.Index(fields=["conexao", "-iniciada_em"], name="synclog_conexao_data")]

    def __str__(self):
        return f"{self.conexao} {self.iniciada_em:%d/%m/%Y %H:%M} {self.resultado}"


class MapeamentoCategoriaPluggy(ModeloBase):
    """Categoria da Pluggy → categoria do usuário. Os padrões (`padrao=True`) são criados
    na sincronização; o usuário pode trocar (vira `padrao=False` e não muda mais sozinho)."""

    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="mapeamentos_categoria_pluggy",
    )
    categoria_pluggy_id = models.CharField("categoria Pluggy (id)", max_length=16)
    categoria_pluggy_nome = models.CharField("categoria Pluggy", max_length=120, blank=True)
    categoria = models.ForeignKey(
        "financas.Categoria",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mapeamentos_pluggy",
        verbose_name="categoria",
    )
    padrao = models.BooleanField("padrão", default=True)

    class Meta(ModeloBase.Meta):
        verbose_name = "mapeamento de categoria Pluggy"
        verbose_name_plural = "mapeamentos de categoria Pluggy"
        ordering = ["categoria_pluggy_nome"]
        constraints = [
            models.UniqueConstraint(
                fields=["usuario", "categoria_pluggy_id"], name="mapeamento_usuario_categoria"
            )
        ]

    def __str__(self):
        return f"{self.categoria_pluggy_nome or self.categoria_pluggy_id} → {self.categoria}"


class EventoWebhook(ModeloBase):
    """Evento recebido da Pluggy, pelo `eventId`: um evento repetido não é processado de
    novo. Guarda só metadados (nada do payload)."""

    event_id = models.CharField("eventId", max_length=100, unique=True)
    evento = models.CharField("evento", max_length=60)
    item_id = models.CharField("item", max_length=64, blank=True)

    class Meta(ModeloBase.Meta):
        verbose_name = "evento de webhook"
        verbose_name_plural = "eventos de webhook"

    def __str__(self):
        return f"{self.evento} {self.event_id}"
