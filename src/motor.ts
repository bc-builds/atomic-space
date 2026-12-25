import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { ceros, tipoDe } from './clases';
import { fechaDe, listar, mismaFecha } from './listar';
import type { Guardado } from './memoria';
import { limpiarGrupos, medirGrupos, type Grupo } from './limpieza';
import type { Seguro } from './seguro';
import type { Analisis, Archivo, Avance, Carpeta, Copias, Hecho, Hijo, Tipo } from './tipos';
import { TIPOS } from './tipos';

const POR_TIPO = 200, MINIMO_LISTA = 1024 * 1024, HIJOS = 60, A_LA_VEZ = 64, PUNTA = 65536;
class Cancelado extends Error {}

/** Los N mayores sin guardar todos */
class Tope {
  private l: Archivo[] = []; private suelo = 0;
  constructor(private max: number) {}
  meter(a: Archivo) {
    if (a.bytes <= this.suelo) return;
    this.l.push(a);
    if (this.l.length >= this.max * 4) this.podar();
  }
  private podar() { this.l.sort((a, b) => b.bytes - a.bytes); if (this.l.length > this.max) { this.l.length = this.max; this.suelo = this.l[this.max - 1].bytes; } }
  lista() { this.podar(); return this.l; }
}

export class Motor {
  analisis: Analisis | null = null;
  private carpetas = new Map<string, number>();
  private candidatos: Archivo[] = [];
  private total = 0;
  private idos: string[] = [];   // lo que se borra mientras se analiza por detrás
  private turno = 0;
  constructor(private seguro: Seguro, private grupos: Grupo[], private descargas: string, private avisar: (a: Avance) => void) {}

  cancelar() { this.turno++; }
  private empezar() { const t = ++this.turno; return () => { if (t !== this.turno) throw new Cancelado(); }; }
  private async sinCancelar(f: () => Promise<void>) { try { await f(); } catch (e) { if (!(e instanceof Cancelado)) throw e; } }

  /** Recorre la unidad. Al acabar, el resultado está en `analisis`; si se cancela, se queda el de antes */
  analizar(unidad: string, raiz: string, total = 0, fondo = false) {
    return this.sinCancelar(async () => {
      const sigue = this.empezar();
      this.idos = [];
      const tipos = ceros(), carpetas = new Map<string, number>(), candidatos: Archivo[] = [];
      const topes = Object.fromEntries(TIPOS.map(t => [t, new Tope(POR_TIPO)])) as Record<Tipo, Tope>;
      const bajados = new Tope(POR_TIPO), descargas = this.seguro.norma(this.descargas);
      let n = 0, bytes = 0, sinLeer = 0, ultimo = 0;
      const cola: { ruta: string; programas: boolean; interno: boolean; bajada: boolean }[] = [{ ruta: raiz, programas: false, interno: false, bajada: false }];
      const propio = new Map<string, number>();

      const una = async (c: typeof cola[number]) => {
        sigue();
        let suma = 0;
        for (const h of await listar(c.ruta).catch(() => { sinLeer++; return []; })) {
          const ruta = join(c.ruta, h.nombre);
          if (h.clase === 'enlace' || h.nube) continue; // los enlaces contarían dos veces lo mismo
          if (h.clase === 'carpeta') {
            const zona = c.programas ? 'programas' : this.seguro.zona(ruta);
            if (zona === 'sistema') continue;
            cola.push({ ruta, programas: zona === 'programas', interno: c.interno || this.seguro.interno(h.nombre), bajada: c.bajada || this.seguro.norma(ruta) === descargas });
            continue;
          }
          const tipo: Tipo = c.programas ? 'apps' : tipoDe(h.nombre);
          tipos[tipo].bytes += h.bytes; tipos[tipo].n++; suma += h.bytes; n++;
          if (c.programas || c.interno || h.bytes < MINIMO_LISTA || this.seguro.pega(ruta)) continue;
          const a: Archivo = { ruta, nombre: h.nombre, bytes: h.bytes, fecha: h.fecha, tipo, descarga: c.bajada };
          topes[tipo].meter(a);
          if (c.bajada) bajados.meter(a);
          candidatos.push(a);
        }
        propio.set(c.ruta, suma); bytes += suma;
        if (!fondo && Date.now() - ultimo > 150) { ultimo = Date.now(); this.avisar({ fase: 'analizar', n, bytes, donde: c.ruta, tipos }); }
      };
      await new Promise<void>((si, no) => {
        let vivas = 0, roto = false;
        const tirar = () => {
          if (roto) return;
          if (!cola.length && !vivas) { si(); return; }
          while (cola.length && vivas < A_LA_VEZ) { vivas++; una(cola.pop()!).then(() => { vivas--; tirar(); }, e => { roto = true; no(e); }); }
        };
        tirar();
      });

      // cada carpeta suma en todas las de encima
      for (const [r, b] of propio) for (let x = r; ; x = dirname(x)) { carpetas.set(x, (carpetas.get(x) ?? 0) + b); if (x === raiz || x === dirname(x)) break; }
      const limpieza = await medirGrupos(this.grupos);
      sigue();
      const juntos = new Map<string, Archivo>();
      for (const t of [...Object.values(topes), bajados]) for (const a of t.lista()) juntos.set(a.ruta, a);
      const repetidos = this.analisis?.unidad === unidad ? siguenIguales(this.analisis.repetidos, candidatos) : null;
      this.carpetas = carpetas; this.candidatos = candidatos; this.total = total;
      this.analisis = { unidad, raiz, cuando: Date.now(), n, tipos, limpieza, sinLeer, repetidos, archivos: [...juntos.values()].sort((a, b) => b.bytes - a.bytes) };
      this.quitar(this.idos);
    });
  }

