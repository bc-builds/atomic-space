import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HORA = 3_600_000;

/** Baja las versiones nuevas de Releases por detrás. Se instalan al cerrar la app o al pedirlo, nunca solas a mitad de nada */
export class Actualizador {
  lista = '';   // versión ya bajada, a falta de reiniciar
  constructor(private cambia: () => void) {}

  empezar() {
    if (!app.isPackaged) return;
    const f = join(app.getPath('userData'), 'actualizar.log');
    const apuntar = (x: unknown) => { try { appendFileSync(f, `${new Date().toISOString()} ${x instanceof Error ? x.stack : x}\n`); } catch { /* sin registro se vive */ } };
    try { writeFileSync(f, ''); } catch { /* igual */ }
    autoUpdater.logger = { info: apuntar, warn: apuntar, error: apuntar };
    autoUpdater.on('error', () => {}); // sin internet no pasa nada: se vuelve a mirar luego
    autoUpdater.on('update-downloaded', i => { this.lista = i.version; this.cambia(); });
    const mirar = () => void autoUpdater.checkForUpdates().then(() => HORA, () => HORA / 12)
      .then(espera => { if (!this.lista) setTimeout(mirar, espera); });
    mirar();
  }
  async buscar(): Promise<string> {
    if (!app.isPackaged) return 'Solo se actualiza la app instalada.';
    if (this.lista) return `La ${this.lista} ya está bajada. Reinicia para ponerla.`;
    try {
      const r = await autoUpdater.checkForUpdates();
      return r?.isUpdateAvailable ? `Bajando la ${r.updateInfo.version}. Te aviso cuando esté.` : 'Tienes la última versión.';
    } catch { throw Error('No he podido mirar si hay versión nueva. Revisa tu conexión y prueba otra vez.'); }
  }
  instalar() { if (this.lista) autoUpdater.quitAndInstall(true, true); }
}
