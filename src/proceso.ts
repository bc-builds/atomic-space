// El motor va en su propio proceso: aunque recorra un millón de archivos, la ventana no se atasca
import { lstat, readdir } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { gruposWindows, medirGrupos, type Grupo } from './limpieza';
import { Motor } from './motor';
import { Seguro, type Zonas } from './seguro';
import type { Limpieza } from './tipos';

interface Datos { zonas: Zonas; descargas: string }
const puerto = (process as unknown as { parentPort: { on(e: 'message', f: (m: { data: any }) => void): void; postMessage(x: unknown): void } }).parentPort;
const datos = JSON.parse(process.argv[2]) as Datos;
const motor = new Motor(new Seguro(datos.zonas), datos.zonas.win ? gruposWindows(process.env) : [], datos.descargas, avance => puerto.postMessage({ avance }));

/** Lo que tienes tú en la papelera de esa unidad */
async function papelera() {
  const a = motor.analisis;
  if (!a || !datos.zonas.win) return;
  const g: Grupo = { id: 'papelera', nombre: 'Papelera', que: 'Lo que ya borraste. Al vaciarla no hay vuelta atrás.', marcado: false, aviso: 'No se puede deshacer',
    sitios: [{ base: join(parse(a.raiz).root, '$Recycle.Bin'), rutas: ['*'], solo: '$R' }] }; // lo borrado es $R…; el resto ($I…, desktop.ini) son apuntes de Windows
  const [p] = await medirGrupos([g]);
  a.limpieza = [...a.limpieza.filter(l => l.id !== 'papelera'), p] as Limpieza[];
}

const hacer: Record<string, (x: any) => Promise<unknown>> = {
  async analizar(x) {
    if (!(await lstat(x.raiz)).isDirectory()) throw Error('No encuentro ese disco.');
    await readdir(x.raiz);
    await motor.analizar(x.unidad, x.raiz); await papelera();
    return motor.analisis;
  },
  async repetidos() { await motor.buscarRepetidos(); return motor.analisis; },
  async cancelar() { motor.cancelar(); return null; },
  carpeta: x => motor.carpeta(x.ruta),
  async limpiar(x) { const hecho = await motor.limpiar(x.ids); return { hecho, analisis: motor.analisis }; },
  comprobar: x => motor.comprobar(x.rutas),
  async quitar(x) { motor.quitar(x.rutas); await papelera(); return motor.analisis; },
};

puerto.on('message', ({ data: { n, que, x } }) => {
  Promise.resolve().then(() => hacer[que](x)).then(
    valor => puerto.postMessage({ n, valor }),
    e => { console.error(e); puerto.postMessage({ n, error: e?.code === 'ENOENT' ? 'No encuentro ese disco o esa carpeta.' : String(e?.message ?? e) }); });
});
