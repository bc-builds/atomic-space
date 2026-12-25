// Usa la app instalada desde fuera, por el puerto de depuración. Uso: node windows/probar.mjs entera|envejecer|memoria|boton|cerrar
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { gunzipSync, gzipSync } from 'node:zlib';
const espera = ms => new Promise(r => setTimeout(r, ms));
async function hasta(que, s, f) {
  for (let i = 0; i < s * 2; i++) { const x = await f().catch(() => null); if (x) { console.log(`ok: ${que} (${i / 2} s)`); return x; } await espera(500); }
  throw Error('No ha pasado: ' + que);
}
if (process.argv[2] === 'envejecer') { // con la app cerrada: como si el análisis fuera de hace tres días
  const f = process.env.LOCALAPPDATA + '\\Atomic Space\\analisis\\C.json.gz', b = readFileSync(f), g = JSON.parse(gunzipSync(b));
  console.log(`guardado: ${g.analisis.n} archivos, ${g.carpetas.length} carpetas, ${(b.length / 1e6).toFixed(1)} MB`);
  g.analisis.cuando -= 3 * 86400e3; writeFileSync(f, gzipSync(JSON.stringify(g)));
  process.exit();
}
const pagina = await hasta('la app abre su ventana', 60, async () => (await (await fetch('http://127.0.0.1:9222/json')).json()).find(p => p.type === 'page' && p.url.includes('index.html')));
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let n = 0; const van = new Map();
ws.onmessage = m => { const d = JSON.parse(m.data); van.get(d.id)?.(d); };
const js = async codigo => { const r = await new Promise(si => { van.set(++n, si); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: codigo, awaitPromise: true, returnByValue: true } })); }); if (r.result.exceptionDetails) throw Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
const pedir = async (que, x = {}) => { const r = await js(`Atomic.pedir(${JSON.stringify(que)}, ${JSON.stringify(x)})`); if (r.error) throw Error(que + ': ' + r.error); return r.valor; };
const clic = t => js(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(t)}) && !b.disabled); b?.click(); return !!b; })()`);
const ve = t => js(`document.body.innerText.toLowerCase().includes(${JSON.stringify(t.toLowerCase())})`);
const debe = (c, m) => { if (!c) throw Error(m); console.log('ok: ' + m); };

if (process.argv[2] === 'entera') {
  const bajadas = homedir() + '\\Downloads\\', a = bajadas + 'atomic-a.zip', b = bajadas + 'atomic-b.zip';
  const e = await pedir('estado');
  console.log(JSON.stringify(e.unidades));
  debe(e.unidades.some(u => u.id === 'C:' && u.total > u.libre && u.libre > 0), 've los discos');
  await hasta('botón de buscar actualización', 10, () => clic('Buscar actualización'));
  await hasta('contesta el botón', 30, async () => await ve('última versión') || ve('Bajando la'));
  await clic('Vale');
  let t = Date.now();
  await hasta('botón de analizar', 10, () => clic('Analizar'));
  await hasta('analiza C: entero', 700, () => ve('Analizar otra vez'));
  let r = (await pedir('estado')).analisis;
  console.log(`${r.n} archivos en ${(Date.now() - t) / 1000} s, ${r.sinLeer} sin leer`, JSON.stringify(r.tipos), JSON.stringify(r.limpieza));
  debe(r.archivos.some(x => x.ruta === a && x.descarga), 'encuentra lo de Descargas');
  debe(!r.archivos.some(x => /^C:\\(Windows|Program Files|ProgramData)/i.test(x.ruta)), 'no propone nada del sistema');
  debe(r.limpieza.find(l => l.id === 'temporales').bytes >= 3e6, 've los temporales viejos');
  const intento = await pedir('borrar', { rutas: ['C:\\Windows\\notepad.exe', 'C:\\Windows', 'C:\\Users'] });
  debe(intento.n === 0 && intento.fallos.length === 3 && existsSync('C:\\Windows\\notepad.exe'), 'se niega a borrar cosas de Windows');
  const l = await pedir('limpiar', { ids: ['temporales'] });
  debe(l.bytes >= 3e6 && !existsSync(process.env.LOCALAPPDATA + '\\Temp\\atomic-viejo') && existsSync(process.env.LOCALAPPDATA + '\\Temp\\atomic-nuevo'), 'limpia lo viejo y deja lo reciente');
  t = Date.now();
  await pedir('repetidos');
  r = (await pedir('estado')).analisis;
  console.log(`repetidos: ${r.repetidos.length} en ${(Date.now() - t) / 1000} s`);
  debe(r.repetidos.some(g => g.copias.length === 2 && g.copias.some(c => c.ruta === a) && g.copias.some(c => c.ruta === b)), 'encuentra la copia');
  debe((await pedir('borrar', { rutas: [a, b] })).n === 0 && existsSync(a) && existsSync(b), 'no borra las dos');
  debe((await pedir('borrar', { rutas: [b] })).n === 1 && !existsSync(b) && existsSync(a), 'manda la copia a la papelera');
  const p = (await pedir('estado')).analisis.limpieza.find(x => x.id === 'papelera');
  debe(p.bytes >= 5e6, 'la papelera la tiene');
  const v = await pedir('vaciar'); console.log('vaciar:', JSON.stringify(v));
  debe(v.bytes >= 5e6 && !v.fallos.length, 'vacía la papelera');
  // un programa de mentira, con su carpeta y su desinstalador (probar.ps1)
  const sitio = process.env.LOCALAPPDATA + '\\Programs\\Atomic Prueba';
  await hasta('pestaña de programas', 10, () => clic('Programas'));
  await hasta('salen los programas', 60, () => ve('Atomic Prueba'));
  let apps = (await pedir('estado')).apps;
  console.log(`${apps.length} programas:`, apps.slice(0, 12).map(x => `${x.nombre} ${(x.bytes / 1e6).toFixed(0)} MB`).join('; '));
  debe(!apps.some(x => x.nombre.startsWith('Atomic Space')), 'no se ofrece a sí misma');
  const mio = apps.find(x => x.nombre === 'Atomic Prueba');
  debe(mio.bytes >= 3e6 && mio.bytes < 4e6, 'cuenta lo que ocupa su carpeta de verdad');
  const antes = (await pedir('estado')).analisis.tipos.apps.bytes;
  await js(`[...document.querySelectorAll('.lista li')].find(l => l.textContent.includes('Atomic Prueba')).querySelector('button').click()`);
  await hasta('pregunta antes', 5, () => js(`(() => { const d = document.querySelector('dialog[open]'); if (!d?.textContent.includes('Atomic Prueba')) return false; d.querySelector('[value=si]').click(); return true; })()`));
  await hasta('avisa de que lo ha abierto', 60, () => ve('Desinstalador de Atomic Prueba abierto'));
  await hasta('se va solo de la lista', 60, async () => !(await pedir('estado')).apps.some(x => x.nombre === 'Atomic Prueba'));
  debe(!existsSync(sitio), 'su desinstalador lo ha quitado');
  debe(antes - (await pedir('estado')).analisis.tipos.apps.bytes >= 3e6, 'y se descuenta del análisis');
}
if (process.argv[2] === 'memoria') {
  const t = Date.now(), e = await pedir('estado');
  console.log(`primer estado en ${(Date.now() - t) / 1000} s`);
  debe(e.analisis?.n > 1e5 && e.repasando, 'al abrir ya está lo de la última vez, y lo repasa por detrás');
  debe(e.analisis.repetidos?.length > 0 && !e.analisis.archivos.some(x => x.nombre === 'atomic-b.zip'), 'con los repetidos y sin lo que se borró');
  await hasta('lo dice', 10, () => ve('Esto es de hace 3 días'));
  const c = await pedir('carpeta', { ruta: 'C:\\' });
  debe(c.hijos.length > 3, 'se puede usar mientras tanto');
  await hasta('se puede parar', 5, () => clic('Parar el repaso'));
  await hasta('se queda con lo de antes', 60, async () => { const x = await pedir('estado'); return !x.repasando && x.analisis?.cuando === e.analisis.cuando; });
}
if (process.argv[2] === 'boton' || process.argv[2] === 'cerrar') {
  await hasta('baja sola la versión nueva', 90, () => ve('99.0.1 está lista'));
  if (process.argv[2] === 'boton') await clic('Actualizar ahora');
}
ws.close();
