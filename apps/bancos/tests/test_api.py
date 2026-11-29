import datetime

import pytest
from django.utils import timezone

from apps.bancos.models import ConexaoPluggy, MapeamentoCategoriaPluggy, SincronizacaoLog
from apps.bancos.pluggy import ErroPluggy, NaoEncontrado
from apps.financas.models import ContaFinanceira, Ocorrencia, Transacao
from apps.financas.tests.factories import (
    CategoriaFactory,
    ContaFinanceiraFactory,
    OcorrenciaFactory,
    TransacaoFactory,
)

from .dados import ITEM_ID, item
from .factories import ConexaoPluggyFactory, MapeamentoCategoriaPluggyFactory

pytestmark = pytest.mark.django_db
BASE = "/api/v1/bancos/"
CONEXOES = f"{BASE}conexoes/"
MAPEAMENTOS = f"{BASE}mapeamentos-categoria/"


@pytest.fixture
def liberado(usuario):
    usuario.pode_conectar_banco = True
    usuario.save()
    return usuario


@pytest.mark.parametrize(
    ("metodo", "url"),
    [
        ("post", f"{BASE}connect-token/"),
        ("get", CONEXOES),
        ("post", CONEXOES),
        ("get", MAPEAMENTOS),
    ],
)
def test_exige_autenticacao(api_client, metodo, url):
    assert getattr(api_client, metodo)(url).status_code == 401


# --- Trava pode_conectar_banco -------------------------------------------------------------


def test_connect_token_sem_permissao_403(cliente_autenticado, cliente_pluggy_fake):
    resposta = cliente_autenticado.post(f"{BASE}connect-token/")
    assert resposta.status_code == 403
    assert "não pode conectar bancos" in resposta.json()["detail"]
    assert cliente_pluggy_fake.chamadas == []


def test_vincular_sem_permissao_403(cliente_autenticado, cliente_pluggy_fake, fila):
    resposta = cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID})
    assert resposta.status_code == 403
    assert not ConexaoPluggy.objects.exists()


def test_resto_do_app_funciona_sem_banco(cliente_autenticado):
    assert cliente_autenticado.get(CONEXOES).json()["results"] == []
    assert cliente_autenticado.get("/api/v1/dashboard/resumo/").status_code == 200


def test_me_expoe_a_permissao(cliente_autenticado, liberado):
    assert cliente_autenticado.get("/api/v1/me/").json()["pode_conectar_banco"] is True


# --- Connect token -------------------------------------------------------------------------


def test_connect_token(cliente_autenticado, liberado, cliente_pluggy_fake):
    resposta = cliente_autenticado.post(f"{BASE}connect-token/")
    assert resposta.status_code == 201
    assert resposta.json() == {"connect_token": "connect-token-fake"}
    _, client_user_id, webhook_url = cliente_pluggy_fake.chamadas[-1]
    assert client_user_id == str(liberado.pk)
    assert webhook_url == (
        "https://api.exemplo.com/api/v1/bancos/webhook/"
        "segredo-do-webhook-de-teste-com-tamanho-suficiente/"
    )


def test_connect_token_sem_url_https_nao_manda_webhook(
    cliente_autenticado, liberado, cliente_pluggy_fake, settings
):
    settings.API_URL_PUBLICA = "http://localhost:8000"
    cliente_autenticado.post(f"{BASE}connect-token/")
    assert cliente_pluggy_fake.chamadas[-1][2] is None


def test_connect_token_erro_da_pluggy_502(cliente_autenticado, liberado, monkeypatch):
    def falha(*a, **k):
        raise ErroPluggy("fora do ar", status=503)

    monkeypatch.setattr("apps.bancos.services.conexoes.gerar_connect_token", falha)
    monkeypatch.setattr("apps.bancos.views.conexoes.gerar_connect_token", falha)
    assert cliente_autenticado.post(f"{BASE}connect-token/").status_code == 502


# --- Vincular ------------------------------------------------------------------------------


def test_vincular_cria_conexao_e_enfileira(
    cliente_autenticado, liberado, cliente_pluggy_fake, fila
):
    resposta = cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID})
    assert resposta.status_code == 201
    corpo = resposta.json()
    assert (corpo["pluggy_item_id"], corpo["instituicao"], corpo["status"]) == (
        ITEM_ID,
        "Meu Pluggy",
        "UPDATED",
    )
    assert corpo["contas"] == [] and corpo["ultimo_log"] is None
    conexao = ConexaoPluggy.objects.get()
    assert conexao.usuario == liberado
    assert fila == [("tarefa_sincronizar", str(conexao.pk), "vinculo")]


