import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod/mini';

import { useAuth } from '@/auth/contexto';
import { aplicarErrosDaApi } from '@/lib/formularios';
import { Botao } from '@/ui/Botao';
import { Campo } from '@/ui/Campo';

import { ErroGeral, LayoutAuth } from './LayoutAuth';

const esquema = z.object({
  codigo: z.string().check(z.trim(), z.minLength(1, 'Informe o código do convite.')),
  nome: z.string().check(z.trim(), z.maxLength(150)),
  email: z.email('Informe um e-mail válido.'),
  senha: z.string().check(z.minLength(8, 'A senha precisa ter pelo menos 8 caracteres.')),
});
type Dados = z.infer<typeof esquema>;

export function Registro() {
  const { registrar } = useAuth();
  const navegar = useNavigate();
  const [parametros] = useSearchParams();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Dados>({
    resolver: zodResolver(esquema),
    defaultValues: { codigo: parametros.get('codigo') ?? '', nome: '', email: '', senha: '' },
  });

  const enviar = handleSubmit(async (dados) => {
    try {
      await registrar(dados);
      void navegar('/', { replace: true });
    } catch (erro) {
      aplicarErrosDaApi(erro, ['codigo', 'nome', 'email', 'senha'], setError);
    }
  });

  return (
    <LayoutAuth titulo="Criar conta" subtitulo="O cadastro é só por convite.">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <ErroGeral mensagem={errors.root?.servidor?.message} />
        <Campo
          rotulo="Código do convite"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          erro={errors.codigo?.message}
          {...register('codigo')}
        />
        <Campo
          rotulo="Nome (opcional)"
          autoComplete="name"
          erro={errors.nome?.message}
          {...register('nome')}
        />
        <Campo
          rotulo="E-mail"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          inputMode="email"
          erro={errors.email?.message}
          {...register('email')}
        />
        <Campo
          rotulo="Senha"
          type="password"
          autoComplete="new-password"
          dica="Pelo menos 8 caracteres, sem ser só números."
          erro={errors.senha?.message}
          {...register('senha')}
        />
        <Botao type="submit" larguraTotal carregando={isSubmitting} className="mt-2">
          Criar conta
        </Botao>
      </form>
      <p className="text-center text-sm text-secundario">
        Já tem conta?{' '}
        <Link to="/login" className="inline-flex min-h-11 items-center font-semibold text-destaque">
          Entrar
        </Link>
      </p>
    </LayoutAuth>
  );
}
