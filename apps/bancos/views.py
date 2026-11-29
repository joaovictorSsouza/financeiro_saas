import datetime
import json
import logging

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import (
    APIException,
    NotFound,
    PermissionDenied,
    Throttled,
    ValidationError,
)
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.api import Conflito, DoUsuarioMixin

from . import serializers
from .models import ConexaoPluggy, MapeamentoCategoriaPluggy, SincronizacaoLog
from .pluggy import ErroPluggy
from .services import conexoes, webhook
from .services.categorias import reaplicar_mapeamento
from .tarefas import enfileirar_sincronizacao

logger = logging.getLogger(__name__)

INTERVALO_SINCRONIZACAO_MANUAL = datetime.timedelta(minutes=10)


class ErroNaPluggy(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "A Pluggy não respondeu como esperado. Tente de novo em instantes."
    default_code = "erro_pluggy"


class PodeConectarBanco(BasePermission):
    message = conexoes.MENSAGEM_SEM_PERMISSAO

    def has_permission(self, request, view) -> bool:
        return bool(getattr(request.user, "pode_conectar_banco", False))


class ConnectTokenView(APIView):
    """Gera o connect token do Pluggy Connect para o usuário logado (`clientUserId` = id do
    usuário; com `API_URL_PUBLICA` https, inclui a URL do webhook)."""

    permission_classes = [IsAuthenticated, PodeConectarBanco]

    @extend_schema(
        request=None, responses={201: serializers.ConnectTokenSerializer}, tags=["bancos"]
    )
    def post(self, request):
        try:
            token = conexoes.gerar_connect_token(request.user)
        except ErroPluggy as erro:
            logger.warning("Pluggy: falha ao gerar connect token (%s).", erro.codigo)
            raise ErroNaPluggy() from erro
        return Response({"connect_token": token}, status=status.HTTP_201_CREATED)


class ConexaoViewSet(
    DoUsuarioMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Bancos conectados (itens da Pluggy) do usuário."""

    model = ConexaoPluggy

    def get_permissions(self):
        if self.action == "create":
            return [*super().get_permissions(), PodeConectarBanco()]
        return super().get_permissions()

    def get_serializer_class(self):
        if self.action == "retrieve":
            return serializers.ConexaoDetalheSerializer
        return serializers.ConexaoSerializer

    @extend_schema(
        request=serializers.VincularSerializer,
        responses={
            201: serializers.ConexaoDetalheSerializer,
            200: serializers.ConexaoDetalheSerializer,
        },
    )
    def create(self, request):
        """Vincula um item da Pluggy (o `item.id` do widget) e enfileira a 1ª sincronização.
        Item de outro usuário → 409."""
        entrada = serializers.VincularSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        try:
            item_id = entrada.validated_data["item_id"]
            conexao, criada = conexoes.vincular_item(request.user, item_id)
        except conexoes.SemPermissaoBanco as erro:
            raise PermissionDenied(str(erro)) from erro
        except conexoes.ItemDeOutroUsuario as erro:
            raise Conflito(str(erro)) from erro
        except conexoes.ItemInvalido as erro:
            raise ValidationError({"item_id": str(erro)}) from erro
        except ErroPluggy as erro:
            logger.warning("Pluggy: falha ao validar item (%s).", erro.codigo)
            raise ErroNaPluggy() from erro
        dados = serializers.ConexaoDetalheSerializer(conexao).data
        return Response(dados, status=status.HTTP_201_CREATED if criada else status.HTTP_200_OK)

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "apagar_dados",
                bool,
                description="true apaga as contas e transações importadas; senão elas viram "
                "contas manuais.",
            )
        ]
    )
    def destroy(self, request, *args, **kwargs):
        """Remove o item na Pluggy e a conexão."""
        conexao = self.get_object()
        apagar = request.query_params.get("apagar_dados", "").lower() in ("true", "1")
        conexoes.remover_conexao(conexao, apagar_dados=apagar)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=None, responses={202: serializers.ResultadoSincronizacaoSerializer})
    @action(detail=True, methods=["post"])
    def sincronizar(self, request, pk=None):
        """Relê os dados da conexão na Pluggy em segundo plano (no máximo 1 vez a cada 10 min).
        Itens do Meu Pluggy não aceitam atualização forçada no banco: o Meu Pluggy atualiza
        a cada 24 h; isto só traz o que a Pluggy já tem."""
        conexao = self.get_object()
        if not conexao.ativa:
            raise Conflito("A conexão está inativa. Conecte o banco de novo.")
        agora = timezone.now()
        livre = Q(ultima_sincronizacao_manual_em__isnull=True) | Q(
            ultima_sincronizacao_manual_em__lte=agora - INTERVALO_SINCRONIZACAO_MANUAL
        )
        with transaction.atomic():
            liberada = ConexaoPluggy.objects.filter(livre, pk=conexao.pk).update(
                ultima_sincronizacao_manual_em=agora
            )
            if not liberada:
                conexao.refresh_from_db(fields=["ultima_sincronizacao_manual_em"])
                proxima = conexao.ultima_sincronizacao_manual_em + INTERVALO_SINCRONIZACAO_MANUAL
                raise Throttled(
                    wait=max(1, int((proxima - agora).total_seconds())),
                    detail="Sincronização manual liberada a cada 10 minutos por conexão.",
                )
            enfileirada = enfileirar_sincronizacao(conexao, SincronizacaoLog.Motivo.MANUAL)
        return Response(
            {
                "enfileirada": enfileirada,
                "detail": "Sincronização enfileirada."
                if enfileirada
                else "Já existe uma sincronização na fila.",
            },
            status=status.HTTP_202_ACCEPTED,
        )


class MapeamentoCategoriaViewSet(
    DoUsuarioMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Categorias da Pluggy → suas categorias. Os padrões são criados na sincronização; ao
    trocar, as transações importadas daquela categoria (sem categoria manual) são
    recategorizadas."""

    model = MapeamentoCategoriaPluggy
    serializer_class = serializers.MapeamentoCategoriaSerializer

    def get_queryset(self):
        return super().get_queryset().select_related("categoria")

    def perform_update(self, serializer):
        mapeamento = serializer.save(padrao=False)
        mapeamento.transacoes_atualizadas = reaplicar_mapeamento(mapeamento)


class WebhookView(APIView):
    """Recebe os eventos da Pluggy. Público, mas exige o segredo no path e, com
    `PLUGGY_WEBHOOK_SIGNING_SECRET`, a assinatura HMAC."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    @extend_schema(exclude=True)
    def post(self, request, segredo: str):
        if not settings.PLUGGY_WEBHOOK_SECRET:
            raise NotFound()
        if not webhook.segredo_da_url_valido(segredo):
            return Response(status=status.HTTP_401_UNAUTHORIZED)
        corpo = request.body  # lido antes do parse do JSON (a assinatura é sobre o bruto)
        assinatura = settings.PLUGGY_WEBHOOK_SIGNING_SECRET
        if assinatura and not webhook.assinatura_valida(
            corpo, request.headers.get("X-Pluggy-Signature", ""), assinatura
        ):
            return Response(status=status.HTTP_401_UNAUTHORIZED)
        try:
            payload = json.loads(corpo)
        except ValueError:
            return Response({"detail": "JSON inválido."}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(payload, dict) or not payload.get("eventId") or not payload.get("event"):
            return Response({"detail": "Evento inválido."}, status=status.HTTP_400_BAD_REQUEST)
        client_id = payload.get("clientId")
        if client_id and settings.PLUGGY_CLIENT_ID and client_id != settings.PLUGGY_CLIENT_ID:
            return Response(status=status.HTTP_401_UNAUTHORIZED)
        resultado = webhook.processar_evento(payload)
        return Response({"resultado": resultado}, status=status.HTTP_200_OK)
