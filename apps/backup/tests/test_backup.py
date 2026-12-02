import datetime
import logging
import os
from datetime import UTC
from io import StringIO

import pytest
from django.core.management import CommandError, call_command
from django.utils import timezone
from django_q.models import Schedule

from apps.backup import cli, retencao, services
from apps.backup.armazenamento import ConfigS3, Objeto
from apps.backup.despejo import CABECALHO_AGE, mascarar
from apps.backup.models import ExecucaoBackup
from apps.backup.tarefas import NOME_AGENDAMENTO, agendar_backup_diario, tarefa_backup_diario

pytestmark = pytest.mark.django_db

CHAVE_PUBLICA = "age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p"
SEGREDO_S3 = "segredo-s3-de-teste-nao-pode-vazar"
AGORA = datetime.datetime(2026, 12, 1, 6, 0, tzinfo=UTC)


@pytest.fixture
def ligado(settings):
    settings.BACKUP_S3_ENDPOINT = "https://conta.r2.cloudflarestorage.com"
    settings.BACKUP_S3_BUCKET = "financeiro-backups"
    settings.BACKUP_S3_ACCESS_KEY_ID = "chave-de-acesso-de-teste"
    settings.BACKUP_S3_SECRET_ACCESS_KEY = SEGREDO_S3
    settings.BACKUP_S3_REGION = "auto"
    settings.BACKUP_CHAVE_CRIPTOGRAFIA = CHAVE_PUBLICA
    return settings


class S3Falso:
    """Guarda o conteúdo do que foi enviado (para conferir que está criptografado)."""

    def __init__(self, existentes=()):
        self.objetos = dict.fromkeys(existentes, b"")
        self.apagados = []
        self.falhar_envio = False

    def enviar(self, caminho, chave):
        if self.falhar_envio:
            raise ConnectionError("falha de rede")
        with open(caminho, "rb") as arquivo:
            self.objetos[chave] = arquivo.read()

    def listar(self, prefixo):
        return [Objeto(c, len(v), AGORA) for c, v in self.objetos.items() if c.startswith(prefixo)]

    def apagar(self, chaves):
        self.apagados += chaves
        for c in chaves:
            self.objetos.pop(c, None)


def despejo_cifrado(destino_dump, destino_contagens, chave_publica):
    assert chave_publica == CHAVE_PUBLICA
    for destino in (destino_dump, destino_contagens):
        with open(destino, "wb") as arquivo:
            arquivo.write(CABECALHO_AGE + b"\n-> X25519 ...\n" + os.urandom(64))
    return {"financas_transacao": 42, "accounts_usuario": 1}


# --- Configuração -----------------------------------------------------------------------


def test_sem_variaveis_fica_desligado_registra_e_avisa(caplog):
    caplog.set_level(logging.WARNING)
    with pytest.raises(services.BackupDesligado) as erro:
        services.fazer_backup(armazenamento=S3Falso(), despejar=despejo_cifrado)
    assert "BACKUP_S3_ENDPOINT" in str(erro.value)
    assert "BACKUP_CHAVE_CRIPTOGRAFIA" in str(erro.value)
    execucao = ExecucaoBackup.objects.get()
    assert not execucao.sucesso
    assert "desligado" in execucao.erro
    assert "Backup desligado" in caplog.text


def test_a_tarefa_desligada_nao_falha(caplog):
    assert tarefa_backup_diario() == "desligado"


def test_recusa_a_chave_privada_sem_repeti_la(ligado):
    privada = "AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ"
    ligado.BACKUP_CHAVE_CRIPTOGRAFIA = privada
    with pytest.raises(services.BackupInvalido) as erro:
        services.fazer_backup(armazenamento=S3Falso(), despejar=despejo_cifrado)
    assert "PRIVADA" in str(erro.value)
    assert privada not in str(erro.value)
    assert privada not in ExecucaoBackup.objects.get().erro


def test_recusa_chave_que_nao_e_do_age(ligado):
    ligado.BACKUP_CHAVE_CRIPTOGRAFIA = "ssh-rsa AAAA"
    with pytest.raises(services.BackupInvalido):
        services.configuracao()


def test_config_s3_nao_mostra_credenciais():
    config = ConfigS3("https://x", "b", "id", SEGREDO_S3)
    assert SEGREDO_S3 not in repr(config)
    assert ConfigS3.de({"BACKUP_S3_ENDPOINT": "x"}) is None


# --- Backup -----------------------------------------------------------------------------


def test_backup_envia_dump_e_contagens_criptografados(ligado):
    s3 = S3Falso()
    execucao = services.fazer_backup(armazenamento=s3, despejar=despejo_cifrado, agora=AGORA)
    assert sorted(s3.objetos) == [
        "diario/financeiro-2026-12-01T060000Z.contagens.json.age",
        "diario/financeiro-2026-12-01T060000Z.sql.gz.age",
    ]
    assert all(v.startswith(CABECALHO_AGE) for v in s3.objetos.values())
    assert execucao.sucesso
    assert execucao.chave == "diario/financeiro-2026-12-01T060000Z.sql.gz.age"
    assert execucao.tamanho_bytes > 0
    assert execucao.origem == "agendada"


