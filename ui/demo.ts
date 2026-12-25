import type { Analisis, AppMovil, Archivo, Avance, EnPapelera, Estado, Hecho, Hijo, Tipo } from '../src/tipos';
import type { Puente } from './puente';

const GB = 1024 ** 3, MB = 1024 ** 2, DIA = 86_400_000;

/** Datos inventados: para enseñar la app y para trabajar en la interfaz sin tocar ningún disco */
export function demo(movil: boolean): Puente {
  const s = movil ? '/' : '\\', casa = movil ? '/storage/emulated/0' : 'C:\\Users\\tú', bajadas = casa + s + (movil ? 'Download' : 'Downloads');
  const total = movil ? 128e9 : 476 * GB;
  let libre = movil ? 9.4e9 : 38.6 * GB, avanzar: (a: Avance) => void = () => {}, turno = 0;
  const f = (donde: string, nombre: string, bytes: number, dias: number, tipo: Tipo): Archivo => ({ ruta: `${casa}${s}${donde.replaceAll('/', s)}${s}${nombre}`, nombre, bytes, fecha: Date.now() - dias * DIA, tipo, descarga: (casa + s + donde.replaceAll('/', s)).startsWith(bajadas) });
  const D = movil ? 'Download' : 'Downloads', V = movil ? 'DCIM/Camera' : 'Videos', k = movil ? .25 : 1;
  const lista: Archivo[] = [
    f(V, 'boda-prima-4K.mp4', 18.4 * GB * k, 512, 'videos'), f(D, 'ubuntu-24.04-desktop.iso', 5.9 * GB * k, 388, 'paquetes'), f(V, 'verano 2024.mov', 9.7 * GB * k, 870, 'videos'),
    f(V, 'partida-grabada-0312.mp4', 7.2 * GB * k, 287, 'videos'), f(D, 'proyecto-final.zip', 3.1 * GB * k, 210, 'paquetes'), f(D, 'proyecto-final (1).zip', 3.1 * GB * k, 209, 'paquetes'),
    f(D, 'pelicula.mkv', 4.4 * GB * k, 431, 'videos'), f(movil ? 'Pictures' : 'Pictures', 'camara-raw.psd', 1.8 * GB * k, 96, 'fotos'), f(D, 'setup-editor.exe', 940 * MB * k, 620, 'paquetes'),
    f(V, 'clip-tejado.mp4', 860 * MB * k, 44, 'videos'), f(D, 'clip-tejado (1).mp4', 860 * MB * k, 43, 'videos'), f('Music', 'sesion-completa.flac', 610 * MB * k, 700, 'musica'),
    f('Documents', 'apuntes-escaneados.pdf', 412 * MB * k, 180, 'documentos'), f(D, 'apuntes-escaneados.pdf', 412 * MB * k, 178, 'documentos'), f('Pictures', 'panoramica.tif', 380 * MB * k, 300, 'fotos'),
    f('Music', 'maqueta-04.wav', 240 * MB * k, 33, 'musica'), f(D, 'fuentes.7z', 185 * MB * k, 812, 'paquetes'), f('Documents', 'memoria.docx', 64 * MB * k, 12, 'documentos'),
  ].sort((a, b) => b.bytes - a.bytes);
  const inicial = (): Analisis => ({ unidad: movil ? 'interno' : 'C:', raiz: movil ? casa : 'C:\\', cuando: Date.now(), n: movil ? 48_212 : 612_480, sinLeer: movil ? 0 : 14, repetidos: null, archivos: lista.slice(),
    tipos: movil ? { videos: { bytes: 31e9, n: 412 }, fotos: { bytes: 22e9, n: 9120 }, musica: { bytes: 4e9, n: 640 }, documentos: { bytes: 1.6e9, n: 510 }, paquetes: { bytes: 3.4e9, n: 61 }, apps: { bytes: 34e9, n: 96 }, otros: { bytes: 3e9, n: 30_000 } }
      : { videos: { bytes: 118 * GB, n: 940 }, fotos: { bytes: 46 * GB, n: 21_300 }, musica: { bytes: 14 * GB, n: 2100 }, documentos: { bytes: 8 * GB, n: 6400 }, paquetes: { bytes: 31 * GB, n: 310 }, apps: { bytes: 171 * GB, n: 560_000 }, otros: { bytes: 12 * GB, n: 21_000 } },
    limpieza: movil ? [
      { id: 'miniaturas', nombre: 'Miniaturas', que: 'Copias pequeñas de tus fotos. Se vuelven a crear solas.', bytes: 1.1e9, n: 8400, marcado: true },
      { id: 'estados', nombre: 'Estados de WhatsApp', que: 'Estados de otros que ya has visto. No toca tus chats.', bytes: 640e6, n: 210, marcado: true },
      { id: 'restos', nombre: 'Restos', que: 'Descargas a medias y temporales de hace más de una semana.', bytes: 380e6, n: 17, marcado: true },
    ] : [
      { id: 'temporales', nombre: 'Temporales', que: 'Restos que dejan los programas. Solo los de hace más de una semana.', bytes: 6.2 * GB, n: 11_204, marcado: true },
      { id: 'navegadores', nombre: 'Caché del navegador', que: 'Copias de webs ya vistas. No toca contraseñas, historial ni sesiones.', bytes: 3.4 * GB, n: 24_810, marcado: true, aviso: 'Con el navegador cerrado' },
      { id: 'charlas', nombre: 'Caché de apps', que: 'Imágenes y vídeos ya vistos en Discord, Slack o VS Code.', bytes: 1.3 * GB, n: 5120, marcado: true, aviso: 'Con la app cerrada' },
      { id: 'errores', nombre: 'Informes de fallos', que: 'Lo que guarda Windows cuando un programa se cierra solo.', bytes: 420 * MB, n: 38, marcado: true },
      { id: 'sombreadores', nombre: 'Sombreadores de juegos', que: 'Se vuelven a crear solos, pero los juegos irán a tirones la primera vez.', bytes: 2.8 * GB, n: 940, marcado: false },
      { id: 'programar', nombre: 'Caché de programar', que: 'Paquetes ya bajados de npm, pip y Yarn. Habrá que bajarlos otra vez.', bytes: 4.1 * GB, n: 38_000, marcado: false },
      { id: 'papelera', nombre: 'Papelera', que: 'Lo que ya borraste. Al vaciarla no hay vuelta atrás.', bytes: 7.7 * GB, n: 212, marcado: false, aviso: 'No se puede deshacer' },
    ] });
  let a: Analisis | null = /vacio/.test(location.hash) ? null : inicial();
  let papelera: EnPapelera[] = movil ? [{ id: '1', nombre: 'captura-larga.mp4', de: casa + '/DCIM', bytes: 740e6, cuando: Date.now() - 3 * DIA }] : [];
  let apps: AppMovil[] = movil ? [['Genshin Impact', 21.4e9, .2e9, 190], ['Instagram', 2.9e9, 1.4e9, 0], ['TikTok', 2.6e9, 1.9e9, 1], ['Spotify', 2.2e9, .9e9, 0], ['CapCut', 1.7e9, .6e9, 74], ['Google Maps', 1.1e9, .3e9, 9], ['Duolingo', .6e9, .1e9, 240]]
    .map(([nombre, bytes, cache, d]) => ({ nombre: nombre as string, paquete: String(nombre).toLowerCase().replaceAll(' ', '.'), bytes: bytes as number, cache: cache as number, usada: Date.now() - (d as number) * DIA })) : ([['Cyberpunk 2077', 71 * GB, 'CD PROJEKT RED · Instalado en mar 2025'], ['Adobe Premiere Pro', 9.4 * GB, 'Adobe · Instalado en ene 2024'], ['Steam', 2.1 * GB, 'Valve · Instalado en sept 2023'], ['Visual Studio Code', 412 * MB, 'Microsoft · Instalado en nov 2025'], ['VLC media player', 188 * MB, 'VideoLAN'], ['Microsoft Visual C++ 2022 Redistributable (x64)', 21 * MB, 'Microsoft', 'Otros programas pueden necesitarlo'], ['Impresora de la oficina', 0, 'HP']] as [string, number, string, string?][])
    .map(([nombre, bytes, detalle, aviso]) => ({ nombre, paquete: nombre, bytes, cache: 0, usada: 0, detalle, aviso }));
  const pausa = (ms: number) => new Promise(si => setTimeout(si, ms));
  const pasos = async (fase: Avance['fase'], n: number, f: (p: number) => Partial<Avance>) => { const t = ++turno; for (let i = 1; i <= n; i++) { await pausa(70); if (t !== turno) return false; avanzar({ fase, n: 0, bytes: 0, donde: '', p: i / n, ...f(i / n) }); } return true; };
  const hecho = (bytes: number, n: number): Hecho => ({ n, bytes, fallos: [] });

  const arbol: Record<string, [string, number, string?][]> = movil
    ? { [casa]: [['DCIM', 38e9, 'Es una carpeta del móvil'], ['Download', 9.6e9, 'Es una carpeta del móvil'], ['Android', 6.1e9, 'Es del sistema'], ['Pictures', 5.2e9, 'Es una carpeta del móvil'], ['Music', 4e9, 'Es una carpeta del móvil'], ['Movies', 2.4e9, 'Es una carpeta del móvil'], ['Documents', 1.4e9, 'Es una carpeta del móvil'], ['Telegram', 1.1e9]] }
    : { 'C:\\': [['Users', 226 * GB, 'Es tu carpeta de usuario'], ['Program Files', 74 * GB, 'Es de un programa: desinstálalo'], ['SteamLibrary', 61 * GB], ['Program Files (x86)', 19 * GB, 'Es de un programa: desinstálalo'], ['ProgramData', 9 * GB, 'Es de un programa: desinstálalo'], ['Grabaciones', 7 * GB], ['pagefile.sys', 4 * GB, 'Es del sistema']],
        'C:\\Users': [['tú', 226 * GB, 'Es tu carpeta de usuario']],
        [casa]: [['Videos', 96 * GB, 'Es una carpeta de Windows'], ['Pictures', 44 * GB, 'Es una carpeta de Windows'], ['Downloads', 33 * GB, 'Es una carpeta de Windows'], ['AppData', 24 * GB, 'Es de un programa: desinstálalo'], ['Music', 14 * GB, 'Es una carpeta de Windows'], ['Documents', 8 * GB, 'Es una carpeta de Windows'], ['proyectos', 7 * GB]] };
  const hijos = (ruta: string): Hijo[] => {
    const base = ruta.endsWith(s) ? ruta : ruta + s;
    const l: Hijo[] = (arbol[ruta] ?? []).map(([nombre, bytes, fijo]) => ({ nombre, bytes, fijo: fijo ?? '', ruta: base + nombre, dir: !/\.\w{3}$/.test(nombre) }));
    if (!arbol[ruta]) for (const x of a?.archivos ?? []) if (x.ruta.startsWith(base)) {
      const resto = x.ruta.slice(base.length), dir = resto.includes(s), nombre = resto.split(s)[0], ya = l.find(h => h.nombre === nombre);
      if (ya) ya.bytes += x.bytes; else l.push({ nombre, bytes: x.bytes, dir, ruta: base + nombre, fijo: '' });
    }
    return l.sort((p, q) => q.bytes - p.bytes);
  };

  const hacer: Record<string, (x: any) => Promise<unknown>> = {
    async estado(): Promise<Estado> {
      return { plataforma: movil ? 'android' : 'pc', demo: true, version: '0.1', novedad: '', analisis: a, repasando: false, permiso: true, permisoApps: true, apps, papelera,
        unidades: movil ? [{ id: 'interno', nombre: 'Este móvil', total, libre }] : [{ id: 'C:', nombre: 'Windows', total, libre }, { id: 'D:', nombre: 'Datos', total: 931 * GB, libre: 402 * GB }] };
    },
    async analizar({ unidad }) {
      const fin = inicial();
      const bien = await pasos('analizar', 40, p => ({ n: Math.round(fin.n * p), bytes: (total - libre) * p, donde: lista[Math.floor(p * 17)].ruta, tipos: Object.fromEntries(Object.entries(fin.tipos).map(([t, x]) => [t, { bytes: x.bytes * p, n: Math.round(x.n * p) }])) as Analisis['tipos'] }));
      if (bien) a = { ...fin, unidad };
    },
    async buscarVersion() { await pausa(500); return 'Tienes la última versión: la 0.1.'; },
    async cancelar() { turno++; },
    async repetidos() {
      if (!a || !await pasos('repetidos', 22, p => ({ donde: lista[Math.floor(p * 17)].ruta }))) return;
      const g = new Map<number, Archivo[]>();
      for (const x of a.archivos) g.set(x.bytes, [...g.get(x.bytes) ?? [], x]);
      a.repetidos = [...g.values()].filter(l => l.length > 1).map(l => ({ bytes: l[0].bytes, copias: l.sort((p, q) => +p.descarga - +q.descarga || p.fecha - q.fecha) }));
    },
    async carpeta({ ruta }) {
      const h = hijos(ruta), corte = ruta.lastIndexOf(s);
      return { ruta, padre: ruta === a!.raiz ? null : movil ? ruta.slice(0, corte) : ruta.slice(0, corte) === 'C:' ? 'C:\\' : ruta.slice(0, corte), bytes: h.reduce((n, x) => n + x.bytes, 0), fijo: ruta === a!.raiz ? 'Es el disco entero' : '', hijos: h, mas: 0 };
    },
    async limpiar({ ids }) {
      const l = a!.limpieza.filter(x => ids.includes(x.id)), b = l.reduce((n, x) => n + x.bytes, 0), n = l.reduce((m, x) => m + x.n, 0);
      a!.limpieza = a!.limpieza.map(x => ids.includes(x.id) ? { ...x, bytes: 0, n: 0 } : x); libre += b;
      const de = a!.tipos[movil ? 'fotos' : 'apps']; de.bytes = Math.max(0, de.bytes - b);
      return hecho(b, n);
    },
    async borrar({ rutas }) {
      const ido = (r: string) => rutas.some((x: string) => r === x || r.startsWith(x + s)), l = a!.archivos.filter(x => ido(x.ruta)), b = l.reduce((n, x) => n + x.bytes, 0);
      a!.archivos = a!.archivos.filter(x => !ido(x.ruta));
      for (const x of l) a!.tipos[x.tipo].bytes -= x.bytes;
      a!.repetidos = a!.repetidos?.map(g => ({ ...g, copias: g.copias.filter(c => !ido(c.ruta)) })).filter(g => g.copias.length > 1) ?? null;
      papelera = [...l.map((x, i) => ({ id: `${Date.now()}${i}`, nombre: x.nombre, de: x.ruta.slice(0, x.ruta.lastIndexOf(s)), bytes: x.bytes, cuando: Date.now() })), ...papelera];
      const p = a!.limpieza.find(x => x.id === 'papelera'); if (p) { p.bytes += b; p.n += l.length; }
      return hecho(b, l.length);
    },
    async restaurar({ ids }) { const l = papelera.filter(x => ids.includes(x.id)); papelera = papelera.filter(x => !ids.includes(x.id)); return hecho(l.reduce((n, x) => n + x.bytes, 0), l.length); },
    async vaciar() {
      const p = a?.limpieza.find(x => x.id === 'papelera'), b = p ? p.bytes : papelera.reduce((n, x) => n + x.bytes, 0), n = p ? p.n : papelera.length;
      if (p) { p.bytes = 0; p.n = 0; } papelera = []; libre += b; return hecho(b, n);
    },
    async desinstalar({ paquete }) { const x = apps.find(y => y.paquete === paquete); if (x) { libre += x.bytes; if (a) a.tipos.apps.bytes -= x.bytes; } apps = apps.filter(y => y !== x); },
  };
  return { pedir: (async (q: string, x: unknown) => structuredClone(await hacer[q]?.(x) ?? null)) as Puente['pedir'], alAvanzar: g => { avanzar = g; }, alCambiar: () => {} };
}
