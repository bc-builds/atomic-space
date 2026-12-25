import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { powershell, SISTEMA } from './discos';
import type { AppMovil } from './tipos';

/** Lo que cada programa apunta en el registro para salir en «Aplicaciones instaladas» */
export interface Apunte { id: string; nombre: string; editor: string; kb: number; sitio: string; fecha: string; orden: string; msi: number; oculto: number; padre: string; fijo: number; tipo: string }
export interface Programa { id: string; nombre: string; editor: string; fecha: string; estimado: number; sitio: string; orden: Orden; aviso: string }
export interface Orden { archivo: string; args: string }
type Env = Record<string, string | undefined>;

const RAMAS = ['HKLM:\\SOFTWARE', 'HKLM:\\SOFTWARE\\WOW6432Node', 'HKCU:\\SOFTWARE'].map(r => `'${r}\\Microsoft\\Windows\\CurrentVersion\\Uninstall'`).join(',');
const LEER = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $l=@(foreach($b in ${RAMAS}){ Get-ChildItem -LiteralPath $b -ErrorAction SilentlyContinue | ForEach-Object { $k=$_; if($k.GetValue('DisplayName')){ `
  + `[pscustomobject]@{id=$k.Name; nombre=[string]$k.GetValue('DisplayName'); editor=[string]$k.GetValue('Publisher'); kb=[long]($k.GetValue('EstimatedSize') -as [long]); sitio=[string]$k.GetValue('InstallLocation'); fecha=[string]$k.GetValue('InstallDate'); `
  + `orden=[string]$k.GetValue('UninstallString'); msi=[int]($k.GetValue('WindowsInstaller') -as [int]); oculto=[int]($k.GetValue('SystemComponent') -as [int]); padre=[string]$k.GetValue('ParentKeyName'); fijo=[int]($k.GetValue('NoRemove') -as [int]); tipo=[string]$k.GetValue('ReleaseType')} } } }); ConvertTo-Json -Compress -InputObject $l`;

const NOSOTROS = '{76243e21-80be-4d78-9f77-31fe48bfa05d}';
const COMPARTIDO = /visual c\+\+|redistributable|\.net\b|webview2|runtime|\bdriver|controlador|directx|windows sdk/i;
const GUID = /\{[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\}$/i;
const abrir = (t: string, env: Env) => t.replace(/%([^%]+)%/g, (todo, n: string) => Object.entries(env).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1] ?? todo);

/** Separa el programa de sus argumentos. Muchos se apuntan sin comillas aunque la ruta lleve espacios */
export function ordenDe(a: Pick<Apunte, 'id' | 'orden' | 'msi'>, env: Env): Orden | null {
  const guid = GUID.exec(a.id)?.[0], msi = 'msiexec.exe';
  if (a.msi && guid) return { archivo: msi, args: `/X${guid}` };
  const t = abrir(a.orden.trim(), env), m = /^"([^"]+)"\s*(.*)$/s.exec(t) ?? /^(.+?\.(?:exe|com|cmd|bat))(?:\s+(.*))?$/is.exec(t);
  if (!m) return null;
  const archivo = m[1].trim(), args = (m[2] ?? '').trim();
  // /I es «instalar o reparar»: para quitar hay que pedir /X
  return win32.basename(archivo).toLowerCase().replace(/\.exe$/, '') === 'msiexec' ? { archivo: msi, args: args.replace(/\/i(?=\s*\{)/i, '/X') } : { archivo, args };
}

const norma = (r: string) => win32.resolve(r).toLowerCase();
const dentro = (r: string, de: string) => r.startsWith(de + '\\');
/** Lo que se puede quitar. `sitio` solo si esa carpeta es de verdad de ese programa y de nadie más */
export function elegir(l: Apunte[], env: Env): Programa[] {
  const comunes = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, env.LOCALAPPDATA, env.APPDATA, env.USERPROFILE, env.SystemRoot, env.LOCALAPPDATA && env.LOCALAPPDATA + '\\Programs', env.ProgramFiles && env.ProgramFiles + '\\Common Files']
    .filter(x => !!x).map(x => norma(x!));
  const vistos = new Set<string>(), salida: Programa[] = [];
  for (const a of l) {
    const id = a.id.toLowerCase();
    if (a.oculto || a.padre || a.fijo || /update|hotfix/i.test(a.tipo) || id.includes(NOSOTROS)) continue;
    const orden = ordenDe(a, env), clave = `${a.nombre}|${orden?.archivo}|${orden?.args}`.toLowerCase();
    if (!orden || vistos.has(clave)) continue;
    vistos.add(clave);
    const crudo = abrir(a.sitio.trim().replace(/^"|"$/g, ''), env), s = /^[a-z]:[\\/]./i.test(crudo) ? norma(crudo) : '';
    const vale = s && !comunes.some(c => c === s || dentro(c, s)) && !dentro(s, norma(env.SystemRoot ?? 'C:\\Windows'));
    salida.push({ id: a.id, nombre: a.nombre.trim(), editor: a.editor.trim(), fecha: a.fecha, estimado: Math.max(0, a.kb) * 1024, sitio: vale ? s : '', orden, aviso: COMPARTIDO.test(a.nombre) ? 'Otros programas pueden necesitarlo' : '' });
  }
  const veces = new Map<string, number>();
  for (const p of salida) veces.set(p.sitio, (veces.get(p.sitio) ?? 0) + 1);
  for (const p of salida) if (veces.get(p.sitio)! > 1) p.sitio = '';
  return salida;
}

/** Lo que ocupa cada uno: su carpeta si está analizada, sin lo de otros programas que vivan dentro (los juegos dentro de Steam); si no, lo que él mismo dice */
export function pesar(l: Programa[], carpetas: Record<string, number>): AppMovil[] {
  return l.map(p => {
    let b = carpetas[p.sitio] ?? 0;
    if (b) for (const o of l) if (o.sitio && dentro(o.sitio, p.sitio) && !l.some(x => x.sitio && dentro(x.sitio, p.sitio) && dentro(o.sitio, x.sitio))) b -= carpetas[o.sitio] ?? 0;
    const f = /^(\d{4})(\d\d)\d\d$/.exec(p.fecha), cuando = f && +f[2] >= 1 && +f[2] <= 12 ? 'Instalado en ' + new Date(+f[1], +f[2] - 1).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }) : '';
    return { paquete: p.id, nombre: p.nombre, bytes: b > 0 ? b : p.estimado, cache: 0, usada: 0, detalle: [p.editor, cuando].filter(Boolean).join(' · '), aviso: p.aviso };
  }).sort((a, b) => b.bytes - a.bytes || a.nombre.localeCompare(b.nombre));
}

export const instalados = async () => elegir(JSON.parse(await powershell(LEER) || '[]') as Apunte[], process.env);

/** Abre su propio desinstalador. Si pide permisos de administrador, Windows pregunta como siempre */
export async function lanzar({ archivo, args }: Orden) {
  // los que van sin ruta (msiexec, rundll32) son los de Windows, no cualquiera que se llame igual
  const f = win32.isAbsolute(archivo) ? archivo : join(SISTEMA, win32.basename(archivo));
  if (!existsSync(f)) throw Error('Su desinstalador ya no está en el disco. Quítalo desde la Configuración de Windows.');
  // van por variables de entorno para que nada de lo que diga el registro se ejecute como orden
  await powershell("$ErrorActionPreference='Stop'; if($env:ATOMIC_ARGS){Start-Process -FilePath $env:ATOMIC_ARCHIVO -ArgumentList $env:ATOMIC_ARGS}else{Start-Process -FilePath $env:ATOMIC_ARCHIVO}",
    { ATOMIC_ARCHIVO: f, ATOMIC_ARGS: args }, 600_000).catch(() => { throw Error('No se ha abierto el desinstalador. Si Windows te ha pedido permiso, hay que decir que sí.'); });
}
export const sigue = (id: string) => new Promise<boolean>(si => execFile(join(SISTEMA, 'reg.exe'), ['query', id, '/v', 'DisplayName'], { windowsHide: true }, e => si(e?.code !== 1)));
