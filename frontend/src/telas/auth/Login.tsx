import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod/mini';

import { useAuth } from '@/auth/contexto';
import type { EstadoNavegacaoLogin } from '@/auth/Rotas';
import { aplicarErrosDaApi } from '@/lib/formularios';
import { Botao } from '@/ui/Botao';
import { Campo } from '@/ui/Campo';

import { ErroGeral, LayoutAuth } from './LayoutAuth';

const esquema = z.object({
  email: z.email('Informe um e-mail válido.'),
  senha: z.string().check(z.minLength(1, 'Informe a senha.')),
});
type Dados = z.infer<typeof esquema>;

export function Login() {
  const { entrar } = useAuth();
  const navegar = useNavigate();
  const estado = useLocation().state as EstadoNavegacaoLogin | null;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Dados>({ resolver: zodResolver(esquema), defaultValues: { email: '', senha: '' } });

  const enviar = handleSubmit(async (dados) => {
    try {
      await entrar(dados);
      void navegar(estado?.de ?? '/', { replace: true });
    } catch (erro) {
      aplicarErrosDaApi(erro, ['email', 'senha'], setError);
    }
  });

  return (
    <LayoutAuth titulo="Entrar" subtitulo="Suas finanças, do seu jeito.">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <ErroGeral mensagem={errors.root?.servidor?.message} />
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
          autoComplete="current-password"
          erro={errors.senha?.message}
          {...register('senha')}
        />
        <Botao type="submit" larguraTotal carregando={isSubmitting} className="mt-2">
          Entrar
        </Botao>
      </form>
      <p className="text-center text-sm text-secundario">
        Recebeu um convite?{' '}
        <Link
          to="/registro"
          className="inline-flex min-h-11 items-center font-semibold text-destaque"
        >
          Criar conta
        </Link>
      </p>
    </LayoutAuth>
  );
}
