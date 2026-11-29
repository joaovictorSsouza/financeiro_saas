from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

app_name = "bancos"

router = SimpleRouter()
router.register("bancos/conexoes", views.ConexaoViewSet, basename="conexao")
router.register(
    "bancos/mapeamentos-categoria", views.MapeamentoCategoriaViewSet, basename="mapeamento"
)

urlpatterns = [
    path("bancos/connect-token/", views.ConnectTokenView.as_view(), name="connect-token"),
    path("bancos/webhook/<str:segredo>/", views.WebhookView.as_view(), name="webhook"),
    *router.urls,
]