def test_nunca_envia_dump_sem_criptografia(ligado):
    def despejo_em_texto(destino_dump, destino_contagens, chave):
        for destino in (destino_dump, destino_contagens):
            with open(destino, "wb") as arquivo:
                arquivo.write(b"\x1f\x8b gzip com INSERT INTO ... sem age")
        return {}

    s3 = S3Falso()
    with pytest.raises(services.BackupInvalido):
        services.fazer_backup(armazenamento=s3, despejar=despejo_em_texto, agora=AGORA)
    assert s3.objetos == {}
    execucao = ExecucaoBackup.objects.get()
    assert not execucao.sucesso
    assert "não está criptografado" in execucao.erro


def test_falha_no_envio_fica_registrada_sem_segredos(ligado, caplog):
    s3 = S3Falso()
    s3.falhar_envio = True
    with pytest.raises(ConnectionError):
        services.fazer_backup(armazenamento=s3, despejar=despejo_cifrado, agora=AGORA)
    execucao = ExecucaoBackup.objects.get()
    assert not execucao.sucesso
    assert execucao.erro.startswith("ConnectionError")
    assert SEGREDO_S3 not in execucao.erro
    assert SEGREDO_S3 not in caplog.text


def test_a_retencao_roda_depois_do_envio(ligado):
    antigos = []
    for dia in range(1, 41):  # 40 dias de outubro e novembro
        momento = datetime.datetime(2026, 10, 1, 6, 0, tzinfo=UTC) + datetime.timedelta(days=dia)
        dump, contagens = retencao.chaves_do_backup(momento)
        antigos += [dump, contagens]
    s3 = S3Falso([*antigos, "outra-pasta/nao-mexer.txt", "diario/arquivo-qualquer.txt"])
    execucao = services.fazer_backup(armazenamento=s3, despejar=despejo_cifrado, agora=AGORA)
    restantes = {retencao.momento_da_chave(c) for c in s3.objetos if retencao.momento_da_chave(c)}
    assert len(restantes) == 30 + 1  # 30 diários (com o novo) + o primeiro de outubro
    assert "outra-pasta/nao-mexer.txt" in s3.objetos
    assert "diario/arquivo-qualquer.txt" in s3.objetos
    assert execucao.apagados == 10


def test_comando_fazer_backup(ligado, monkeypatch):
    monkeypatch.setattr(services, "_despejo_padrao", despejo_cifrado)
    s3 = S3Falso()
    monkeypatch.setattr(services, "Armazenamento", lambda config: s3)
    saida = StringIO()
    call_command("fazer_backup", stdout=saida)
    assert "Backup enviado: diario/financeiro-" in saida.getvalue()
    assert ExecucaoBackup.objects.get().origem == "manual"


def test_comando_fazer_backup_desligado():
    with pytest.raises(CommandError, match="Backup desligado"):
        call_command("fazer_backup")


def test_comando_listar_backups(ligado, monkeypatch):
    chaves = [
        retencao.chaves_do_backup(datetime.datetime(2026, 11, d, 6, tzinfo=UTC))[0]
        for d in (1, 2, 3)
    ]
    s3 = S3Falso(chaves)
    monkeypatch.setattr(
        "apps.backup.management.commands.listar_backups.Armazenamento", lambda config: s3
    )
    saida = StringIO()
    call_command("listar_backups", stdout=saida)
    linhas = saida.getvalue().splitlines()
    assert "3 backup(s) no bucket." in linhas
    assert any("01/11/2026 03:00" in linha and "(mensal)" in linha for linha in linhas)
    assert not any("02/11/2026" in linha and "(mensal)" in linha for linha in linhas)


def test_mascarar_tira_senha_host_e_usuario():
    ambiente = {"PGPASSWORD": "s3nha", "PGHOST": "db.exemplo.com", "PGUSER": "postgres.ref"}
    texto = 'connection to "db.exemplo.com" failed for user "postgres.ref" (s3nha)'
    assert (
        mascarar(texto, ambiente) == 'connection to "<host>" failed for user "<usuario>" (<senha>)'
    )


# --- Retenção ---------------------------------------------------------------------------


def _chave(ano, mes, dia, hora=6):
    return retencao.chaves_do_backup(datetime.datetime(ano, mes, dia, hora, tzinfo=UTC))[0]


def test_nomes_com_data_e_hora():
    dump, contagens = retencao.chaves_do_backup(
        datetime.datetime(2026, 12, 1, 3, 0, tzinfo=timezone.get_current_timezone())
    )
    assert dump == "diario/financeiro-2026-12-01T060000Z.sql.gz.age"
    assert retencao.chave_das_contagens(dump) == contagens
    assert retencao.momento_da_chave(dump) == datetime.datetime(2026, 12, 1, 6, tzinfo=UTC)
    assert retencao.momento_da_chave("diario/outro.txt") is None