  guardado(): Guardado | null { return this.analisis && { v: 1, total: this.total, analisis: this.analisis, carpetas: [...this.carpetas], candidatos: this.candidatos }; }
  recordar(g: Guardado) { this.turno++; this.analisis = g.analisis; this.total = g.total; this.carpetas = new Map(g.carpetas); this.candidatos = g.candidatos; }

  /** Lo que ocupan esas carpetas, vengan escritas como vengan */
  tamanos(rutas: string[]): Record<string, number> {
    const quiere = new Set(rutas), r: Record<string, number> = {};
    for (const [c, b] of this.carpetas) { const n = this.seguro.norma(c); if (quiere.has(n)) r[n] = b; }
    return r;
  }
  /** La carpeta de un programa recién desinstalado: si ya no está, fuera del análisis */
  async ido(ruta: string) {
    const r = [...this.carpetas.keys()].find(c => this.seguro.norma(c) === ruta);
    if (r && !await lstat(r).catch(() => null)) this.quitar([r]);
  }

  /** Mismo tamaño, luego mismas puntas y por último mismo contenido entero */
  buscarRepetidos() {
    return this.sinCancelar(async () => {
      if (!this.analisis) return;
      const sigue = this.empezar(), de = this.analisis;
      const juntar = <T>(l: T[], k: (x: T) => string | number) => { const m = new Map<string | number, T[]>(); for (const x of l) { const c = k(x), g = m.get(c); if (g) g.push(x); else m.set(c, [x]); } return [...m.values()].filter(g => g.length > 1); };
      const parejas = juntar(this.candidatos, a => a.bytes), total = parejas.flat().length;
      let vistos = 0, ahorro = 0, ultimo = 0;
      const salida: Copias[] = [];
      for (const g of parejas) {
        const puntas: { a: Archivo; h: string }[] = [], fichas = new Set<string>();
        for (const a of g) {
          sigue();
          vistos++;
          if (Date.now() - ultimo > 150) { ultimo = Date.now(); this.avisar({ fase: 'repetidos', n: salida.length, bytes: ahorro, donde: a.ruta, p: vistos / total }); }
          const s = await lstat(a.ruta, { bigint: true }).catch(() => null);
          if (!s || Number(s.size) !== a.bytes) continue;
          const ficha = `${s.dev}:${s.ino}`; // dos nombres del mismo archivo: borrar uno no libera nada
          if (fichas.has(ficha)) continue;
          fichas.add(ficha);
          const h = await puntasDe(a).catch(() => '');
          if (h) puntas.push({ a, h });
        }
        for (const p of juntar(puntas, x => x.h)) {
          const enteros: { a: Archivo; h: string }[] = [];
          for (const { a } of p) { const h = await entero(a.ruta, sigue).catch(e => { if (e instanceof Cancelado) throw e; return ''; }); if (h) enteros.push({ a, h }); }
          for (const iguales of juntar(enteros, x => x.h)) {
            const copias = iguales.map(x => x.a).sort((a, b) => +a.descarga - +b.descarga || a.fecha - b.fecha || a.ruta.length - b.ruta.length);
            const bytes = copias[0].bytes * (copias.length - 1);
            salida.push({ bytes, copias }); ahorro += bytes;
          }
        }
      }
      if (this.analisis === de) de.repetidos = salida.sort((a, b) => b.bytes - a.bytes);
    });
  }

