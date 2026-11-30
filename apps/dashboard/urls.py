from django.urls import path

from . import views

app_name = "dashboard"

urlpatterns = [
    path("dashboard/resumo/", views.ResumoView.as_view(), name="resumo"),
    path("dashboard/evolucao/", views.EvolucaoView.as_view(), name="evolucao"),
    path("dashboard/fim-do-mes/", views.FimDoMesView.as_view(), name="fim-do-mes"),
    path("dashboard/orcamentos/", views.OrcamentosView.as_view(), name="orcamentos"),
    path("dashboard/analises/", views.AnalisesView.as_view(), name="analises"),
]
