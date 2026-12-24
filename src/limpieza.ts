import { lstat, readdir, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fechaDe, listar } from './listar';
import type { Hecho, Limpieza } from './tipos';

const DIA = 86_400_000;
export interface Grupo { id: string; nombre: string; que: string; marcado: boolean; aviso?: string; dias?: number;
  sitios: { base: string | undefined; rutas: string[]; proceso?: string; solo?: string; programa?: string }[] } // rutas: con * por carpeta

const CHROMIUM = ['Cache', 'Code Cache', 'GPUCache'];
const perfiles = (r: string) => CHROMIUM.map(c => `${r}/*/${c}`);

/** Solo cosas que se vuelven a crear solas. Nada de historial, contraseñas ni sesiones */
export function gruposWindows(env: NodeJS.ProcessEnv): Grupo[] {
  const L = env.LOCALAPPDATA, R = env.APPDATA;
  const local = (rutas: string[], proceso?: string, programa?: string) => ({ base: L, rutas, proceso, programa });
  const roaming = (rutas: string[], proceso?: string, programa?: string) => ({ base: R, rutas, proceso, programa });
  return [
    { id: 'temporales', nombre: 'Temporales', que: 'Restos que dejan los programas. Solo los de hace más de una semana.', marcado: true, dias: 7, sitios: [local(['Temp'])] },
    { id: 'navegadores', nombre: 'Caché del navegador', que: 'Copias de webs ya vistas. No toca contraseñas, historial ni sesiones.', marcado: true, aviso: 'Con el navegador cerrado', sitios: [
      local(perfiles('Google/Chrome/User Data'), 'chrome.exe', 'Chrome'),
      local(perfiles('Microsoft/Edge/User Data'), 'msedge.exe', 'Edge'),
      local(perfiles('BraveSoftware/Brave-Browser/User Data'), 'brave.exe', 'Brave'),
      local(perfiles('Vivaldi/User Data'), 'vivaldi.exe', 'Vivaldi'),
      local(['Mozilla/Firefox/Profiles/*/cache2'], 'firefox.exe', 'Firefox'),
      local(['Opera Software/Opera Stable/Cache', 'Opera Software/Opera GX Stable/Cache', ...perfiles('Opera Software/Opera Stable'), ...perfiles('Opera Software/Opera GX Stable')], 'opera.exe', 'Opera'),
    ] },
    { id: 'charlas', nombre: 'Caché de apps', que: 'Imágenes y vídeos ya vistos en Discord, Slack o VS Code.', marcado: true, aviso: 'Con la app cerrada', sitios: [
      roaming(CHROMIUM.map(c => 'discord/' + c), 'discord.exe', 'Discord'),
      roaming(CHROMIUM.map(c => 'Slack/' + c), 'slack.exe', 'Slack'),
      roaming(CHROMIUM.map(c => 'Code/' + c), 'code.exe', 'VS Code'),
    ] },
    { id: 'errores', nombre: 'Informes de fallos', que: 'Lo que guarda Windows cuando un programa se cierra solo.', marcado: true, sitios: [
      local(['CrashDumps', 'Microsoft/Windows/WER/ReportArchive', 'Microsoft/Windows/WER/ReportQueue'])] },
    { id: 'sombreadores', nombre: 'Sombreadores de juegos', que: 'Se vuelven a crear solos, pero los juegos irán a tirones la primera vez.', marcado: false, sitios: [
      local(['D3DSCache', 'NVIDIA/DXCache', 'NVIDIA/GLCache', 'AMD/DxCache', 'AMD/DxcCache'])] },
    { id: 'programar', nombre: 'Caché de programar', que: 'Paquetes ya bajados de npm, pip y Yarn. Habrá que bajarlos otra vez.', marcado: false, sitios: [
      local(['npm-cache/_cacache', 'pip/Cache', 'Yarn/Cache'])] },
  ];
}

const esCarpeta = async (r: string) => { const s = await lstat(r).catch(() => null); return !!s && s.isDirectory() && !s.isSymbolicLink(); };

