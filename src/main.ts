import { app, BrowserWindow, ipcMain, Menu, net, shell, utilityProcess, type UtilityProcess } from 'electron';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { Actualizador } from './actualizar';
import { powershell, raizDe, unidades } from './discos';
import { instalados, lanzar, pesar, sigue, type Programa } from './programas';
import type { Analisis, AppMovil, Estado, Hecho, Unidad } from './tipos';

const demo = process.argv.includes('--demo'), casa = homedir(), win = process.platform === 'win32';
let ventana: BrowserWindow | null = null;
const HORA = 3_600_000, datos = join(process.env.LOCALAPPDATA ?? app.getPath('userData'), 'Atomic Space');
const pausa = (ms: number) => new Promise(si => setTimeout(si, ms));

app.setAppUserModelId('app.atomicspace');
if (!app.requestSingleInstanceLock()) app.quit();
app.on('window-all-closed', () => {}); // de salir se encarga el cierre de la ventana
app.on('second-instance', () => { ventana?.restore(); ventana?.focus(); });

/** Habla con el proceso del motor. Si se cae, se levanta otro con la siguiente petición */
class Enlace {
  private p: UtilityProcess | null = null;
  private n = 0;
  private espera = new Map<number, { si: (x: any) => void; no: (e: Error) => void }>();
  /** Que lo último quede escrito antes de cerrar, pero sin colgar el cierre */
  async guardar() { if (this.p) await Promise.race([this.pedir('guardar').catch(() => {}), pausa(5000)]); }
  pedir<T>(que: string, x: unknown = {}): Promise<T> {
    if (!this.p) {
      const fija = (n: Parameters<typeof app.getPath>[0]) => { try { return app.getPath(n); } catch { return ''; } };
      const fijas = (['desktop', 'documents', 'downloads', 'music', 'pictures', 'videos'] as const).map(fija);
      if (app.isPackaged) fijas.push(process.execPath);
      const p = this.p = utilityProcess.fork(join(__dirname, 'proceso.js'),
        [JSON.stringify({ zonas: { win, casa, windir: process.env.SystemRoot ?? 'C:\\Windows', fijas }, descargas: fija('downloads'), memoria: join(datos, 'analisis') })],
        { serviceName: 'Atomic Space: motor', env: { ...process.env, UV_THREADPOOL_SIZE: '64' } });
      p.on('message', m => {
        if (m.avance) { ventana?.webContents.send('avance', m.avance); return; }
        const e = this.espera.get(m.n);
        this.espera.delete(m.n);
        if (m.error) e?.no(Error(m.error)); else e?.si(m.valor);
      });
      p.on('exit', () => { this.p = null; analisis = null; for (const e of this.espera.values()) e.no(Error('El análisis se ha cortado. Prueba otra vez.')); this.espera.clear(); });
    }
    return new Promise<T>((si, no) => { this.espera.set(++this.n, { si, no }); this.p!.postMessage({ n: this.n, que, x }); });
  }
}
const motor = new Enlace();
let analisis: Analisis | null = null;
const cambia = () => ventana?.webContents.send('cambia');
const actualizador = new Actualizador(app.getVersion(), datos, u => net.fetch(u, { cache: 'no-cache' }), cambia);
const seActualiza = win && app.isPackaged;

// ---- el análisis de la última vez ----
let repasando = false, alAbrir: Promise<void> | null = null;
async function repasar(u: Unidad) {
  repasando = true;
  try { analisis = await motor.pedir('analizar', { unidad: u.id, raiz: raizDe(u.id, casa), total: u.total, fondo: true }); await pesos(); } catch (e) { console.error('repasar', e); }
  repasando = false;
  cambia();
}
/** Enseña lo guardado y, si ya tiene un rato, lo rehace por detrás */
async function recordar(l: Unidad[]) {
  const g = await motor.pedir<Analisis | null>('recordar', { unidades: l.map(({ id, total }) => ({ id, total })) }).catch(() => null);
  if (!g) return;
  analisis = g;
  await pesos();
  if (Date.now() - g.cuando > HORA) void repasar(l.find(u => u.id === g.unidad)!);
}

// ---- programas ----
let programas: Programa[] = [], apps: AppMovil[] = [];
const mirando = new Set<string>();
async function pesos() { apps = pesar(programas, programas.length && analisis ? await motor.pedir('tamanos', { rutas: programas.map(p => p.sitio).filter(Boolean) }) : {}); }
/** Los desinstaladores no avisan al acabar, y muchos siguen desde otro proceso: se mira si el programa sigue apuntado en Windows */
async function vigilar(p: Programa) {
  if (mirando.has(p.id)) return;
  mirando.add(p.id);
  for (let i = 0; i < 300 && mirando.has(p.id); i++) {
    await pausa(3000);
    if (await sigue(p.id)) continue;
    programas = programas.filter(x => x.id !== p.id);
    await pausa(3000); // a veces la carpeta se va un poco después
    if (p.sitio && analisis) analisis = await motor.pedir<Analisis>('ido', { ruta: p.sitio }).catch(() => analisis);
    await pesos();
    cambia();
    break;
  }
  mirando.delete(p.id);
}