def test_vincular_de_novo_e_idempotente(cliente_autenticado, liberado, cliente_pluggy_fake, fila):
    cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID})
    resposta = cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID})
    assert resposta.status_code == 200
    assert ConexaoPluggy.objects.count() == 1


def test_item_de_outro_usuario_409(
    cliente_autenticado, liberado, outro_usuario, cliente_pluggy_fake, fila
):
    ConexaoPluggyFactory(usuario=outro_usuario, pluggy_item_id=ITEM_ID)
    resposta = cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID})
    assert resposta.status_code == 409
    assert ConexaoPluggy.objects.get().usuario == outro_usuario
    assert fila == []


def test_item_criado_para_outra_pessoa_409(
    cliente_autenticado, liberado, outro_usuario, cliente_pluggy_fake, fila
):
    cliente_pluggy_fake.item = item(clientUserId=str(outro_usuario.pk))
    assert cliente_autenticado.post(CONEXOES, {"item_id": ITEM_ID}).status_code == 409
    assert not ConexaoPluggy.objects.exists()


def test_item_inexistente_400(cliente_autenticado, liberado, cliente_pluggy_fake, fila):
    cliente_pluggy_fake.erro_item = NaoEncontrado("x", status=404)
    resposta = cliente_autenticado.post(CONEXOES, {"item_id": "nao-existe"})
    assert resposta.status_code == 400
    assert "item_id" in resposta.json()


# --- Listar, detalhar, apagar ------------------------------------------------------------


def test_detalhe_com_contas_e_ultimo_log(cliente_autenticado, usuario):
    conexao = ConexaoPluggyFactory(usuario=usuario)
    ContaFinanceiraFactory(usuario=usuario, conexao_pluggy=conexao, pluggy_account_id="a1")
    agora = timezone.now()
    SincronizacaoLog.objects.create(
        conexao=conexao,
        motivo="manual",
        iniciada_em=agora,
        finalizada_em=agora,
        resultado="sucesso",
    )
    corpo = cliente_autenticado.get(f"{CONEXOES}{conexao.pk}/").json()
    assert len(corpo["contas"]) == 1
    assert corpo["ultimo_log"]["resultado"] == "sucesso"


def test_isolamento_das_conexoes(cliente_autenticado, outro_usuario, cliente_pluggy_fake):
    alheia = ConexaoPluggyFactory(usuario=outro_usuario)
    url = f"{CONEXOES}{alheia.pk}/"
    assert cliente_autenticado.get(CONEXOES).json()["results"] == []
    assert cliente_autenticado.get(url).status_code == 404
    assert cliente_autenticado.delete(url).status_code == 404
    assert cliente_autenticado.post(f"{url}sincronizar/").status_code == 404
    assert ConexaoPluggy.objects.filter(pk=alheia.pk).exists()
    assert cliente_pluggy_fake.itens_apagados == []


def test_apagar_mantem_dados_como_contas_manuais(cliente_autenticado, usuario, cliente_pluggy_fake):
    conexao = ConexaoPluggyFactory(usuario=usuario)
    conta = ContaFinanceiraFactory(usuario=usuario, conexao_pluggy=conexao, pluggy_account_id="a1")
    TransacaoFactory(usuario=usuario, conta=conta, pluggy_transaction_id="t1")
    assert cliente_autenticado.delete(f"{CONEXOES}{conexao.pk}/").status_code == 204
    assert cliente_pluggy_fake.itens_apagados == [conexao.pluggy_item_id]
    conta.refresh_from_db()
    assert conta.manual and conta.conexao_pluggy is None
    assert Transacao.objects.filter(conta=conta).count() == 1
    assert not ConexaoPluggy.objects.exists()


def test_apagar_com_apagar_dados(cliente_autenticado, usuario, cliente_pluggy_fake):
    conexao = ConexaoPluggyFactory(usuario=usuario)
    conta = ContaFinanceiraFactory(usuario=usuario, conexao_pluggy=conexao, pluggy_account_id="a1")
    t = TransacaoFactory(usuario=usuario, conta=conta, pluggy_transaction_id="t1")
    ocorrencia = OcorrenciaFactory(
        recorrencia__usuario=usuario, status=Ocorrencia.Status.PAGA, transacao=t
    )
    manual = ContaFinanceiraFactory(usuario=usuario)
    resposta = cliente_autenticado.delete(f"{CONEXOES}{conexao.pk}/?apagar_dados=true")
    assert resposta.status_code == 204
    assert not ContaFinanceira.objects.filter(pk=conta.pk).exists()
    assert not Transacao.objects.filter(pk=t.pk).exists()
    assert ContaFinanceira.objects.filter(pk=manual.pk).exists()
    ocorrencia.refresh_from_db()
    assert ocorrencia.status == Ocorrencia.Status.PREVISTA


