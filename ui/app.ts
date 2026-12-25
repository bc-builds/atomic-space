import type { Analisis, Archivo, Avance, Carpeta, Copias, Estado, Hecho, Tipo } from '../src/tipos';
import { TIPOS } from '../src/tipos';
import { cien, repartir } from './mapa';
import { puente } from './puente';

type Vista = 'inicio' | 'limpiar' | 'archivos' | 'copias' | 'carpetas' | 'apps' | 'papelera';
const NOMBRE: Record<Tipo, string> = { videos: 'Vídeos', fotos: 'Fotos', musica: 'Música', documentos: 'Documentos', paquetes: 'ZIP e instaladores', apps: 'Programas', otros: 'Sistema y resto' };
const MEDIO_ANO = 182 * 86_400_000, TANDA = 60;

const p = puente();
let e: Estado, vista: Vista = 'inicio', unidad = '', avance: Avance | null = null, ocupado = false;
let filtro: Tipo | 'todo' | 'viejo' = 'todo', orden: 'peso' | 'fecha' = 'peso', cuantos = TANDA;
let carpeta: Carpeta | null = null;
const marcados = new Map<string, number>();        // ruta → bytes
let programas: 'no' | 'leyendo' | 'si' = 'no';      // en PC se leen al entrar
let limpiar: Set<string> | null = null;            // null: los marcados de serie
let aviso: { texto: string; lineas?: string[]; mal?: boolean; botones?: string } | null = null;

