import pytest

from apps.bancos.pluggy.cliente import limpar_cache_api_key

from .dados import FakeCliente


@pytest.fixture(autouse=True)
def _sem_cache_api_key():
    limpar_cache_api_key()
    yield
    limpar_cache_api_key()


@pytest.fixture
def fila(monkeypatch):
    """Registra as tarefas que seriam publicadas no django-q (sem worker nem on_commit).
    Cada item: (nome da função, *args)."""
    publicadas: list[tuple] = []

    def publicar(funcao, *args, **kwargs):
        publicadas.append((funcao.rsplit(".", 1)[-1], *args))

    monkeypatch.setattr("apps.bancos.tarefas._publicar", publicar)
    return publicadas


@pytest.fixture
def fake():
    return FakeCliente()


@pytest.fixture
def cliente_pluggy_fake(monkeypatch, fake):
    """Toda instância de ClientePluggy criada pelos serviços vira o fake."""
    for alvo in (
        "apps.bancos.services.sincronizar.ClientePluggy",
        "apps.bancos.services.conexoes.ClientePluggy",
    ):
        monkeypatch.setattr(alvo, lambda *a, **k: fake)
    return fake
