"""Página de teste do Pluggy Connect (fora do /api; sessão do admin)."""

from django.urls import path

from . import pagina

app_name = "bancos_pagina"

urlpatterns = [
    path("conectar/", pagina.conectar, name="conectar"),
    path("conectar/token/", pagina.token, name="token"),
    path("conectar/vincular/", pagina.vincular, name="vincular"),
]