const $ = (id: string) => document.getElementById(id)!;
const esc = (x: unknown) => String(x).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const movil = () => e.plataforma === 'android';
/** Windows cuenta de 1024 en 1024 y Android de 1000 en 1000: aquí igual, para que cuadre con lo que ya ves */
function tam(b: number) {
  const base = movil() ? 1000 : 1024, u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= base && i < 4) { b /= base; i++; }
  return `${b.toLocaleString('es-ES', { maximumFractionDigits: i > 2 && b < 100 ? 1 : 0 })} ${u[i]}`;
}
const num = (n: number) => n.toLocaleString('es-ES', { useGrouping: true });
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;
const fecha = (t: number) => new Date(t).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });
const hace = (t: number) => { const m = (Date.now() - t) / 60_000; return m < 10 ? '' : m < 60 ? `hace ${Math.floor(m)} minutos` : m < 1440 ? `hace ${plural(Math.floor(m / 60), 'hora', 'horas')}` : `hace ${plural(Math.floor(m / 1440), 'día', 'días')}`; };
const carpetaDe = (r: string) => r.slice(0, Math.max(r.lastIndexOf('/'), r.lastIndexOf('\\'))).replace('/storage/emulated/0', 'Móvil') || r;
const suma = (l: { bytes: number }[]) => l.reduce((a, x) => a + x.bytes, 0);
const boton = (a: string, v: string | number, t: string, clase = 'suelto', extra = '') => `<button type="button" class="${clase}" data-a="${a}" data-v="${esc(v)}" ${extra}>${t}</button>`;
const titulo = (t: string) => `<h1><span class="banda">${t}</span><span class="cursor" aria-hidden="true"></span></h1>`;
const sub = (t: string) => `<p class="sub"><span class="banda">${t}</span></p>`;
const radios = (nombre: string, l: [string, string][], v: string) => `<div class="opciones" role="group">${l.map(([k, t]) => `<label><input type="radio" name="${nombre}" value="${k}" ${k === v ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`;

const actual = () => e.unidades.find(u => u.id === unidad) ?? e.unidades[0];
const analisis = (): Analisis | null => e.analisis?.unidad === actual()?.id ? e.analisis : null;
const seguro = (a: Analisis) => suma(a.limpieza.filter(l => l.marcado));
const copias = (a: Analisis) => suma(a.repetidos ?? []);
const viejos = (a: Analisis) => a.archivos.filter(x => x.descarga && Date.now() - x.fecha > MEDIO_ANO);

// ---- vistas ----
function muro(tipos: Analisis['tipos'] | null, leyendo = false) {
  const u = actual(), usado = u.total - u.libre, vistos = TIPOS.filter(t => t !== 'otros'), partes = vistos.map(t => tipos?.[t].bytes ?? 0);
  // si algo cuenta de más (enlaces duros), se encoge hasta lo que de verdad hay usado
  const s = partes.reduce((a, b) => a + b, 0), k = s > usado ? usado / s : 1, bytes = partes.map(x => x * k), resto = usado - bytes.reduce((a, b) => a + b, 0);
  const filas: [Tipo | 'libre', number][] = [...vistos.map((t, i): [Tipo, number] => [t, bytes[i]]).sort((a, b) => b[1] - a[1]), ['otros', resto], ['libre', u.libre]];
  const n = cien(filas.map(f => f[1]));
  const celdas = filas.flatMap(([t], i) => Array.from({ length: n[i] }, () => `<i class="${t === 'otros' && leyendo ? 'nuevo t-otros' : 't-' + t}"></i>`)).join('');
  const nombre = (t: Tipo | 'libre') => t === 'libre' ? 'Libre' : t === 'apps' && movil() ? 'Apps' : t === 'otros' && (leyendo || !tipos) ? 'Sin analizar' : NOMBRE[t];
  const ver = filas.filter(f => tipos || f[0] === 'otros' || f[0] === 'libre');
  return `<div class="muro ${leyendo ? 'leyendo' : ''}" role="img" aria-label="${esc(filas.map(([t, b]) => `${nombre(t)}: ${tam(b)}`).join(', '))}">${celdas}</div>
    <div class="leyenda">${ver.map(([t, b]) => {
      const x = `<span class="muestra t-${t}" aria-hidden="true"></span><span>${nombre(t)}<b>${tam(b)}</b></span>`;
      return t === 'libre' || t === 'otros' || leyendo ? `<div>${x}</div>` : boton(t === 'apps' ? 'ir' : 'tipo', t, x, '');
    }).join('')}</div>`;
}
const progreso = () => {
  if (!avance) return `<div class="progreso panel"><div class="avance"><i></i></div><p><span>Empezando…</span></p></div>`;
  const u = actual(), q = avance.p ?? Math.min(.98, avance.bytes / Math.max(1, u.total - u.libre));
  const que = avance.fase === 'analizar' ? `${num(avance.n)} archivos` : `${Math.round(q * 100)} %`;
  return `<div class="progreso panel"><div class="avance" role="progressbar" aria-valuenow="${Math.round(q * 100)}" style="--p:${q * 100}%"><i></i></div>
    <p><span class="donde"><bdi>${esc(avance.donde)}</bdi></span><span>${que}</span></p></div>`;
};
const casilla = (t: string, cifra: string, que: string, b: string) => `<div class="casilla"><h2>${t}</h2><p class="cifra">${cifra}</p><p>${que}</p>${b}</div>`;

const pieVersion = (antes = '') => `<div class="mandos"><span class="banda pequeno">${antes}Versión ${esc(e.version)}</span>${boton('buscarVersion', '', 'Buscar actualización')}</div>`;

function inicio() {
  const a = analisis(), u = actual();
  if (!u) return titulo('Sin<br>discos') + sub('No encuentro ningún disco que mirar.');
  const elegir = e.unidades.length > 1 && !ocupado ? radios('unidad', e.unidades.map(x => [x.id, `${x.nombre} ${x.id}`]), u.id) : '';
  const analizando = ocupado && avance?.fase !== 'borrar';
  if (analizando) return `${titulo('Mirando<br>rincones')}${progreso()}<div class="mandos">${boton('cancelar', '', 'Parar')}</div><section class="bloque">${muro(avance?.tipos ?? null, true)}</section>`;
  const lleno = Math.round((1 - u.libre / u.total) * 100), hueco = `Quedan ${tam(u.libre)} libres de ${tam(u.total)}. Lleno al ${lleno} %.`;
  if (!a) return `${titulo('Haz<br>hueco')}${sub(hueco)}
    <div class="mandos">${elegir}${e.permiso ? boton('analizar', '', 'Analizar', 'lleno') : boton('permiso', 'archivos', 'Dar permiso', 'lleno')}</div>
    ${e.permiso ? '' : `<p class="sub"><span class="banda">Para ver qué ocupa, Android pide «acceso a todos los archivos». Nada sale del móvil.</span></p>`}
    <section class="bloque">${muro(null)}</section>${pieVersion()}`;
  const sobra = seguro(a) + copias(a), v = viejos(a), p = e.papelera;
  return `${sobra > 0 ? titulo(`Te sobran<br>${tam(sobra)}`) : titulo('Todo<br>limpio')}${sub(hueco)}${e.repasando ? sub(`Esto es de ${hace(a.cuando) || 'hace un momento'}. Lo estoy repasando por detrás.`) : hace(a.cuando) ? sub(`Analizado ${hace(a.cuando)}.`) : ''}
    <div class="mandos">${elegir}${e.repasando ? boton('cancelar', '', 'Parar el repaso') : boton('analizar', '', 'Analizar otra vez')}</div>
    <section class="bloque">${muro(a.tipos)}</section>
    <section class="casillas bloque">
      ${casilla('Limpieza segura', tam(seguro(a)), 'Cachés y restos que se vuelven a crear solos.', boton('ir', 'limpiar', 'Limpiar'))}
      ${a.repetidos ? casilla('Repetidos', tam(copias(a)), a.repetidos.length ? `${plural(a.repetidos.length, 'archivo tiene', 'archivos tienen')} copias idénticas.` : 'No tienes nada por duplicado.', boton('ir', 'copias', 'Ver')) : casilla('Repetidos', '?', 'Compara el contenido, no el nombre. Tarda un rato.', boton('buscar', '', 'Buscar'))}
      ${casilla('Descargas viejas', tam(suma(v)), v.length ? `${plural(v.length, 'archivo', 'archivos')} de hace más de medio año.` : 'Nada de hace más de medio año.', boton('tipo', 'viejo', 'Ver'))}
      ${movil() ? casilla('Papelera', tam(suma(p)), p.length ? `${plural(p.length, 'archivo', 'archivos')}. Se borran solos a los 30 días.` : 'Está vacía.', boton('ir', 'papelera', 'Abrir')) : ''}
    </section>
    ${pieVersion(`${plural(a.n, 'archivo', 'archivos')} mirados.${a.sinLeer ? ` ${plural(a.sinLeer, 'carpeta', 'carpetas')} que el sistema no deja ver.` : ''} `)}`;
}

function vistaLimpiar(a: Analisis) {
  const l = a.limpieza.filter(x => x.bytes > 0), si = limpiar ??= new Set(l.filter(x => x.marcado).map(x => x.id));
  const total = suma(l.filter(x => si.has(x.id)));
  return `${titulo('Limpiar')}${sub('Esto no pasa por la papelera. Tus documentos, fotos y contraseñas no se tocan.')}
    ${l.length ? `<ul class="lista limpieza bloque">${l.map(x => `<li class="sinmuestra"><label class="marca"><input type="checkbox" data-c="limpiar" value="${x.id}" ${si.has(x.id) ? 'checked' : ''} aria-label="${esc(x.nombre)}"></label>
      <div><b>${esc(x.nombre)}</b><small>${esc(x.que)}</small>${x.aviso ? `<small class="inv">${esc(x.aviso)}</small>` : ''}</div><span class="peso">${tam(x.bytes)}</span></li>`).join('')}</ul>
    <div class="mandos">${boton('limpiar', '', total ? `Limpiar ${tam(total)}` : 'Marca algo', 'lleno', total && !ocupado ? '' : 'disabled')}${movil() ? boton('cacheApps', '', 'Vaciar caché de todas las apps') : ''}</div>`
      : `${sub('No queda nada que limpiar.')}${movil() ? `<div class="mandos">${boton('cacheApps', '', 'Vaciar caché de todas las apps')}</div>` : ''}`}`;
}

const fila = (x: Archivo, extra = '', fijo = false) => `<li><label class="marca"><input type="checkbox" data-c="archivo" value="${esc(x.ruta)}" ${marcados.has(x.ruta) ? 'checked' : ''} ${fijo ? 'disabled' : ''} aria-label="${esc(x.nombre)}"></label>
  <span class="muestra t-${x.tipo}" aria-hidden="true"></span><div><b>${esc(x.nombre)}</b><small>${esc(carpetaDe(x.ruta))} · ${fecha(x.fecha)}${extra}</small></div><span class="peso">${tam(x.bytes)}</span>${boton('mostrar', x.ruta, movil() ? 'Abrir' : 'Ver sitio')}</li>`;

function vistaArchivos(a: Analisis) {
  const hay = TIPOS.filter(t => a.archivos.some(x => x.tipo === t));
  const l = (filtro === 'viejo' ? viejos(a) : a.archivos.filter(x => filtro === 'todo' || x.tipo === filtro)).slice().sort((x, y) => orden === 'peso' ? y.bytes - x.bytes : x.fecha - y.fecha);
  return `${titulo('Lo que<br>más pesa')}
    <div class="mandos">${radios('filtro', [['todo', 'Todo'], ['viejo', 'Descargas viejas'], ...hay.map((t): [string, string] => [t, t === 'otros' ? 'Otros' : NOMBRE[t]])], filtro)}
      ${radios('orden', [['peso', 'Más grandes'], ['fecha', 'Más antiguos']], orden)}</div>
    ${l.length ? `<ul class="lista">${l.slice(0, cuantos).map(x => fila(x)).join('')}</ul>${l.length > cuantos ? `<p class="pie">${boton('mas', '', `Enseñar más (${num(l.length - cuantos)})`)}</p>` : ''}` : sub('Aquí no hay nada de más de 1 MB.')}`;
}

/** De cada grupo se queda una siempre: la última sin marcar no se puede marcar */
const ultima = (g: Copias, r: string) => !marcados.has(r) && g.copias.filter(c => !marcados.has(c.ruta)).length === 1;
function vistaCopias(a: Analisis) {
  if (ocupado) return `${titulo('Buscando<br>repetidos')}${progreso()}<div class="mandos">${boton('cancelar', '', 'Parar')}</div>`;
  if (!a.repetidos) return `${titulo('Repetidos')}${sub('Busca archivos idénticos por dentro, aunque se llamen distinto. Lee los de más de 1 MB, así que tarda un rato.')}<div class="mandos">${boton('buscar', '', 'Buscar repetidos', 'lleno')}</div>`;
  if (!a.repetidos.length) return `${titulo('Sin<br>repetidos')}${sub('No tienes nada por duplicado.')}<div class="mandos">${boton('buscar', '', 'Buscar otra vez')}</div>`;
  return `${titulo('Repetidos')}${sub(`${tam(copias(a))} en copias idénticas. De cada una se queda siempre al menos un archivo.`)}
    <div class="mandos">${boton('marcarCopias', '', 'Marcar todas las copias')}${boton('buscar', '', 'Buscar otra vez')}</div>
    ${a.repetidos.slice(0, cuantos).map(g => `<section class="copia"><div><b>${plural(g.copias.length, 'copia', 'copias')} iguales</b><span>Sobran ${tam(g.bytes)}</span></div>
      <ul class="lista">${g.copias.map(c => fila(c, ultima(g, c.ruta) ? ' · <b class="inv" style="display:inline">Se queda</b>' : '', ultima(g, c.ruta))).join('')}</ul></section>`).join('')}
    ${a.repetidos.length > cuantos ? `<p class="pie">${boton('mas', '', 'Enseñar más')}</p>` : ''}`;
}

function vistaCarpetas(a: Analisis) {
  if (!carpeta) return `${titulo('Carpetas')}`;
  const c = carpeta, sep = c.ruta.includes('\\') ? '\\' : '/';
  const tramos = c.ruta.slice(a.raiz.length).split(sep).filter(Boolean), base = a.raiz.endsWith(sep) ? a.raiz : a.raiz + sep;
  const migas = [boton('entrar', a.raiz, movil() ? 'Móvil' : esc(a.raiz), '', tramos.length ? '' : 'aria-current="page"'), ...tramos.map((t, i) => boton('entrar', base + tramos.slice(0, i + 1).join(sep), esc(t), i === tramos.length - 1 ? 'inversa' : ''))].join('');
  // lo que sería una raya no se dibuja: se cuenta aparte
  const l = c.hijos.filter(h => h.bytes > c.bytes * .002).slice(0, 40), resto = c.hijos.length - l.length + c.mas;
  const mapa = $('vista').clientWidth || 1000, alto = innerWidth <= 780 ? innerHeight * .62 : 540, cajas = repartir(l.map(h => h.bytes), mapa, alto);
  return `${titulo('Carpetas')}${sub('Cuanto más grande, más ocupa. Toca una carpeta para entrar o un archivo para marcarlo.')}
    <div class="migas">${migas}</div>
    <div class="mapa">${l.map((h, i) => { const { x, y, w, h: al } = cajas[i];
      return boton(h.dir ? 'entrar' : 'marcar', h.ruta, `<span><b>${esc(h.nombre)}${h.dir ? sep : ''}</b><em>${tam(h.bytes)}</em></span>`, `${h.dir ? '' : 'archivo'} ${marcados.has(h.ruta) ? 'elegido' : ''}`,
        `title="${esc(`${h.nombre} · ${tam(h.bytes)}${!h.dir && h.fijo ? ' · ' + h.fijo : ''}`)}" data-b="${h.bytes}" ${!h.dir && h.fijo ? 'disabled' : ''} style="left:${x / mapa * 100}%;top:${y / alto * 100}%;width:calc(${w / mapa * 100}% + 1px);height:calc(${al / alto * 100}% + 1px)"`); }).join('')}</div>
    <div class="mandos" style="margin-top:20px"><span class="banda">${tam(c.bytes)} aquí${resto > 0 ? `, con ${plural(resto, 'cosa pequeña', 'cosas pequeñas')} sin dibujar` : ''}.</span>
      ${c.fijo ? `<span class="banda">No se puede borrar entera: ${esc(c.fijo.toLowerCase())}.</span>` : boton('marcar', c.ruta, marcados.has(c.ruta) ? 'Desmarcar esta carpeta' : 'Marcar esta carpeta', 'suelto', `data-b="${c.bytes}"`)}</div>`;
}

function vistaProgramas() {
  if (programas !== 'si') return `${titulo('Programas')}${sub(programas === 'leyendo' ? 'Leyendo los programas instalados…' : 'No he podido leer los programas instalados.')}${programas === 'no' ? `<div class="mandos">${boton('ir', 'apps', 'Probar otra vez')}</div>` : ''}`;
  if (!e.apps.length) return `${titulo('Programas')}${sub('No encuentro ninguno que se pueda desinstalar.')}`;
  return `${titulo('Programas')}${sub('Cada uno se quita con su propio desinstalador. Los de Microsoft Store no salen aquí.')}
    <ul class="lista">${e.apps.slice(0, cuantos).map(x => `<li class="app"><div><b>${esc(x.nombre)}</b>${x.detalle ? `<small>${esc(x.detalle)}</small>` : ''}${x.aviso ? `<small><span class="inv">${esc(x.aviso)}</span></small>` : ''}</div><span class="peso">${x.bytes ? tam(x.bytes) : 'No lo dice'}</span>${boton('desinstalar', x.paquete, 'Desinstalar')}</li>`).join('')}</ul>
    ${e.apps.length > cuantos ? `<p class="pie">${boton('mas', '', 'Enseñar más')}</p>` : ''}`;
}
function vistaApps() {
  if (!movil()) return vistaProgramas();
  if (!e.permisoApps) return `${titulo('Apps')}${sub('Para saber cuánto ocupa cada app, Android pide «acceso al uso». Solo se mira el tamaño y cuándo la abriste.')}<div class="mandos">${boton('permiso', 'apps', 'Dar permiso', 'lleno')}</div>`;
  const abierta = (t: number) => { const d = Math.floor((Date.now() - t) / 86_400_000); return !t ? 'Sin abrir en el último año' : d < 1 ? 'Abierta hoy' : `Sin abrir desde hace ${plural(d, 'día', 'días')}`; };
  return `${titulo('Apps')}${sub('Las que más ocupan, con sus datos.')}<div class="mandos">${boton('cacheApps', '', `Vaciar caché de todas${e.apps.length ? ` (${tam(e.apps.reduce((n, x) => n + x.cache, 0))})` : ''}`)}</div>
    <ul class="lista">${e.apps.slice(0, cuantos).map(x => `<li class="app"><div><b>${esc(x.nombre)}</b><small>${abierta(x.usada)}${x.cache > 1e6 ? ` · ${tam(x.cache)} de caché` : ''}</small></div><span class="peso">${tam(x.bytes)}</span>${boton('desinstalar', x.paquete, 'Desinstalar')}</li>`).join('')}</ul>
    ${e.apps.length > cuantos ? `<p class="pie">${boton('mas', '', 'Enseñar más')}</p>` : ''}`;
}
function vistaPapelera() {
  const l = e.papelera;
  return `${titulo('Papelera')}${sub(l.length ? 'Siguen ocupando hasta que la vacíes. A los 30 días se borran solos.' : 'Está vacía.')}
    ${l.length ? `<div class="mandos">${boton('vaciar', '', `Vaciar ${tam(suma(l))}`, 'lleno')}</div>
    <ul class="lista">${l.map(x => `<li class="app"><div><b>${esc(x.nombre)}</b><small>${esc(x.de.replace('/storage/emulated/0', 'Móvil'))} · ${new Date(x.cuando).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</small></div><span class="peso">${tam(x.bytes)}</span>${boton('restaurar', x.id, 'Devolver a su sitio')}</li>`).join('')}</ul>` : ''}`;
}

// ---- pintar ----
let pintada = '';
function pintar() {
  document.documentElement.className = movil() ? 'movil' : 'pc';
  const vistas: [Vista, string][] = [['inicio', 'Inicio'], ['limpiar', 'Limpiar'], ['archivos', 'Archivos'], ['copias', 'Repetidos'], ['carpetas', 'Carpetas']];
  vistas.push(['apps', movil() ? 'Apps' : 'Programas']);
  $('nav').innerHTML = vistas.map(([v, t]) => boton('ir', v, t, '', v === vista ? 'aria-current="page"' : '')).join('');
  const a = analisis(), foco = document.activeElement as HTMLInputElement | null;
  const volver = foco?.dataset?.a ? `[data-a="${foco.dataset.a}"][data-v="${CSS.escape(foco.dataset.v ?? '')}"]` : foco?.name ? `[name="${foco.name}"][value="${CSS.escape(foco.value)}"]` : foco?.dataset?.c ? `[data-c="${foco.dataset.c}"][value="${CSS.escape(foco.value)}"]` : '';
  $('vista').innerHTML = vista === 'papelera' ? vistaPapelera() : vista === 'apps' ? vistaApps()
    : vista === 'inicio' || !a ? inicio()
    : vista === 'limpiar' ? vistaLimpiar(a) : vista === 'archivos' ? vistaArchivos(a) : vista === 'copias' ? vistaCopias(a) : vistaCarpetas(a);
  if (pintada !== vista) { scrollTo(0, 0); pintada = vista; } else if (volver) document.querySelector<HTMLElement>(volver)?.focus({ preventScroll: true });
  const total = [...marcados.values()].reduce((x, y) => x + y, 0);
  $('barra').hidden = !marcados.size || !['archivos', 'copias', 'carpetas'].includes(vista) || ocupado;
  $('barra').innerHTML = `<p>${plural(marcados.size, 'marcado', 'marcados')}. ${tam(total)}</p><div>${boton('desmarcar', '', 'Quitar marcas', '')}${boton('borrar', '', 'A la papelera', 'lleno')}</div>`;
  const nov = e.novedad ? `<div><div class="texto"><p>La versión ${esc(e.novedad)} está lista.${movil() ? '' : ' Se pone sola al cerrar la app.'}</p></div><div class="botones">${boton('actualizar', '', 'Actualizar ahora', '', ocupado ? 'disabled' : '')}</div></div>` : '';
  $('aviso').innerHTML = nov + (aviso ? `<div class="${aviso.mal ? 'mal' : ''}"><div class="texto"><p>${esc(aviso.texto)}</p>${aviso.lineas?.length ? `<ul>${aviso.lineas.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div><div class="botones">${aviso.botones ?? ''}${boton('callar', '', 'Vale', '')}</div></div>` : '');
}
async function refrescar() {
  const antes = e?.analisis?.cuando;
  e = await p.pedir('estado');
  if (!e.unidades.some(u => u.id === unidad)) unidad = e.analisis?.unidad ?? e.unidades[0]?.id ?? '';
  // ha llegado el repaso: lo que se está mirando también se pone al día
  if (vista === 'carpetas' && carpeta && analisis() && antes !== e.analisis?.cuando) return entrar(carpeta.ruta);
  pintar();
}

function preguntar(t: string, cuerpo: string, si: string): Promise<boolean> {
  const d = $('dialogo') as HTMLDialogElement;
  d.innerHTML = `<form method="dialog"><h2 id="dTitulo">${esc(t)}</h2>${cuerpo}<div class="grupo"><button value="no" autofocus>Cancelar</button><button value="si" class="inversa">${esc(si)}</button></div></form>`;
  d.returnValue = '';
  d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'si'), { once: true }));
}
function contar(h: Hecho, verbo: string, botones = '') {
  const f = h.fallos.slice(0, 6).map(x => `${x.nombre}: ${x.porque}`);
  if (h.fallos.length > 6) f.push(`Y ${h.fallos.length - 6} más.`);
  aviso = h.n || !f.length ? { texto: `${verbo} ${tam(h.bytes)} (${plural(h.n, 'archivo', 'archivos')}).${f.length ? ' Esto no se ha podido:' : ''}`, lineas: f, botones } : { texto: 'No se ha podido:', lineas: f, mal: true };
}
/** Una cosa pesada cada vez, y si algo falla se dice */
async function trabajar(f: () => Promise<void>) {
  if (ocupado) return;
  ocupado = true; avance = null; aviso = null; pintar();
  try { await f(); } catch (x) { aviso = { texto: x instanceof Error ? x.message : String(x), mal: true }; }
  ocupado = false; avance = null;
  await refrescar();
}
async function entrar(ruta: string) {
  try { carpeta = await p.pedir('carpeta', { ruta }); } catch (x) {
    const raiz = analisis()?.raiz;
    if (raiz && ruta !== raiz) return entrar(raiz);
    aviso = { texto: (x as Error).message, mal: true };
  }
  pintar();
}
async function leerProgramas() {
  if (programas === 'no') { programas = 'leyendo'; pintar(); }
  try { await p.pedir('programas'); programas = 'si'; } catch { programas = 'no'; }
  await refrescar();
}
function marcar(ruta: string, bytes: number, si: boolean) {
  if (!si) { marcados.delete(ruta); return; }
  // una carpeta marcada ya incluye lo de dentro: que no cuente dos veces
  const dentro = (r: string, de: string) => r.startsWith(de) && /[\\/]/.test(r[de.length] ?? '');
  for (const r of [...marcados.keys()]) if (dentro(r, ruta) || dentro(ruta, r)) marcados.delete(r);
  marcados.set(ruta, bytes);
}

