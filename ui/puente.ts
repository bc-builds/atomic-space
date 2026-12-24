import type { Avance, Peticiones } from '../src/tipos';
import { demo } from './demo';

type Pedir = <K extends keyof Peticiones>(que: K, ...x: Peticiones[K][0] extends undefined ? [] : [Peticiones[K][0]]) => Promise<Peticiones[K][1]>;
export interface Puente { pedir: Pedir; alAvanzar(f: (a: Avance) => void): void; alCambiar(f: () => void): void }
interface Nativo { pedir(n: number, que: string, x: string): void }
declare const window: Window & {
  Atomic?: { pedir(q: string, x?: unknown): Promise<{ valor?: any; error?: string }>; alAvanzar: Puente['alAvanzar']; alCambiar: Puente['alCambiar'] };
  Nativo?: Nativo; responder(n: number, r: { valor?: any; error?: string }): void; avanzar(a: Avance): void; cambiar(): void };

const sacar = (r: { valor?: any; error?: string }) => { if (r.error) throw Error(r.error); return r.valor; };

/** El mismo mando para Electron, para el WebView de Android y para la demo */
export function puente(): Puente {
  if (location.hash !== '#demo' && window.Atomic) {
    const a = window.Atomic;
    return { pedir: (async (q: string, x?: unknown) => sacar(await a.pedir(q, x))) as Pedir, alAvanzar: a.alAvanzar, alCambiar: a.alCambiar };
  }
  if (window.Nativo) {
    const espera = new Map<number, (r: { valor?: any; error?: string }) => void>(), nativo = window.Nativo;
    let n = 0;
    window.responder = (i, r) => { espera.get(i)?.(r); espera.delete(i); };
    return {
      pedir: ((q: string, x?: unknown) => new Promise<any>(si => { espera.set(++n, si); nativo.pedir(n, q, JSON.stringify(x ?? {})); }).then(sacar)) as Pedir,
      alAvanzar: f => { window.avanzar = f; }, alCambiar: f => { window.cambiar = f; },
    };
  }
  return demo(/android|movil/i.test(location.hash) || matchMedia('(max-width: 600px)').matches);
}
