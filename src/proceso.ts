// El motor va en su propio proceso: aunque recorra un millón de archivos, la ventana no se atasca
import { lstat, readdir } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { gruposWindows, medirGrupos, type Grupo } from './limpieza';
import { guardar, leer } from './memoria';
import { Motor } from './motor';
import { Seguro, type Zonas } from './seguro';
import type { Limpieza } from './tipos';

interface Datos { zonas: Zonas; descargas: string; memoria: string }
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

// se guarda un poco después de cada cambio: borrar diez cosas seguidas es una sola escritura
let reloj: NodeJS.Timeout | null = null, escribiendo = Promise.resolve();
function apuntar() { if (reloj) clearTimeout(reloj); reloj = setTimeout(() => void escribir(), 3000); }
function escribir() {
  if (!reloj) return escribiendo;
  clearTimeout(reloj); reloj = null;
  const g = motor.guardado();
  return escribiendo = escribiendo.then(() => g ? guardar(datos.memoria, g) : undefined).catch(e => console.error('guardar', e));
}

const hacer: Record<string, (x: any) => Promise<unknown>> = {
  async analizar(x) {
    if (!(await lstat(x.raiz)).isDirectory()) throw Error('No encuentro ese disco.');
    await readdir(x.raiz);
    await motor.analizar(x.unidad, x.raiz, x.total, x.fondo); await papelera();
    apuntar();
    return motor.analisis;
  },
  /** x.unidades: las que hay enchufadas. Devuelve null si de esas no hay nada guardado */
  async recordar(x) {
    await escribir();
    const g = await leer(datos.memoria, x.unidades);
    if (!g) return null;
    motor.recordar(g);
    return motor.analisis;
  },
  async guardar() { await escribir(); return null; },
  tamanos: async x => motor.tamanos(x.rutas),
  async ido(x) { await motor.ido(x.ruta); apuntar(); return motor.analisis; },
  async repetidos() { await motor.buscarRepetidos(); apuntar(); return motor.analisis; },
  async cancelar() { motor.cancelar(); return null; },
  carpeta: x => motor.carpeta(x.ruta),
  async limpiar(x) { const hecho = await motor.limpiar(x.ids); apuntar(); return { hecho, analisis: motor.analisis }; },
  comprobar: x => motor.comprobar(x.rutas),
  async quitar(x) { motor.quitar(x.rutas); await papelera(); apuntar(); return motor.analisis; },
};

puerto.on('message', ({ data: { n, que, x } }) => {
  Promise.resolve().then(() => hacer[que](x)).then(
    valor => puerto.postMessage({ n, valor }),
    e => { console.error(e); puerto.postMessage({ n, error: e?.code === 'ENOENT' ? 'No encuentro ese disco o esa carpeta.' : String(e?.message ?? e) }); });
});
