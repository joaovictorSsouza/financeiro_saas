/**
 * O jsdom não implementa showModal()/close() do <dialog>. Simula os navegadores: close()
 * dispara o evento "close" depois, numa tarefa à parte (é assim que o bug do painel aninhado
 * aparece). Devolve as promessas desses eventos, para o teste esperar por elas.
 */
export function simularDialogoNativo(): Promise<void>[] {
  const eventos: Promise<void>[] = [];
  const prototipo = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  Object.defineProperty(prototipo, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(prototipo, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
      eventos.push(
        new Promise((resolver) =>
          setTimeout(() => {
            this.dispatchEvent(new Event('close'));
            resolver();
          }, 0),
        ),
      );
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(prototipo, 'showModal');
    Reflect.deleteProperty(prototipo, 'close');
  });
  return eventos;
}
