import { posix, win32 } from 'node:path';

/** Qué es de quién en este equipo. Todo lo que no sea claramente tuyo no se borra */
export interface Zonas { win: boolean; casa: string; windir: string; fijas: string[] } // fijas: carpetas que hay que conservar (Descargas, Escritorio…), no su contenido

const JUEGOS = ['steamapps', 'epic games', 'riot games', 'xboxgames', 'windowsapps', 'gog games', 'battle.net', 'ubisoft game launcher'];
const RAIZ_SISTEMA = ['$recycle.bin', 'system volume information', 'recovery', '$winreagent', 'boot', 'efi', 'config.msi', 'msocache', 'perflogs',
  'documents and settings', '$windows.~bt', '$windows.~ws', 'windows.old', '$getcurrent', '$sysreset'];
const RAIZ_PROGRAMAS = ['program files', 'program files (x86)', 'programdata'];

export type Zona = 'sistema' | 'programas' | 'tuyo';

export class Seguro {
  private P;
  private casa: string;
  private fijas: string[];
  constructor(private z: Zonas) {
    this.P = z.win ? win32 : posix;
    this.casa = this.norma(z.casa);
    this.fijas = z.fijas.filter(Boolean).map(f => this.norma(f));
  }
  norma(r: string) { const x = this.P.resolve(r); return this.z.win ? x.toLowerCase() : x; }
  private dentro(r: string, de: string) { return r === de || r.startsWith(de.endsWith(this.P.sep) ? de : de + this.P.sep); }

  zona(ruta: string): Zona {
    const r = this.norma(ruta), partes = r.slice(this.P.parse(r).root.length).split(this.P.sep);
    if (!this.z.win) return 'tuyo'; // para programar en Linux o Mac: solo se analiza tu carpeta
    if (this.dentro(r, this.norma(this.z.windir)) || RAIZ_SISTEMA.includes(partes[0])) return 'sistema';
    if (RAIZ_PROGRAMAS.includes(partes[0]) || partes.some(p => JUEGOS.includes(p))) return 'programas';
    if (partes[0] === 'users' && partes[2] === 'appdata') return 'programas';
    return 'tuyo';
  }

  /** Por qué no se puede borrar, o '' si se puede */
  pega(ruta: string): string {
    if (!this.P.isAbsolute(ruta) || ruta.includes('\0')) return 'La ruta no vale';
    if (this.z.win && !/^[a-z]:[\\/]/i.test(ruta)) return 'Solo se borra en discos de este PC';
    const r = this.norma(ruta), raiz = this.P.parse(r).root;
    if (r === this.P.normalize(raiz)) return 'Es el disco entero';
    const zona = this.zona(ruta);
    if (zona === 'sistema') return 'Es del sistema';
    if (zona === 'programas') return 'Es de un programa: desinstálalo';
    if (this.z.win) {
      const partes = r.slice(raiz.length).split(win32.sep);
      if (partes.length === 1 && /\.(sys|bin|ini|log|efi)$|^(bootmgr|bootnxt)$/.test(partes[0])) return 'Es del sistema';
      const usuarios = win32.dirname(this.casa);
      if (this.dentro(r, usuarios) && !this.dentro(r, this.casa)) return 'Es de otra cuenta';
      if (win32.dirname(r) === this.casa && /^ntuser/.test(win32.basename(r))) return 'Es del sistema';
      if (win32.dirname(r) === this.casa && /^onedrive/.test(win32.basename(r))) return 'Es una carpeta de Windows';
    } else if (!this.dentro(r, this.casa)) return 'Es del sistema';
    // ajustes y claves de programas: .ssh, .gitconfig…
    if (this.dentro(r, this.casa) && r.slice(this.casa.length + 1).startsWith('.')) return 'Son ajustes de un programa';
    if (this.dentro(this.casa, r)) return 'Es tu carpeta de usuario';
    if (this.fijas.some(f => this.dentro(f, r))) return 'Es una carpeta de Windows';
    return '';
  }

  /** Lo que se propone en las listas: ni proyectos de código por dentro, ni cosas ocultas */
  interno(nombreCarpeta: string) { return nombreCarpeta.startsWith('.') || nombreCarpeta === 'node_modules' || nombreCarpeta === '__pycache__'; }
}
