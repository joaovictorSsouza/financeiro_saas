"""Página de teste do Pluggy Connect (antes do PWA existir).

Só com DEBUG=True ou para superusuário, sempre logado pela sessão do admin e com
`pode_conectar_banco`. Usa endpoints próprios com sessão + CSRF (a API v1 só aceita JWT),
que chamam os mesmos serviços da API.
"""

import json

from django.conf import settings
from django.contrib.auth.views import redirect_to_login
from django.http import HttpResponseForbidden, JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_GET, require_POST

from .pluggy import ErroPluggy
from .services import conexoes

# Widget web oficial. v2.11.0 é igual à "latest" da CDN em 11/2026; fixada de propósito.
VERSAO_WIDGET = "v2.11.0"
SCRIPT_WIDGET = f"https://cdn.pluggy.ai/pluggy-connect/{VERSAO_WIDGET}/pluggy-connect.js"


def _bloqueio(request):
    if not request.user.is_authenticated:
        return redirect_to_login(request.get_full_path(), login_url="/admin/login/")
    if not (settings.DEBUG or request.user.is_superuser):
        return HttpResponseForbidden("Página disponível só em DEBUG ou para superusuários.")
    if not request.user.pode_conectar_banco:
        return HttpResponseForbidden(conexoes.MENSAGEM_SEM_PERMISSAO)
    return None


@require_GET
def conectar(request):
    if (resposta := _bloqueio(request)) is not None:
        return resposta
    return render(
        request,
        "bancos/conectar.html",
        {
            "script_widget": SCRIPT_WIDGET,
            "debug": settings.DEBUG,
        },
    )


@require_POST
def token(request):
    if _bloqueio(request) is not None:
        return JsonResponse({"detail": "Sem acesso."}, status=403)
    try:
        return JsonResponse({"connect_token": conexoes.gerar_connect_token(request.user)})
    except ErroPluggy as erro:
        return JsonResponse({"detail": f"Erro na Pluggy ({erro.codigo})."}, status=502)


@require_POST
def vincular(request):
    if _bloqueio(request) is not None:
        return JsonResponse({"detail": "Sem acesso."}, status=403)
    try:
        item_id = str(json.loads(request.body or b"{}").get("item_id", ""))
    except (ValueError, AttributeError):
        return JsonResponse({"detail": "JSON inválido."}, status=400)
    try:
        conexao, criada = conexoes.vincular_item(request.user, item_id)
    except conexoes.ItemDeOutroUsuario as erro:
        return JsonResponse({"detail": str(erro)}, status=409)
    except conexoes.ItemInvalido as erro:
        return JsonResponse({"detail": str(erro)}, status=400)
    except ErroPluggy as erro:
        return JsonResponse({"detail": f"Erro na Pluggy ({erro.codigo})."}, status=502)
    return JsonResponse(
        {
            "id": str(conexao.pk),
            "instituicao": conexao.instituicao,
            "status": conexao.status,
            "criada": criada,
        },
        status=201 if criada else 200,
    )