  async carpeta(ruta: string): Promise<Carpeta> {
    if (!this.analisis || !this.carpetas.has(ruta)) throw Error('Esa carpeta no está en el análisis.');
    const hijos: Hijo[] = [];
    for (const h of await listar(ruta).catch(() => [])) {
      const r = join(ruta, h.nombre), dir = h.clase === 'carpeta', bytes = dir ? this.carpetas.get(r) ?? 0 : h.nube ? 0 : h.bytes;
      if (bytes && h.clase !== 'enlace') hijos.push({ ruta: r, nombre: h.nombre, bytes, dir, fijo: this.seguro.pega(r) });
    }
    hijos.sort((a, b) => b.bytes - a.bytes);
    return { ruta, padre: ruta === this.analisis.raiz ? null : dirname(ruta), bytes: this.carpetas.get(ruta)!, fijo: this.seguro.pega(ruta), hijos: hijos.slice(0, HIJOS), mas: Math.max(0, hijos.length - HIJOS) };
  }

  async limpiar(ids: string[]): Promise<Hecho> {
    const h = await limpiarGrupos(this.grupos.filter(g => ids.includes(g.id)));
    if (this.analisis) {
      const papelera = this.analisis.limpieza.filter(l => l.id === 'papelera');
      this.analisis.limpieza = [...await medirGrupos(this.grupos), ...papelera];
      const s = this.analisis.tipos.apps; s.bytes = Math.max(0, s.bytes - h.bytes); s.n = Math.max(0, s.n - h.n);
    }
    return h;
  }

  /** Última mirada antes de borrar: que sea tuyo, que no haya cambiado y que quede al menos una copia */
  async comprobar(rutas: string[]): Promise<{ vale: { ruta: string; bytes: number }[]; fallos: Hecho['fallos'] }> {
    const vale: { ruta: string; bytes: number }[] = [], fallos: Hecho['fallos'] = [];
    const a = this.analisis, quiere = new Set(rutas);
    const conocidos = new Map([...(a?.archivos ?? []), ...(a?.repetidos ?? []).flatMap(g => g.copias)].map(x => [x.ruta, x]));
    const encima = (r: string) => { for (let x = r; ; x = dirname(x)) { if (quiere.has(x)) return true; if (x === dirname(x)) return false; } };
    for (const ruta of quiere) {
      const no = (porque: string) => fallos.push({ nombre: basename(ruta) || ruta, porque });
      const pega = this.seguro.pega(ruta);
      if (pega) { no(pega); continue; }
      if (dirname(ruta) !== ruta && encima(dirname(ruta))) continue; // ya se va con su carpeta
      const s = await lstat(ruta).catch(() => null);
      if (!s) { no('Ya no está'); continue; }
      if (s.isSymbolicLink()) { no('Es un enlace'); continue; }
      const c = conocidos.get(ruta);
      if (s.isDirectory() ? !this.carpetas.has(ruta) : !this.carpetas.has(dirname(ruta))) { no('No está en el análisis'); continue; }
      if (c && (c.bytes !== s.size || !mismaFecha(c.fecha, fechaDe(s)))) { no('Ha cambiado: analiza otra vez'); continue; }
      const g = !s.isDirectory() && a?.repetidos?.find(x => x.copias.some(y => y.ruta === ruta));
      if (g) {
        let queda = false;
        for (const x of g.copias) if (!encima(x.ruta)) { const t = await lstat(x.ruta).catch(() => null); if (t && t.size === x.bytes && mismaFecha(fechaDe(t), x.fecha)) queda = true; }
        if (!queda) { no('Es la última copia que queda'); continue; }
      }
      vale.push({ ruta, bytes: s.isDirectory() ? this.carpetas.get(ruta)! : s.size });
    }
    return { vale, fallos };
  }