const hacer: Record<string, (x: any) => Promise<unknown>> = {
  async estado(): Promise<Estado> {
    const l = await unidades(casa);
    await (alAbrir ??= recordar(l));
    return { plataforma: 'pc', demo, version: app.getVersion(), novedad: actualizador.lista, unidades: l, analisis, repasando,
      permiso: true, permisoApps: true, apps, papelera: [] };
  },
  async analizar({ unidad }: { unidad: string }) {
    const u = (await unidades(casa)).find(x => x.id === unidad);
    if (!u) throw Error('No encuentro ese disco.');
    analisis = await motor.pedir('analizar', { unidad, raiz: raizDe(unidad, casa), total: u.total });
    await pesos();
    return null;
  },
  async recordar({ unidad }: { unidad: string }) { if (analisis?.unidad !== unidad) await recordar((await unidades(casa)).filter(u => u.id === unidad)); return null; },
  async programas() { if (win) { programas = await instalados(); await pesos(); } return null; },
  async desinstalar({ paquete }: { paquete: string }) {
    const p = programas.find(x => x.id === paquete);
    if (!p) throw Error('Ese programa ya no está en la lista.');
    await lanzar(p.orden);
    void vigilar(p);
    return null;
  },
  cancelar: () => motor.pedir('cancelar'),
  async repetidos() { analisis = await motor.pedir('repetidos'); return null; },
  carpeta: x => motor.pedir('carpeta', { ruta: String(x.ruta) }),
  async limpiar(x) {
    const r = await motor.pedir<{ hecho: Hecho; analisis: Analisis }>('limpiar', { ids: x.ids });
    analisis = r.analisis;
    return r.hecho;
  },
  async borrar({ rutas }: { rutas: string[] }): Promise<Hecho> {
    const { vale, fallos } = await motor.pedir<{ vale: { ruta: string; bytes: number }[]; fallos: Hecho['fallos'] }>('comprobar', { rutas });
    const h: Hecho = { n: 0, bytes: 0, fallos }, idos: string[] = [];
    for (const v of vale) {
      // siempre a la papelera: si no cabe o el disco no tiene, falla y el archivo se queda donde está
      try { await shell.trashItem(v.ruta); h.n++; h.bytes += v.bytes; idos.push(v.ruta); }
      catch { h.fallos.push({ nombre: basename(v.ruta), porque: 'Está en uso o no cabe en la papelera' }); }
      ventana?.webContents.send('avance', { fase: 'borrar', n: h.n, bytes: h.bytes, donde: v.ruta, p: (h.n + h.fallos.length) / (vale.length + fallos.length) });
    }
    if (idos.length) analisis = await motor.pedir('quitar', { rutas: idos });
    return h;
  },
  async mostrar({ ruta }: { ruta: string }) { shell.showItemInFolder(String(ruta)); return null; },
  async papelera() { if (win) execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), ['shell:RecycleBinFolder']); return null; },
  async vaciar(): Promise<Hecho> {
    const letra = analisis?.unidad;
    if (!win || !letra || !/^[A-Z]:$/.test(letra)) throw Error('Solo se puede vaciar en Windows.');
    const antes = analisis!.limpieza.find(l => l.id === 'papelera');
    await powershell(`Clear-RecycleBin -DriveLetter ${letra[0]} -Force -ErrorAction SilentlyContinue`).catch(() => {});
    analisis = await motor.pedir('quitar', { rutas: [] });
    const queda = analisis!.limpieza.find(l => l.id === 'papelera');
    return { n: (antes?.n ?? 0) - (queda?.n ?? 0), bytes: (antes?.bytes ?? 0) - (queda?.bytes ?? 0), fallos: queda?.n ? [{ nombre: 'Papelera', porque: `Quedan ${queda.n} archivos` }] : [] };
  },
  async buscarVersion() { return seActualiza ? actualizador.buscar() : 'Solo se actualiza la app instalada.'; },
  async actualizar() {
    await motor.guardar();
    if (!await actualizador.instalar(true)) throw Error('No se ha podido actualizar. Prueba a buscar la actualización otra vez.');
    app.quit();
    return null;
  },
};

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  ipcMain.handle('pedir', async (ev, que: string, x: unknown) => {
    if (ev.sender !== ventana?.webContents || !Object.hasOwn(hacer, que)) return { error: 'No sé hacer eso.' };
    try { return { valor: await hacer[que](x) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  });
  ventana = new BrowserWindow({ width: 1240, height: 860, minWidth: 820, minHeight: 560, backgroundColor: '#000000', title: 'Atomic Space',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ededed', height: 32 }, icon: join(__dirname, 'ui/icono.png'),
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  ventana.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ventana.webContents.on('will-navigate', e => e.preventDefault());
  void ventana.loadFile(join(__dirname, 'ui/index.html'), demo ? { hash: 'demo' } : {});
  ventana.on('closed', () => { ventana = null; void motor.guardar().then(() => actualizador.instalar(false)).finally(() => app.quit()); }); // si hay versión bajada, se pone al cerrar
  if (seActualiza) actualizador.empezar();
});