def test_retencao_30_diarios_e_o_primeiro_de_cada_mes_por_12_meses():
    agora = datetime.datetime(2026, 12, 15, 6, tzinfo=UTC)
    chaves = []
    data = datetime.date(2025, 6, 1)
    while data <= agora.date():  # um backup por dia de jun/2025 a 15/12/2026
        chaves.append(_chave(data.year, data.month, data.day))
        data += datetime.timedelta(days=1)
    apagar = set(retencao.chaves_para_apagar(chaves, agora))
    mantidas = [c for c in chaves if c not in apagar]
    momentos = sorted(retencao.momento_da_chave(c) for c in mantidas)
    diarios = momentos[-30:]
    assert diarios[0].date() == datetime.date(2026, 11, 16)
    mensais = [m for m in momentos if m not in diarios]
    # Dia 1 de jan a nov de 2026 (dezembro já está nos diários); de jun a dez de 2025 saem.
    assert [m.date() for m in mensais] == [datetime.date(2026, m, 1) for m in range(1, 12)]
    assert _chave(2026, 12, 1) in mantidas


def test_retencao_mensal_e_o_primeiro_existente_do_mes():
    agora = datetime.datetime(2026, 12, 1, 6, tzinfo=UTC)
    chaves = [_chave(2026, 3, 5), _chave(2026, 3, 9)] + [_chave(2026, 11, d) for d in range(1, 31)]
    # 30 diários (novembro) + o de 05/03 como mensal; o de 09/03 não é o primeiro de março.
    assert retencao.chaves_para_apagar(chaves, agora) == [_chave(2026, 3, 9)]
    # Com o de 01/12, o de 01/11 sai dos diários, mas fica como o mensal de novembro.
    chaves.append(_chave(2026, 12, 1))
    assert retencao.chaves_para_apagar(chaves, agora) == [_chave(2026, 3, 9)]


# --- Alerta e agendamento ---------------------------------------------------------------


def test_alerta_sem_backup_recente():
    agora = timezone.now()
    assert services.alertas_do_backup(agora)[0]["mensagem"] == (
        "Nenhum backup do banco foi feito com sucesso ainda."
    )
    ok = ExecucaoBackup.objects.create(sucesso=True)
    assert services.alertas_do_backup(agora) == []
    ExecucaoBackup.objects.filter(pk=ok.pk).update(criado_em=agora - datetime.timedelta(hours=37))
    ExecucaoBackup.objects.create(sucesso=False, erro="ConnectionError: falha de rede")
    alerta = services.alertas_do_backup(agora)
    assert alerta[0]["tipo"] == "backup_atrasado"
    assert alerta[0]["mensagem"] == (
        "O último backup do banco com sucesso foi há 37 h. Última tentativa: ConnectionError"
    )


def test_alerta_so_para_superusuario(usuario, hoje):
    from apps.dashboard import services as dashboard

    mes = hoje.replace(day=1)
    assert not [
        a for a in dashboard.resumo(usuario, mes)["alertas"] if a["tipo"] == "backup_atrasado"
    ]
    usuario.is_superuser = True
    usuario.save()
    tipos = [a["tipo"] for a in dashboard.resumo(usuario, mes)["alertas"]]
    assert "backup_atrasado" in tipos


def test_agendamento_diario_as_3h():
    agendamento = Schedule.objects.get(name=NOME_AGENDAMENTO)  # criado pela migration
    assert agendamento.func == "apps.backup.tarefas.tarefa_backup_diario"
    assert timezone.localtime(agendamento.next_run).hour == 3
    _, criado = agendar_backup_diario()
    assert not criado
    assert Schedule.objects.filter(name=NOME_AGENDAMENTO).count() == 1


# --- CLI da restauração -----------------------------------------------------------------


def test_cli_lista_do_mais_novo_ao_mais_velho(monkeypatch, capsys):
    chaves = [_chave(2026, 11, 1), _chave(2026, 11, 3), _chave(2026, 11, 2)]
    s3 = S3Falso(chaves + [retencao.chave_das_contagens(c) for c in chaves])
    monkeypatch.setattr(cli, "Armazenamento", lambda config: s3)
    for nome, valor in (
        ("BACKUP_S3_ENDPOINT", "http://minio:9000"),
        ("BACKUP_S3_BUCKET", "b"),
        ("BACKUP_S3_ACCESS_KEY_ID", "id"),
        ("BACKUP_S3_SECRET_ACCESS_KEY", SEGREDO_S3),
    ):
        monkeypatch.setenv(nome, valor)
    assert cli.main(["listar"]) == 0
    linhas = capsys.readouterr().out.splitlines()
    assert [linha.split("|")[0] for linha in linhas] == [chaves[1], chaves[2], chaves[0]]


def test_cli_sem_variaveis(monkeypatch, capsys):
    monkeypatch.delenv("BACKUP_S3_ENDPOINT", raising=False)
    assert cli.main(["listar"]) == 2
    assert "BACKUP_S3_ENDPOINT" in capsys.readouterr().err
