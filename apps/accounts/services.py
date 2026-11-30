"""Regras de negócio de contas, independentes da camada HTTP.

`gerar_tokens` é o ponto único de emissão de JWT: o login por senha usa hoje e o
login por passkey (WebAuthn, fase futura) vai usar o mesmo, sem duplicar lógica.
"""

from django.contrib.auth.models import update_last_login
from django.db import connection, transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken, Token
from rest_framework_simplejwt.utils import datetime_from_epoch

from .managers import normalizar_email
from .models import Convite, Usuario
from .signals import usuario_registrado


class ConviteInvalido(Exception):
    """Código inexistente, expirado, já usado ou de outro e-mail."""


class EmailJaCadastrado(Exception):
    pass


def gerar_tokens(usuario: Usuario) -> dict[str, str]:
    refresh = RefreshToken.for_user(usuario)
    update_last_login(None, usuario)
    return {"access": str(refresh.access_token), "refresh": str(refresh)}


class RefreshSemConsulta(RefreshToken):
    """Decodifica e valida assinatura, validade e tipo sem ir ao banco: a consulta à
    blacklist é feita junto com a do usuário em `renovar_tokens`."""

    def verify(self) -> None:
        Token.verify(self)


class SessaoInvalida(Exception):
    """Usuário inexistente ou desativado."""


def renovar_tokens(refresh_recebido: str) -> dict[str, str]:
    """Troca um refresh por um par novo (rotação + blacklist do antigo) com o mínimo de
    idas ao banco (3, contra 9 do simplejwt):

    1. um SELECT do token emitido com o usuário e a blacklist (LEFT JOIN);
    2. o INSERT na blacklist, que é a "posse" do refresh: a unicidade do OneToOne faz uma
       segunda renovação simultânea com o mesmo refresh falhar (no simplejwt, as duas
       passavam pelo `get_or_create`);
    3. o INSERT do refresh novo na lista de emitidos.

    O `last_login` só muda no login (`gerar_tokens`), não na renovação.
    """
    antigo = RefreshSemConsulta(refresh_recebido)
    jti = antigo[api_settings.JTI_CLAIM]
    emitido = (
        OutstandingToken.objects.select_related("user", "blacklistedtoken").filter(jti=jti).first()
    )
    if emitido is None:
        # Todo refresh nosso nasce em `for_user`, que grava o emitido. Sem ele, não há
        # como garantir o uso único.
        raise TokenError(_("Token is invalid"))
    if hasattr(emitido, "blacklistedtoken"):
        raise TokenError(_("Token is blacklisted"))
    usuario = emitido.user
    if usuario is None or not api_settings.USER_AUTHENTICATION_RULE(usuario):
        raise SessaoInvalida
    if str(getattr(usuario, api_settings.USER_ID_FIELD)) != str(
        antigo.get(api_settings.USER_ID_CLAIM)
    ):
        raise TokenError(_("Token is invalid"))

    if not _tomar_posse(emitido):  # outra renovação levou este refresh antes
        raise TokenError(_("Token is blacklisted"))

    novo = RefreshToken()
    for claim, valor in antigo.payload.items():
        if claim not in ("exp", "iat", api_settings.JTI_CLAIM):
            novo[claim] = valor
    OutstandingToken.objects.create(
        user=usuario,
        jti=novo[api_settings.JTI_CLAIM],
        token=str(novo),
        created_at=novo.current_time,
        expires_at=datetime_from_epoch(novo["exp"]),
    )
    return {"access": str(novo.access_token), "refresh": str(novo)}


def _tomar_posse(emitido: OutstandingToken) -> bool:
    """Põe o refresh na blacklist numa ida só; False se ele já estava lá."""
    tabela = connection.ops.quote_name(BlacklistedToken._meta.db_table)
    with connection.cursor() as cursor:
        cursor.execute(
            f"INSERT INTO {tabela} (token_id, blacklisted_at) VALUES (%s, %s) "  # noqa: S608
            "ON CONFLICT (token_id) DO NOTHING RETURNING id",
            [emitido.pk, timezone.now()],
        )
        return cursor.fetchone() is not None


@transaction.atomic
def registrar_com_convite(*, codigo: str, email: str, senha: str, nome: str = "") -> Usuario:
    """Cria o usuário e consome o convite na mesma transação.

    `select_for_update` impede que duas requisições simultâneas usem o mesmo convite.
    Qualquer erro desfaz tudo, então o convite só é consumido se o usuário for criado.
    """
    email = normalizar_email(email)
    convite = Convite.objects.select_for_update().filter(codigo=codigo).first()
    if convite is None or not convite.disponivel or not convite.aceita_email(email):
        raise ConviteInvalido

    if Usuario.objects.filter(email=email).exists():
        raise EmailJaCadastrado

    usuario = Usuario.objects.create_user(email=email, password=senha, nome=nome)
    convite.marcar_como_usado(usuario)
    usuario_registrado.send(sender=Usuario, usuario=usuario)
    return usuario