  /** Quita del análisis lo que ya no está, sin recorrer el disco otra vez */
  quitar(rutas: string[]) {
    const a = this.analisis;
    if (!a) return;
    if (rutas !== this.idos) this.idos.push(...rutas);
    const fuera = new Set(rutas);
    const ido = (r: string) => { for (let x = r; ; x = dirname(x)) { if (fuera.has(x)) return true; if (x === dirname(x)) return false; } };
    const conocidos = new Map(this.candidatos.concat(a.archivos).map(x => [x.ruta, x]));
    for (const r of fuera) {
      const b = this.carpetas.get(r) ?? conocidos.get(r)?.bytes ?? 0;
      if (this.carpetas.has(r) && this.seguro.zona(r) === 'programas') a.tipos.apps.bytes = Math.max(0, a.tipos.apps.bytes - b);
      for (let x = dirname(r); this.carpetas.has(x); x = dirname(x)) { this.carpetas.set(x, Math.max(0, this.carpetas.get(x)! - b)); if (x === dirname(x)) break; }
    }
    for (const x of conocidos.values()) if (ido(x.ruta)) { const s = a.tipos[x.tipo]; s.bytes = Math.max(0, s.bytes - x.bytes); s.n--; }
    for (const r of [...this.carpetas.keys()]) if (ido(r)) this.carpetas.delete(r);
    a.archivos = a.archivos.filter(x => !ido(x.ruta));
    this.candidatos = this.candidatos.filter(x => !ido(x.ruta));
    if (a.repetidos) a.repetidos = a.repetidos.map(g => { const copias = g.copias.filter(c => !ido(c.ruta)); return { copias, bytes: copias.length ? copias[0].bytes * (copias.length - 1) : 0 }; }).filter(g => g.copias.length > 1);
  }
}

/** Los repetidos ya encontrados valen para el análisis nuevo mientras no hayan cambiado. Si no queda ninguno, toca buscar otra vez */
function siguenIguales(antes: Copias[] | null, ahora: Archivo[]): Copias[] | null {
  if (!antes?.length) return null;
  const m = new Map(ahora.map(a => [a.ruta, a]));
  const l = antes.map(g => { const copias = g.copias.filter(c => { const a = m.get(c.ruta); return a && a.bytes === c.bytes && mismaFecha(a.fecha, c.fecha); }); return { copias, bytes: copias.length ? copias[0].bytes * (copias.length - 1) : 0 }; }).filter(g => g.copias.length > 1);
  return l.length ? l : null;
}

async function puntasDe(a: Archivo) {
  const f = await open(a.ruta, 'r');
  try {
    const h = createHash('sha256'), b = Buffer.alloc(PUNTA);
    for (const desde of [0, Math.max(0, a.bytes - PUNTA)]) { const { bytesRead } = await f.read(b, 0, PUNTA, desde); h.update(b.subarray(0, bytesRead)); }
    return h.digest('hex');
  } finally { await f.close(); }
}
async function entero(ruta: string, sigue: () => void) {
  const h = createHash('sha256');
  for await (const t of createReadStream(ruta, { highWaterMark: 1 << 20 })) { sigue(); h.update(t as Buffer); }
  return h.digest('hex');
}
