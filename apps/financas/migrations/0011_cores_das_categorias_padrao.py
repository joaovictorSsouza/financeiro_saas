"""Leva as cores das categorias padrão para a paleta do design (o app passa a usar a cor
salva) e os ícones que o design desenha diferente. Só muda o que ainda está como o original:
quem já trocou não é afetado."""

from django.db import migrations

# nome: (cor antiga, cor nova)
TROCAS = {
    "Moradia": ("#8D6E63", "#C6F36B"),
    "Alimentação": ("#EF6C00", "#F3C96B"),
    "Mercado": ("#F57C00", "#F3C96B"),
    "Restaurante": ("#FB8C00", "#F3C96B"),
    "Delivery": ("#FFA726", "#F3C96B"),
    "Transporte": ("#1E88E5", "#6BC4F3"),
    "Saúde": ("#E53935", "#FF8A6B"),
    "Lazer": ("#8E24AA", "#B79BFF"),
    "Compras": ("#D81B60", "#F39BCF"),
    "Assinaturas": ("#5E35B1", "#8FA2FF"),
    "Educação": ("#3949AB", "#6BE3C4"),
    "Outros": ("#757575", "#8C97A2"),
    "Salário": ("#43A047", "#C6F36B"),
    "Outras receitas": ("#7CB342", "#8FD36B"),
}


# nome: (ícone antigo, ícone novo), nomes de SF Symbols
ICONES = {
    "Lazer": ("gamecontroller", "face.smiling"),
    "Assinaturas": ("repeat", "tv"),
    "Outras receitas": ("ellipsis.circle", "wallet.pass"),
}


def trocar(apps, schema_editor, de=0, para=1):
    Categoria = apps.get_model("financas", "Categoria")
    for nome, cores in TROCAS.items():
        Categoria.objects.filter(nome=nome, cor__iexact=cores[de]).update(cor=cores[para])
    for nome, icones in ICONES.items():
        Categoria.objects.filter(nome=nome, icone=icones[de]).update(icone=icones[para])


def desfazer(apps, schema_editor):
    trocar(apps, schema_editor, de=1, para=0)


class Migration(migrations.Migration):
    dependencies = [("financas", "0010_ancora_dos_saldos")]

    operations = [migrations.RunPython(trocar, desfazer)]