/** Carpetas de verdad que casan con la ruta. No sigue enlaces en ningún tramo */
export async function expandir(base: string, ruta: string): Promise<string[]> {
  let van = await esCarpeta(base) ? [base] : [];
  for (const tramo of ruta.split('/')) {
    const sig: string[] = [];
    for (const v of van) {
      const nombres = tramo === '*' ? (await readdir(v).catch(() => [])) : [tramo];
      for (const n of nombres) if (await esCarpeta(join(v, n))) sig.push(join(v, n));
    }
    van = sig;
  }
  return van;
}

async function medir(ruta: string): Promise<{ bytes: number; n: number; fecha: number }> {
  const s = await lstat(ruta).catch(() => null);
  if (!s) return { bytes: 0, n: 0, fecha: 0 };
  const r = { bytes: s.isFile() ? s.size : 0, n: s.isFile() ? 1 : 0, fecha: fechaDe(s) };
  const cola = s.isDirectory() ? [ruta] : [];
  while (cola.length) {
    const c = cola.pop()!;
    for (const h of await listar(c).catch(() => [])) {
      r.fecha = Math.max(r.fecha, h.fecha);
      if (h.clase === 'carpeta') cola.push(join(c, h.nombre));
      else if (h.clase === 'archivo') { r.bytes += h.bytes; r.n++; }
    }
  }
  return r;
}

export const abiertos = () => new Promise<Set<string>>(si => {
  if (process.platform !== 'win32') return si(new Set());
  execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe'), ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 8e6 }, (e, t) =>
    si(new Set(e ? [] : t.split('\n').map(l => l.split('"')[1]?.toLowerCase()).filter(Boolean))));
});

async function piezas(g: Grupo, ahora: number) {
  const salida: { ruta: string; bytes: number; n: number; proceso?: string; programa?: string }[] = [], vistas = new Set<string>();
  for (const s of g.sitios) if (s.base) for (const r of s.rutas) for (const carpeta of await expandir(s.base, r)) {
    for (const h of await readdir(carpeta).catch(() => [])) {
      if (s.solo && !h.startsWith(s.solo)) continue;
      const ruta = join(carpeta, h);
      if (vistas.has(ruta)) continue;
      vistas.add(ruta);
      const m = await medir(ruta);
      // una carpeta entra entera o no entra: si algo de dentro es reciente, aún se usa
      if (g.dias && ahora - m.fecha < g.dias * DIA) continue;
      salida.push({ ruta, bytes: m.bytes, n: m.n, proceso: s.proceso, programa: s.programa });
    }
  }
  return salida;
}

export async function medirGrupos(gs: Grupo[], ahora = Date.now()): Promise<Limpieza[]> {
  const l: Limpieza[] = [];
  for (const g of gs) {
    const p = await piezas(g, ahora);
    l.push({ id: g.id, nombre: g.nombre, que: g.que, marcado: g.marcado, aviso: g.aviso, bytes: p.reduce((a, x) => a + x.bytes, 0), n: p.reduce((a, x) => a + x.n, 0) });
  }
  return l;
}

export async function limpiarGrupos(gs: Grupo[], ahora = Date.now(), enMarcha = abiertos): Promise<Hecho> {
  const h: Hecho = { n: 0, bytes: 0, fallos: [] };
  const usando = await enMarcha(), avisados = new Set<string>();
  for (const g of gs) {
    let enUso = 0;
    for (const p of await piezas(g, ahora)) {
      if (p.proceso && usando.has(p.proceso)) {
        if (!avisados.has(p.proceso)) { avisados.add(p.proceso); h.fallos.push({ nombre: p.programa!, porque: 'Está abierto. Ciérralo y repite' }); }
        continue;
      }
      let queda = { bytes: 0, n: 0 };
      try { await rm(p.ruta, { recursive: true, force: true }); } catch { queda = await medir(p.ruta); enUso++; }
      h.bytes += p.bytes - queda.bytes; h.n += p.n - queda.n;
    }
    if (enUso) h.fallos.push({ nombre: g.nombre, porque: `${enUso} en uso: se quedan` });
  }
  return h;
}
