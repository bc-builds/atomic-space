import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Unidad } from './tipos';

export const SISTEMA = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
export const powershell = (orden: string, env: Record<string, string> = {}, timeout = 120_000) => new Promise<string>((si, no) =>
  execFile(join(SISTEMA, 'WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', orden], { windowsHide: true, timeout, maxBuffer: 32e6, env: { ...process.env, ...env } }, (e, t) => e ? no(e) : si(t)));

let letras: { id: string; nombre: string }[] | null = null;
/** Discos de este PC y los que haya enchufados. Los de red no: allí no hay papelera */
export async function unidades(casa: string): Promise<Unidad[]> {
  if (process.platform === 'win32') letras ??= await powershell("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 or DriveType=3' | ForEach-Object { $_.DeviceID + '|' + $_.VolumeName }")
    .then(t => t.split(/\r?\n/).filter(l => /^[A-Z]:\|/.test(l)).map(l => ({ id: l.slice(0, 2), nombre: l.slice(3).trim() || 'Disco' })))
    .catch(() => null);
  const l = process.platform === 'win32' ? letras ?? [{ id: 'C:', nombre: 'Disco' }] : [{ id: '/', nombre: 'Disco' }];
  const salida: Unidad[] = [];
  for (const u of l) {
    const s = await statfs(raizDe(u.id, casa)).catch(() => null);
    if (s?.blocks) salida.push({ ...u, total: s.blocks * s.bsize, libre: s.bavail * s.bsize });
  }
  return salida;
}
export const raizDe = (id: string, casa: string) => process.platform === 'win32' ? id + '\\' : casa;
