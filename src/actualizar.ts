import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { appendFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const HORA = 3_600_000, INTENTOS = 2; // si una versión no se deja instalar sola, se queda el botón
const PUBLICADAS = 'https://api.github.com/repos/bc-builds/atomic-space/releases?per_page=30';

export interface Nueva { version: string; url: string; sha256: string }
interface Publicada { tag_name: string; draft?: boolean; assets?: { name: string; digest?: string | null; browser_download_url: string }[] }

const mayor = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
/** La más nueva que tenga instalador con su suma publicada, o null si ya la tienes */
export function elegir(lista: Publicada[], mia: string): Nueva | null {
  let mejor: Nueva | null = null;
  for (const v of lista) {
    const exe = v.assets?.find(a => a.name.endsWith('.exe')), version = /^v(\d+(?:\.\d+)*)$/.exec(v.tag_name)?.[1];
    if (!version || v.draft || !exe?.digest?.startsWith('sha256:') || !mayor(version, mejor?.version ?? mia)) continue;
    mejor = { version, url: exe.browser_download_url, sha256: exe.digest.slice(7) };
  }
  return mejor;
}
async function suma(f: string) {
  const h = createHash('sha256');
  for await (const t of createReadStream(f)) h.update(t as Buffer);
  return h.digest('hex');
}

/** Baja las versiones nuevas por detrás, comprueba que son las publicadas y las pone al cerrar la app o al pedirlo */
export class Actualizador {
  lista = '';   // versión ya bajada, a falta de reiniciar
  private exe = ''; private nueva: Nueva | null = null; private bajando: Promise<void> | null = null; private lanzada = false;
  constructor(private mia: string, private carpeta: string, private pedir: (url: string) => Promise<Response>, private cambia: () => void) {}

  private apuntar(x: unknown) { try { mkdirSync(this.carpeta, { recursive: true }); appendFileSync(join(this.carpeta, 'registro.txt'), `${new Date().toISOString()} ${x instanceof Error ? x.stack : x}\n`); } catch { /* sin registro se vive */ } }

  empezar() {
    const mirar = () => void this.mirar().then(n => n && this.bajar(n)).then(() => HORA, e => { this.apuntar(e); return HORA / 12; }).then(ms => setTimeout(mirar, ms));
    mirar();
  }
  private async mirar() {
    const r = await this.pedir(process.env.ATOMIC_SPACE_VERSIONES || PUBLICADAS);
    if (!r.ok) throw Error(`GitHub contesta ${r.status}`);
    return elegir(await r.json() as Publicada[], this.mia);
  }
  private bajar(n: Nueva) {
    if (this.lista === n.version) return Promise.resolve();
    return this.bajando ??= this.traer(n).finally(() => { this.bajando = null; });
  }
  private async traer(n: Nueva) {
    const exe = join(this.carpeta, 'bajada', `Atomic-Space-Instalador-${n.version}.exe`), medio = exe + '.medio';
    if (!existsSync(exe) || await suma(exe) !== n.sha256) {
      rmSync(join(this.carpeta, 'bajada'), { recursive: true, force: true });
      mkdirSync(join(this.carpeta, 'bajada'), { recursive: true });
      const r = await this.pedir(n.url);
      if (!r.ok || !r.body) throw Error(`No baja: ${r.status}`);
      await pipeline(Readable.fromWeb(r.body as never), createWriteStream(medio));
      if (await suma(medio) !== n.sha256) { rmSync(medio); throw Error('El instalador bajado no es el publicado'); }
      renameSync(medio, exe);
    }
    this.exe = exe; this.nueva = n; this.lista = n.version;
    this.apuntar(`${n.version} lista`);
    this.cambia();
  }
  /** El botón: contesta enseguida y, si hay versión, la baja por detrás */
  async buscar(): Promise<string> {
    let n: Nueva | null;
    try { n = await this.mirar(); } catch (e) { this.apuntar(e); throw Error('No he podido mirar si hay versión nueva. Revisa tu conexión y prueba otra vez.'); }
    if (!n) return `Tienes la última versión: la ${this.mia}.`;
    if (this.lista === n.version) return `La ${n.version} ya está bajada.`;
    this.bajar(n).catch(e => this.apuntar(e));
    return `Bajando la ${n.version}. Te aviso aquí cuando esté.`;
  }
  private intentos() { try { const [v, n] = readFileSync(join(this.carpeta, 'intentos.txt'), 'utf8').split(' '); return v === this.lista ? Number(n) : 0; } catch { return 0; } }

  /** Lanza el instalador sin ventanas; él cierra la app. A mano no hay tope de intentos */
  async instalar(aMano: boolean): Promise<boolean> {
    if (!this.nueva || this.lanzada || (!aMano && this.intentos() >= INTENTOS)) return false;
    this.lanzada = true;
    try {
      // por si alguien lo ha tocado desde que se bajó
      if (await suma(this.exe) !== this.nueva.sha256) throw Error('El instalador ha cambiado en el disco');
      writeFileSync(join(this.carpeta, 'intentos.txt'), `${this.lista} ${this.intentos() + 1}`);
      const p = spawn(this.exe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/ACTUALIZAR=1', `/REABRIR=${aMano ? 1 : 0}`], { detached: true, stdio: 'ignore' });
      await new Promise((si, no) => { p.once('spawn', si); p.once('error', no); });
      p.unref();
      this.apuntar(`Instalando la ${this.lista}`);
      return true;
    } catch (e) { this.apuntar(e); this.lanzada = false; this.lista = ''; this.nueva = null; return false; }
  }
}
