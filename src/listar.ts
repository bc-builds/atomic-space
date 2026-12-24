import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface Entrada { nombre: string; clase: 'archivo' | 'carpeta' | 'enlace'; bytes: number; fecha: number; nube: boolean } // nube: está en OneDrive, aquí no ocupa y abrirlo lo bajaría

const ENLACES = [0xA000000C, 0xA0000003]; // enlace simbólico y unión
const CARPETA = 0x10, REENVIO = 0x400, EN_LA_NUBE = 0x1000 | 0x40000 | 0x400000;
const momento = (b: Buffer, i: number) => (b.readUInt32LE(i + 4) * 4294967296 + b.readUInt32LE(i)) / 10000 - 11644473600000;

/** Windows da tamaño y fecha al listar la carpeta. Lo lento es esperar al disco: por eso va fuera del hilo y se pueden
 *  pedir muchas a la vez. Medido en frío, en un minuto: 20.000 archivos de una en una, 85.000 con readdir y lstat, 149.000 así con 64 */
let windows: ((ruta: string) => Promise<Entrada[]>) | null = null;
function preparar() {
  const k = (require('koffi') as typeof import('koffi')).load('kernel32.dll');
  const primero = k.func('intptr_t __stdcall FindFirstFileExW(str16 r, int nivel, _Out_ uint8_t *d, int que, void *f, uint32_t m)');
  const otro = k.func('int __stdcall FindNextFileW(intptr_t h, _Out_ uint8_t *d)'), cerrar = k.func('int __stdcall FindClose(intptr_t h)');
  return async (ruta: string) => {
    const d = Buffer.alloc(592);
    const h = await new Promise<number | bigint>((si, no) => primero.async('\\\\?\\' + join(ruta, '*'), 1, d, 0, null, 2, (e: unknown, x: number | bigint) => e ? no(e) : si(x)));
    if (Number(h) === -1) throw Error('No se puede leer');
    const l: Entrada[] = [];
    try {
      do {
        let fin = 44;
        while (fin < 564 && d.readUInt16LE(fin)) fin += 2;
        const nombre = d.toString('utf16le', 44, fin), a = d.readUInt32LE(0);
        if (nombre === '.' || nombre === '..') continue;
        const clase = a & REENVIO && ENLACES.includes(d.readUInt32LE(36)) ? 'enlace' : a & CARPETA ? 'carpeta' : 'archivo';
        l.push({ nombre, clase, bytes: clase === 'archivo' ? d.readUInt32LE(28) * 4294967296 + d.readUInt32LE(32) : 0, fecha: Math.max(momento(d, 4), momento(d, 20)), nube: clase === 'archivo' && !!(a & EN_LA_NUBE) });
      } while (otro(h, d));
    } finally { cerrar(h); }
    return l;
  };
}

export async function listar(ruta: string): Promise<Entrada[]> {
  if (process.platform === 'win32') return (windows ??= preparar())(ruta);
  const l = await Promise.all((await readdir(ruta)).map(async (nombre): Promise<Entrada | null> => {
    const s = await lstat(join(ruta, nombre)).catch(() => null);
    if (!s || !(s.isFile() || s.isDirectory() || s.isSymbolicLink())) return null;
    return { nombre, clase: s.isSymbolicLink() ? 'enlace' : s.isDirectory() ? 'carpeta' : 'archivo', bytes: s.isFile() ? s.size : 0, fecha: fechaDe(s), nube: false };
  }));
  return l.filter(x => x !== null);
}
export const fechaDe = (s: { mtimeMs: number; birthtimeMs: number }) => Math.max(s.mtimeMs, s.birthtimeMs);
/** Las dos maneras de leer la fecha redondean distinto en la última cifra */
export const mismaFecha = (a: number, b: number) => Math.abs(a - b) < .01;
