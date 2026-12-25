import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { Analisis, Archivo } from './tipos';

/** Un análisis entero en el disco, uno por unidad. Solo sale de aquí si lo borras o desinstalas la app */
export interface Guardado { v: 1; total: number; analisis: Analisis; carpetas: [string, number][]; candidatos: Archivo[] }
const COLA = '.json.gz', nombre = (unidad: string) => (unidad.replace(/\W/g, '') || 'raiz') + COLA;

export async function guardar(donde: string, g: Guardado) {
  await mkdir(donde, { recursive: true });
  const f = join(donde, nombre(g.analisis.unidad));
  await writeFile(f + '.medio', await promisify(gzip)(JSON.stringify(g), { level: 1 }));
  await rename(f + '.medio', f); // si se corta a medias, queda el de antes
}
/** El más reciente de esas unidades, o null. El tamaño del disco distingue dos USB que comparten letra */
export async function leer(donde: string, unidades: { id: string; total: number }[]): Promise<Guardado | null> {
  const hay = await readdir(donde).catch(() => [] as string[]), l: { f: string; u: typeof unidades[number]; t: number }[] = [];
  for (const u of unidades) if (hay.includes(nombre(u.id))) { const f = join(donde, nombre(u.id)); l.push({ f, u, t: (await stat(f)).mtimeMs }); }
  for (const { f, u } of l.sort((a, b) => b.t - a.t)) try {
    const g = JSON.parse((await promisify(gunzip)(await readFile(f))).toString()) as Guardado;
    if (g.v === 1 && g.total === u.total && g.analisis.unidad === u.id) return g;
  } catch (e) { console.error('memoria', f, e); }
  return null;
}
