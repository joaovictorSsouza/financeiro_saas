from django.contrib import admin

from .models import ExecucaoBackup


@admin.register(ExecucaoBackup)
class ExecucaoBackupAdmin(admin.ModelAdmin):
    list_display = ("criado_em", "origem", "sucesso", "chave", "tamanho_bytes", "apagados")
    list_filter = ("sucesso", "origem")
    readonly_fields = [f.name for f in ExecucaoBackup._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