const acciones: Record<string, (v: string, el: HTMLElement) => unknown> = {
  async ir(v) { vista = v as Vista; aviso = null; cuantos = TANDA; pintar(); if (v === 'carpetas' && analisis()) await entrar(carpeta?.ruta ?? analisis()!.raiz); if (v === 'apps' && !movil()) await leerProgramas(); },
  tipo(v) { aviso = null; filtro = v as typeof filtro; vista = 'archivos'; cuantos = TANDA; pintar(); },
  mas() { cuantos += TANDA * 2; pintar(); },
  callar() { aviso = null; pintar(); },
  analizar: () => { vista = 'inicio'; return trabajar(async () => { await p.pedir('analizar', { unidad: actual().id }); marcados.clear(); carpeta = null; limpiar = null; }); },
  buscar: () => { vista = 'copias'; return trabajar(async () => { await p.pedir('repetidos'); }); },
  cancelar: () => p.pedir('cancelar'),
  permiso: v => p.pedir('permiso', { cual: v as 'apps' }),
  mostrar: v => p.pedir('mostrar', { ruta: v }).catch(x => { aviso = { texto: x.message, mal: true }; pintar(); }),
  papelera: () => p.pedir('papelera'),
  async buscarVersion(_v, el) {
    (el as HTMLButtonElement).disabled = true; el.textContent = 'Buscando…';
    try { aviso = { texto: await p.pedir('buscarVersion') }; } catch (x) { aviso = { texto: (x as Error).message, mal: true }; }
    await refrescar(); scrollTo(0, 0);
  },
  actualizar: () => p.pedir('actualizar').catch(x => { aviso = { texto: x.message, mal: true }; return refrescar(); }),
  cacheApps: () => p.pedir('cacheApps'),
  async desinstalar(v, el) {
    if (movil()) { await p.pedir('desinstalar', { paquete: v }); await refrescar(); return; }
    const x = e.apps.find(y => y.paquete === v)!;
    if (!await preguntar(`¿Desinstalar ${x.nombre}?`, `${x.aviso ? `<p><span class="inv">${esc(x.aviso)}.</span> Si no sabes de qué es, déjalo.</p>` : ''}<p>Se abre su propio desinstalador. No pasa por la papelera.</p>`, 'Desinstalar')) return;
    (el as HTMLButtonElement).disabled = true; el.textContent = 'Abriendo…';
    try { await p.pedir('desinstalar', { paquete: v }); aviso = { texto: `Desinstalador de ${x.nombre} abierto. Cuando acabe, se irá solo de la lista.` }; }
    catch (y) { aviso = { texto: (y as Error).message, mal: true }; }
    await refrescar(); scrollTo(0, 0);
  },
  entrar,
  marcar(v, el) { marcar(v, Number(el.dataset.b), !marcados.has(v)); pintar(); },
  desmarcar() { marcados.clear(); pintar(); },
  marcarCopias() { for (const g of analisis()?.repetidos ?? []) { marcados.delete(g.copias[0].ruta); for (const c of g.copias.slice(1)) marcar(c.ruta, c.bytes, true); } pintar(); },
  async limpiar() {
    const a = analisis()!, l = a.limpieza.filter(x => x.bytes > 0 && limpiar?.has(x.id));
    if (!await preguntar(`¿Limpiar ${tam(suma(l))}?`, `<ul>${l.map(x => `<li><span>${esc(x.nombre)}</span><span>${tam(x.bytes)}</span></li>`).join('')}</ul><p>Se borra del todo, sin pasar por la papelera.</p>`, 'Limpiar')) return;
    await trabajar(async () => {
      const ids = l.map(x => x.id), h: Hecho = { n: 0, bytes: 0, fallos: [] };
      const sumar = (x: Hecho) => { h.n += x.n; h.bytes += x.bytes; h.fallos.push(...x.fallos); };
      if (ids.includes('papelera')) sumar(await p.pedir('vaciar'));
      if (ids.some(i => i !== 'papelera')) sumar(await p.pedir('limpiar', { ids: ids.filter(i => i !== 'papelera') }));
      limpiar = null; contar(h, 'Liberados');
    });
  },
  async borrar() {
    const l = [...marcados].sort((a, b) => b[1] - a[1]), total = l.reduce((n, x) => n + x[1], 0);
    const cola = movil() ? 'Se quedan 30 días en la papelera de la app, por si te arrepientes.' : 'Se quedan en la papelera de Windows, por si te arrepientes.';
    if (!await preguntar(`¿Mandar ${tam(total)} a la papelera?`, `<ul>${l.slice(0, 6).map(([r, b]) => `<li><span>${esc(r.slice(carpetaDe(r) === r ? 0 : Math.max(r.lastIndexOf('/'), r.lastIndexOf('\\')) + 1))}</span><span>${tam(b)}</span></li>`).join('')}${l.length > 6 ? `<li><span>Y ${num(l.length - 6)} más</span><span></span></li>` : ''}</ul><p>${cola} El hueco se libera al vaciarla.</p>`, 'A la papelera')) return;
    await trabajar(async () => { const h = await p.pedir('borrar', { rutas: l.map(x => x[0]) }); marcados.clear(); contar(h, 'A la papelera', movil() ? boton('ir', 'papelera', 'Ver papelera', '') : boton('papelera', '', 'Ver papelera', '')); });
    if (vista === 'carpetas' && carpeta) { const c = carpeta; await entrar(c.ruta).catch(() => {}); }
  },
  async restaurar(v) { await trabajar(async () => { contar(await p.pedir('restaurar', { ids: [v] }), 'De vuelta en su sitio:'); }); },
  async vaciar() {
    if (!await preguntar(`¿Vaciar ${tam(suma(e.papelera))}?`, '<p>Se borra para siempre. No hay vuelta atrás.</p>', 'Vaciar')) return;
    await trabajar(async () => { contar(await p.pedir('vaciar'), 'Liberados'); });
  },
};

