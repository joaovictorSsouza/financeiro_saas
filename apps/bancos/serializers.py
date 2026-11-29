from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.core.api import CampoDoUsuario
from apps.financas.models import Categoria, ContaFinanceira

from .models import ConexaoPluggy, MapeamentoCategoriaPluggy, SincronizacaoLog

CAMPOS_BASE = ("id", "criado_em", "atualizado_em")


class ConnectTokenSerializer(serializers.Serializer):
    connect_token = serializers.CharField(help_text="Token do Pluggy Connect (vale 30 min).")


class VincularSerializer(serializers.Serializer):
    item_id = serializers.CharField(max_length=64, help_text="`item.id` do onSuccess do widget.")


class SincronizacaoLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = SincronizacaoLog
        fields = (
            "id",
            "motivo",
            "iniciada_em",
            "finalizada_em",
            "resultado",
            "contas_atualizadas",
            "transacoes_criadas",
            "transacoes_atualizadas",
            "transacoes_removidas",
            "codigo_erro",
            "mensagem",
        )
        read_only_fields = fields


class ContaDaConexaoSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContaFinanceira
        fields = ("id", "nome", "tipo", "saldo_centavos", "limite_centavos", "ativa")
        read_only_fields = fields


CAMPOS_CONEXAO = (
    *CAMPOS_BASE,
    "pluggy_item_id",
    "instituicao",
    "status",
    "status_execucao",
    "ultimo_erro",
    "ultima_sincronizacao",
    "atualizado_na_pluggy_em",
    "consentimento_expira_em",
    "ativa",
)


class ConexaoSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConexaoPluggy
        fields = CAMPOS_CONEXAO
        read_only_fields = fields


class ConexaoDetalheSerializer(serializers.ModelSerializer):
    contas = serializers.SerializerMethodField()
    ultimo_log = serializers.SerializerMethodField()

    class Meta:
        model = ConexaoPluggy
        fields = (*CAMPOS_CONEXAO, "contas", "ultimo_log")
        read_only_fields = fields

    @extend_schema_field(ContaDaConexaoSerializer(many=True))
    def get_contas(self, obj):
        contas = obj.contas.filter(usuario_id=obj.usuario_id).order_by("nome")
        return ContaDaConexaoSerializer(contas, many=True).data

    @extend_schema_field(SincronizacaoLogSerializer(allow_null=True))
    def get_ultimo_log(self, obj):
        log = obj.logs.order_by("-iniciada_em").first()
        return SincronizacaoLogSerializer(log).data if log else None


class ResultadoSincronizacaoSerializer(serializers.Serializer):
    enfileirada = serializers.BooleanField()
    detail = serializers.CharField()


class MapeamentoCategoriaSerializer(serializers.ModelSerializer):
    categoria = CampoDoUsuario(Categoria, allow_null=True)
    transacoes_atualizadas = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = MapeamentoCategoriaPluggy
        fields = (
            *CAMPOS_BASE,
            "categoria_pluggy_id",
            "categoria_pluggy_nome",
            "categoria",
            "padrao",
            "transacoes_atualizadas",
        )
        read_only_fields = (*CAMPOS_BASE, "categoria_pluggy_id", "categoria_pluggy_nome", "padrao")