def test_apagar_mesmo_com_erro_na_pluggy(cliente_autenticado, usuario, cliente_pluggy_fake):
    conexao = ConexaoPluggyFactory(usuario=usuario)

    def falha(item_id):
        raise ErroPluggy("fora", status=503)

    cliente_pluggy_fake.apagar_item = falha
    assert cliente_autenticado.delete(f"{CONEXOES}{conexao.pk}/").status_code == 204
    assert not ConexaoPluggy.objects.exists()


# --- Sincronização manual ----------------------------------------------------------------


def test_sincronizar_manual_limite_de_10_minutos(cliente_autenticado, usuario, fila):
    conexao = ConexaoPluggyFactory(usuario=usuario)
    url = f"{CONEXOES}{conexao.pk}/sincronizar/"
    resposta = cliente_autenticado.post(url)
    assert resposta.status_code == 202
    assert resposta.json()["enfileirada"] is True
    segunda = cliente_autenticado.post(url)
    assert segunda.status_code == 429
    assert 0 < int(segunda.headers["Retry-After"]) <= 600
    assert len(fila) == 1

    ConexaoPluggy.objects.filter(pk=conexao.pk).update(
        ultima_sincronizacao_manual_em=timezone.now() - datetime.timedelta(minutes=11),
        sincronizacao_solicitada_em=None,
    )
    assert cliente_autenticado.post(url).status_code == 202
    assert len(fila) == 2


def test_sincronizar_conexao_inativa_409(cliente_autenticado, usuario, fila):
    conexao = ConexaoPluggyFactory(usuario=usuario, ativa=False)
    assert cliente_autenticado.post(f"{CONEXOES}{conexao.pk}/sincronizar/").status_code == 409


# --- Mapeamentos ------------------------------------------------------------------------


def test_mapeamentos_listar_e_trocar(cliente_autenticado, usuario):
    mercado = CategoriaFactory(usuario=usuario, nome="Mercado")
    feira = CategoriaFactory(usuario=usuario, nome="Feira")
    mapeamento = MapeamentoCategoriaPluggyFactory(
        usuario=usuario, categoria_pluggy_id="07010000", categoria=mercado
    )
    conta = ContaFinanceiraFactory(usuario=usuario, pluggy_account_id="a1")
    importada = TransacaoFactory(
        usuario=usuario, conta=conta, categoria=mercado, pluggy_categoria_id="07010000"
    )
    manual = TransacaoFactory(
        usuario=usuario,
        conta=conta,
        categoria=mercado,
        categoria_definida_manualmente=True,
        pluggy_categoria_id="07010000",
    )
    lista = cliente_autenticado.get(MAPEAMENTOS).json()["results"]
    assert [m["categoria_pluggy_id"] for m in lista] == ["07010000"]

    resposta = cliente_autenticado.put(
        f"{MAPEAMENTOS}{mapeamento.pk}/", {"categoria": str(feira.pk)}
    )
    assert resposta.status_code == 200
    assert resposta.json()["padrao"] is False
    assert resposta.json()["transacoes_atualizadas"] == 1
    importada.refresh_from_db()
    manual.refresh_from_db()
    assert importada.categoria == feira
    assert not importada.categoria_definida_manualmente
    assert manual.categoria == mercado  # categoria manual nunca muda


def test_mapeamento_nao_aceita_categoria_alheia(cliente_autenticado, usuario, outro_usuario):
    mapeamento = MapeamentoCategoriaPluggyFactory(usuario=usuario)
    alheia = CategoriaFactory(usuario=outro_usuario)
    resposta = cliente_autenticado.put(
        f"{MAPEAMENTOS}{mapeamento.pk}/", {"categoria": str(alheia.pk)}
    )
    assert resposta.status_code == 400


def test_isolamento_dos_mapeamentos(cliente_autenticado, outro_usuario):
    alheio = MapeamentoCategoriaPluggyFactory(usuario=outro_usuario)
    url = f"{MAPEAMENTOS}{alheio.pk}/"
    assert cliente_autenticado.get(MAPEAMENTOS).json()["results"] == []
    assert cliente_autenticado.get(url).status_code == 404
    assert cliente_autenticado.put(url, {"categoria": None}).status_code == 404
    assert cliente_autenticado.patch(url, {"categoria": None}).status_code == 404
    assert cliente_autenticado.delete(url).status_code in (404, 405)
    assert MapeamentoCategoriaPluggy.objects.filter(pk=alheio.pk).exists()