document.addEventListener('click', ev => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-a]');
  if (b && !(b as HTMLButtonElement).disabled) void acciones[b.dataset.a!](b.dataset.v ?? '', b);
});
document.addEventListener('change', ev => {
  const i = ev.target as HTMLInputElement;
  if (i.dataset.c === 'limpiar') { if (i.checked) limpiar!.add(i.value); else limpiar!.delete(i.value); }
  else if (i.dataset.c === 'archivo') {
    const a = analisis()!, x = [...a.archivos, ...(a.repetidos ?? []).flatMap(g => g.copias)].find(y => y.ruta === i.value);
    if (x) marcar(x.ruta, x.bytes, i.checked);
  }
  else if (i.name === 'unidad') { unidad = i.value; marcados.clear(); carpeta = null; limpiar = null; if (!movil()) void p.pedir('recordar', { unidad }).then(refrescar); }
  else if (i.name === 'filtro') { filtro = i.value as typeof filtro; cuantos = TANDA; }
  else if (i.name === 'orden') orden = i.value as typeof orden;
  else return;
  pintar();
});
let ancho = innerWidth;
addEventListener('resize', () => { if (vista === 'carpetas' && ancho !== innerWidth) pintar(); ancho = innerWidth; });
// solo se retoca lo que cambia: si se repintara todo, el clic en «Parar» se perdería a medias
function retocar() {
  const barra = document.querySelector('.progreso'), viejo = document.querySelector('.muro.leyendo');
  if (!barra) { pintar(); return; }
  barra.outerHTML = progreso();
  if (!viejo || !avance?.tipos) return;
  const t = document.createElement('template');
  t.innerHTML = muro(avance.tipos, true);
  [...t.content.querySelector('.muro')!.children].forEach((n, i) => { const c = viejo.children[i]; if (c.className !== n.className) c.className = n.className; });
  viejo.nextElementSibling!.replaceWith(t.content.querySelector('.leyenda')!);
}
p.alAvanzar(a => { if (ocupado) { avance = a; if (vista === 'inicio' || vista === 'copias') retocar(); } });
p.alCambiar(() => { if (!ocupado) void refrescar(); });
// el botón de atrás de Android
(window as unknown as { atras(): boolean }).atras = () => {
  const d = $('dialogo') as HTMLDialogElement;
  if (d.open) { d.close('no'); return true; }
  if (vista === 'carpetas' && carpeta?.padre) { void entrar(carpeta.padre); return true; }
  if (vista !== 'inicio') { vista = 'inicio'; pintar(); return true; }
  return false;
};
void refrescar();
