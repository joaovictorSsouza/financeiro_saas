from django.contrib import admin, messages
from django.db import transaction

from .models import ConexaoPluggy, EventoWebhook, MapeamentoCategoriaPluggy, SincronizacaoLog
from .tarefas import enfileirar_sincronizacao


class SincronizacaoLogInline(admin.TabularInline):
    model = SincronizacaoLog
    extra = 0
    can_delete = False
    ordering = ("-iniciada_em",)
    fields = (
        "iniciada_em",
        "motivo",
        "resultado",
        "contas_atualizadas",
        "transacoes_criadas",
        "transacoes_atualizadas",
        "transacoes_removidas",
        "codigo_erro",
    )
    readonly_fields = fields
    max_num = 0
    show_change_link = True


@admin.register(ConexaoPluggy)
class ConexaoPluggyAdmin(admin.ModelAdmin):
    """Vincular é pelo app, pela página de teste ou por `manage.py vincular_item_pluggy`."""

    list_display = ("instituicao", "usuario", "status", "ultima_sincronizacao", "ativa")
    list_filter = ("ativa", "status")
    search_fields = ("instituicao", "pluggy_item_id", "usuario__email")
    list_select_related = ("usuario",)
    readonly_fields = (
        "id",
        "usuario",
        "pluggy_item_id",
        "instituicao",
        "status",
        "status_execucao",
        "ultimo_erro",
        "ultima_sincronizacao",
        "atualizado_na_pluggy_em",
        "consentimento_expira_em",
        "criado_em",
        "atualizado_em",
    )
    fields = (*readonly_fields[:-2], "ativa", "criado_em", "atualizado_em")
    inlines = [SincronizacaoLogInline]
    actions = ["sincronizar_agora"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Sincronizar agora (enfileira)")
    def sincronizar_agora(self, request, queryset):
        total = 0
        for conexao in queryset.filter(ativa=True):
            with transaction.atomic():
                total += enfileirar_sincronizacao(conexao, SincronizacaoLog.Motivo.MANUAL)
        self.message_user(request, f"{total} sincronização(ões) enfileirada(s).", messages.INFO)


@admin.register(SincronizacaoLog)
class SincronizacaoLogAdmin(admin.ModelAdmin):
    list_display = (
        "conexao",
        "iniciada_em",
        "motivo",
        "resultado",
        "transacoes_criadas",
        "transacoes_atualizadas",
        "codigo_erro",
    )
    list_filter = ("resultado", "motivo", "codigo_erro")
    list_select_related = ("conexao",)
    date_hierarchy = "iniciada_em"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(MapeamentoCategoriaPluggy)
class MapeamentoCategoriaPluggyAdmin(admin.ModelAdmin):
    list_display = (
        "categoria_pluggy_nome",
        "categoria_pluggy_id",
        "categoria",
        "padrao",
        "usuario",
    )
    list_filter = ("usuario", "padrao")
    search_fields = ("categoria_pluggy_nome", "categoria_pluggy_id")
    list_select_related = ("usuario", "categoria")
    raw_id_fields = ("categoria",)
    readonly_fields = ("id", "usuario", "categoria_pluggy_id", "criado_em", "atualizado_em")


@admin.register(EventoWebhook)
class EventoWebhookAdmin(admin.ModelAdmin):
    list_display = ("evento", "event_id", "item_id", "criado_em")
    list_filter = ("evento",)
    search_fields = ("event_id", "item_id")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
