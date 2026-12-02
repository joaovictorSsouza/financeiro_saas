"""Linha de comando sem Django, para o scripts/restaurar_backup.sh (roda dentro da imagem):

  python -m apps.backup.cli listar            → "chave|bytes|data ISO", do mais novo ao mais velho
  python -m apps.backup.cli baixar CHAVE ARQ  → baixa o objeto (ainda criptografado)

As credenciais vêm das variáveis BACKUP_S3_* (passadas ao container pelo nome).
"""

import sys

from . import retencao
from .armazenamento import Armazenamento, ConfigS3


def main(argv: list[str]) -> int:
    config = ConfigS3.de()
    if config is None:
        print(
            f"Faltam variáveis: {', '.join(ConfigS3.faltando(__import__('os').environ))}",
            file=sys.stderr,
        )
        return 2
    armazenamento = Armazenamento(config)
    if argv[:1] == ["listar"]:
        dumps = [
            o
            for o in armazenamento.listar(retencao.PREFIXO)
            if o.chave.endswith(retencao.SUFIXO_DUMP) and retencao.momento_da_chave(o.chave)
        ]
        dumps.sort(key=lambda o: retencao.momento_da_chave(o.chave), reverse=True)
        for o in dumps:
            print(f"{o.chave}|{o.tamanho}|{retencao.momento_da_chave(o.chave).isoformat()}")
        return 0
    if len(argv) == 3 and argv[0] == "baixar":
        armazenamento.baixar(argv[1], argv[2])
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
