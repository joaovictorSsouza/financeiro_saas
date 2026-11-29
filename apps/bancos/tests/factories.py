import factory

from apps.accounts.tests.factories import UsuarioFactory
from apps.bancos.models import ConexaoPluggy, MapeamentoCategoriaPluggy

from .dados import ITEM_ID


class ConexaoPluggyFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = ConexaoPluggy

    usuario = factory.SubFactory(UsuarioFactory, pode_conectar_banco=True)
    pluggy_item_id = factory.Sequence(lambda n: ITEM_ID if n == 0 else f"item-{n:04d}")
    instituicao = "Meu Pluggy"
    status = "UPDATED"


class MapeamentoCategoriaPluggyFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = MapeamentoCategoriaPluggy

    usuario = factory.SubFactory(UsuarioFactory)
    categoria_pluggy_id = factory.Sequence(lambda n: f"{90000000 + n}")
    categoria_pluggy_nome = factory.Sequence(lambda n: f"Categoria Pluggy {n}")
