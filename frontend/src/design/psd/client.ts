/** Runs the PSD worker for one file at a time; closing it afterwards gives its memory back. */
import type { Built, Choice, Inspection, Reply, Request } from './messages';

function ask<T>(request: Request, take: (reply: Reply) => T | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./psd.worker.ts', import.meta.url), { type: 'module' });
    const fail = (message: string) => { worker.terminate(); reject(new Error(message)); };
    worker.onmessage = (e: MessageEvent<Reply>) => {
      if ('error' in e.data) { fail(e.data.error); return; }
      const result = take(e.data);
      worker.terminate();
      if (result) resolve(result);
    };
    worker.onerror = () => fail('This PSD could not be read. It may be too large for this computer.');
    worker.postMessage(request);
  });
}
export const inspectPsd = (file: File): Promise<Inspection> => ask({ type: 'inspect', file }, (r) => ('inspection' in r ? r.inspection : undefined));
export const buildPsd = (file: File, choice: Choice): Promise<Built> => ask({ type: 'build', file, choice }, (r) => ('built' in r ? r.built : undefined));
