import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, existsSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { Actualizador, elegir } from '../src/actualizar';
import { tipoDe } from '../src/clases';
import { gruposWindows, limpiarGrupos, medirGrupos } from '../src/limpieza';
import { guardar, leer } from '../src/memoria';
import { Motor } from '../src/motor';
import { elegir as elegirProgramas, ordenDe, pesar, type Apunte } from '../src/programas';
import { Seguro } from '../src/seguro';

const MB = 1024 * 1024, VIEJO = new Date(Date.now() - 400 * 86_400_000);
const win = new Seguro({ win: true, casa: 'C:\\Users\\Ana', windir: 'C:\\Windows', fijas: ['C:\\Users\\Ana\\Downloads', 'D:\\Docs\\Documentos', 'C:\\Users\\Ana\\OneDrive\\Escritorio'] });

test('Windows: lo que no se toca', () => {
  for (const r of ['C:\\', 'c:/', 'C:\\Windows', 'C:\\WINDOWS\\System32\\a.dll', 'c:\\users\\ana\\..\\..\\windows\\x', 'C:\\Program Files\\X\\a.exe', 'C:\\ProgramData\\x',
    'C:\\pagefile.sys', 'C:\\hiberfil.sys', 'C:\\Users', 'C:\\Users\\Ana', 'C:\\Users\\Ana\\', 'C:\\Users\\Luis\\foto.jpg', 'C:\\Users\\Ana\\AppData', 'C:\\Users\\Ana\\AppData\\Roaming\\x.dat',
    'C:\\Users\\Ana\\Downloads', 'C:\\Users\\Ana\\NTUSER.DAT', 'C:\\Users\\Ana\\.ssh\\id', 'C:\\Users\\Ana\\OneDrive', 'C:\\$Recycle.Bin\\x', 'D:\\', 'D:\\Docs', 'D:\\Docs\\Documentos',
    'D:\\SteamLibrary\\steamapps\\common\\x.pak', '\\\\nas\\cosas\\x.mp4', '\\\\?\\C:\\Windows\\x', 'foto.jpg', '..\\x', 'C:', 'C:foto.jpg', ''])
    assert.notEqual(win.pega(r), '', r);
});
test('Windows: lo tuyo sí', () => {
  for (const r of ['C:\\Users\\Ana\\Downloads\\peli.mkv', 'C:\\Users\\Ana\\Videos2', 'D:\\Pelis\\a.mkv', 'D:\\Docs\\Documentos\\a.pdf', 'C:\\Cosas', 'C:\\Users\\Ana\\OneDrive\\Escritorio\\a.zip', 'C:\\Windows2\\a.zip'])
    assert.equal(win.pega(r), '', r);
});
test('tipos por extensión', () => {
  assert.equal(tipoDe('A.MKV'), 'videos'); assert.equal(tipoDe('sin'), 'otros'); assert.equal(tipoDe('.zip'), 'otros'); assert.equal(tipoDe('a.tar.gz'), 'paquetes');
});

function sitio(t: { after(f: () => void): void }) {
  const casa = mkdtempSync(join(tmpdir(), 'atomic-')), poner = (r: string, c: Buffer | string, f = VIEJO) => { const x = join(casa, r); mkdirSync(dirname(x), { recursive: true }); writeFileSync(x, c); utimesSync(x, f, f); return x; };
  t.after(() => rmSync(casa, { recursive: true, force: true }));
  const motor = new Motor(new Seguro({ win: false, casa, windir: '', fijas: [join(casa, 'Descargas')] }), [], join(casa, 'Descargas'), () => {});
  return { casa, poner, motor };
}
const lleno = (n: number, letra: string) => Buffer.alloc(n, letra);

test('analiza, encuentra copias y nunca deja borrar la última', async t => {
  const { casa, poner, motor } = sitio(t);
  const buena = poner('Fotos/viaje.mp4', lleno(3 * MB, 'a')), copia = poner('Descargas/viaje (1).mp4', lleno(3 * MB, 'a'));
  const medio = lleno(3 * MB, 'a'); medio[MB * 1.5] = 1;           // mismo tamaño y mismas puntas, distinto por dentro
  const falsa = poner('Fotos/otra.mp4', medio);
  linkSync(buena, join(casa, 'Fotos/enlace-duro.mp4'));
  symlinkSync(casa, join(casa, 'Fotos/bucle'));
  poner('node_modules/x/grande.zip', lleno(3 * MB, 'a')); poner('.ajustes/clave.bin', lleno(2 * MB, 'z'));
  await motor.analizar('/', casa);
  const a = motor.analisis!;
  assert.equal(a.tipos.videos.n, 4);
  assert.deepEqual(a.archivos.filter(x => x.descarga).map(x => x.ruta), [copia]);
  assert.ok(!a.archivos.some(x => /node_modules|ajustes/.test(x.ruta)));
  await motor.buscarRepetidos();
  assert.equal(a.repetidos!.length, 1);
  const g = a.repetidos![0];
  assert.equal(g.copias.length, 2); assert.equal(g.bytes, 3 * MB);
  assert.notEqual(g.copias[0].ruta, copia, 'se guarda la que no está en Descargas');
  assert.ok(!g.copias.some(c => c.ruta === falsa));

  const todas = await motor.comprobar(g.copias.map(c => c.ruta));
  assert.equal(todas.vale.length, 0); assert.match(todas.fallos[0].porque, /última copia/);
  const una = await motor.comprobar([copia]);
  assert.deepEqual(una.vale, [{ ruta: copia, bytes: 3 * MB }]);
  // por carpetas tampoco se cuela
  assert.equal((await motor.comprobar([join(casa, 'Fotos'), copia])).vale.some(v => v.ruta === copia), false);

  rmSync(copia); motor.quitar([copia]);
  assert.equal(a.repetidos!.length, 0); assert.equal(a.tipos.videos.n, 3);
  assert.equal((await motor.carpeta(join(casa, 'Descargas'))).bytes, 0);
});
test('no borra lo que ha cambiado, lo que no se ha analizado ni lo de fuera', async t => {
  const { casa, poner, motor } = sitio(t);
  const f = poner('a/x.zip', lleno(2 * MB, 'b'));
  await motor.analizar('/', casa);
  poner('a/x.zip', lleno(2 * MB, 'c'), new Date(Date.now() + 5000));
  assert.match((await motor.comprobar([f])).fallos[0].porque, /cambiado/);
  const nueva = poner('nueva/y.zip', 'y');
  for (const r of [nueva, '/etc/passwd', casa, join(casa, 'Descargas'), homedir(), '/']) assert.equal((await motor.comprobar([r])).vale.length, 0, r);
  await assert.rejects(motor.carpeta('/etc'));
});
test('cancelar deja el análisis de antes', async t => {
  const { casa, poner, motor } = sitio(t);
  poner('a.zip', 'a');
  await motor.analizar('/', casa);
  const antes = motor.analisis, p = motor.analizar('/', casa);
  motor.cancelar(); await p;
  assert.equal(motor.analisis, antes);
});
test('carpetas: suman lo de dentro y se bajan al quitar', async t => {
  const { casa, poner, motor } = sitio(t);
  poner('a/b/c/1.bin', lleno(1000, 'a')); poner('a/2.bin', lleno(500, 'a'));
  await motor.analizar('/', casa);
  const r = await motor.carpeta(casa);
  assert.equal(r.bytes, 1500); assert.equal(r.padre, null); assert.equal(r.hijos[0].bytes, 1500);
  const c = join(casa, 'a/b'); rmSync(c, { recursive: true }); motor.quitar([c]);
  assert.equal((await motor.carpeta(casa)).bytes, 500);
});

test('limpieza: respeta lo reciente, los enlaces y los programas abiertos', async t => {
  const { casa, poner } = sitio(t);
  const env = { LOCALAPPDATA: join(casa, 'L'), APPDATA: join(casa, 'R') }, gs = gruposWindows(env), luego = Date.now() + 8 * 86_400_000;
  const vieja = poner('L/Temp/vieja/a.tmp', lleno(1000, 'a'));
  const cache = poner('L/Google/Chrome/User Data/Default/Cache/data_0', lleno(2000, 'a')), claves = poner('L/Google/Chrome/User Data/Default/Login Data', 'x');
  const disc = poner('R/discord/Cache/f', lleno(300, 'a'));
  const fuera = poner('importante/tesis.doc', 'tesis');
  symlinkSync(dirname(fuera), join(casa, 'L/Temp/atajo'));
  mkdirSync(join(casa, 'L/pip'), { recursive: true }); symlinkSync(dirname(fuera), join(casa, 'L/pip/Cache'));

  // recién creada: aunque la fecha de modificación sea vieja, no entra
  assert.equal((await medirGrupos(gs)).find(g => g.id === 'temporales')!.bytes, 0);
  const m = await medirGrupos(gs, luego);
  assert.equal(m.find(g => g.id === 'temporales')!.bytes, 1000);
  assert.equal(m.find(g => g.id === 'programar')!.n, 0);
  const h = await limpiarGrupos(gs, luego, async () => new Set(['chrome.exe']));
  assert.equal(h.bytes, 1300);
  assert.deepEqual(h.fallos.map(f => f.nombre), ['Chrome']);
  assert.ok(!existsSync(vieja) && !existsSync(disc) && existsSync(cache) && existsSync(claves) && existsSync(fuera));
  await limpiarGrupos(gs, luego, async () => new Set());
  assert.ok(!existsSync(cache) && existsSync(claves) && existsSync(fuera));
});

test('versiones: solo más nuevas, con instalador y con suma', () => {
  const v = (tag_name: string, digest: string | null = 'sha256:ab', name = 'a.exe') => ({ tag_name, assets: [{ name, digest, browser_download_url: 'u' }] });
  assert.equal(elegir([v('v0.1.9'), v('v0.1.10'), v('v0.1.2')], '0.1.8')!.version, '0.1.10');
  assert.equal(elegir([v('v0.1.8'), v('v9', null), v('v9', 'sha256:ab', 'a.apk'), v('beta'), { ...v('v9'), draft: true }], '0.1.8'), null);
});
test('versiones: baja, comprueba la suma y no acepta otra cosa', async t => {
  const { casa } = sitio(t), bueno = 'instalador', sha = createHash('sha256').update(bueno).digest('hex');
  const con = (cuerpo: string) => { let ok = () => {}; const listo = new Promise<void>(r => { ok = r; }); const a = new Actualizador('0.1', join(casa, 'act'), async u => new Response(u === 'exe' ? cuerpo : JSON.stringify([{ tag_name: 'v0.2', assets: [{ name: 'a.exe', digest: 'sha256:' + sha, browser_download_url: 'exe' }] }])), ok); return { a, listo }; };
  const malo = con('otra cosa');
  assert.match(await malo.a.buscar(), /Bajando la 0.2/); await new Promise(r => setTimeout(r, 150));
  assert.equal(malo.a.lista, ''); assert.equal(await malo.a.instalar(true), false);
  const b = con(bueno); await b.a.buscar(); await b.listo;
  assert.equal(b.a.lista, '0.2'); assert.match(await b.a.buscar(), /ya está bajada/);
  await assert.rejects(new Actualizador('0.1', casa, async () => { throw Error('sin red'); }, () => {}).buscar(), /conexión/);
});

test('papelera: cuenta lo borrado, no los apuntes de Windows', async t => {
  const { casa } = sitio(t), yo = join(casa, 'bin', 'S-1');
  mkdirSync(yo, { recursive: true });
  for (const [n, b] of [['desktop.ini', 129], ['$IAB.zip', 90], ['$RAB.zip', 5000]] as const) writeFileSync(join(yo, n), Buffer.alloc(b));
  const [p] = await medirGrupos([{ id: 'papelera', nombre: '', que: '', marcado: false, sitios: [{ base: join(casa, 'bin'), rutas: ['*'], solo: '$R' }] }]);
  assert.deepEqual([p.n, p.bytes], [1, 5000]);
});

test('memoria: vuelve igual, conserva los repetidos que siguen y no se fía de otro disco', async t => {
  const { casa, poner, motor } = sitio(t), donde = join(mkdtempSync(join(tmpdir(), 'memoria-')));
  t.after(() => rmSync(donde, { recursive: true, force: true }));
  const a = poner('v/a.mp4', lleno(2 * MB, 'a')), b = poner('Descargas/a.mp4', lleno(2 * MB, 'a')); poner('v/z.zip', lleno(3 * MB, 'z'));
  await motor.analizar('X:', casa, 1000); await motor.buscarRepetidos();
  assert.equal(motor.analisis!.repetidos!.length, 1);
  await guardar(donde, motor.guardado()!);
  assert.equal(await leer(donde, [{ id: 'X:', total: 999 }]), null); assert.equal(await leer(donde, [{ id: 'Y:', total: 1000 }]), null);
  const otro = sitio(t).motor, m = new Motor(new Seguro({ win: false, casa, windir: '', fijas: [] }), [], join(casa, 'Descargas'), () => assert.fail('por detrás no se avisa'));
  assert.equal(otro.guardado(), null);
  m.recordar((await leer(donde, [{ id: 'Y:', total: 1 }, { id: 'X:', total: 1000 }]))!);
  assert.deepEqual(m.analisis, motor.analisis); assert.equal((await m.carpeta(join(casa, 'v'))).bytes, 5 * MB);
  assert.equal((await m.comprobar([a, b])).vale.length, 0);
  // se borra una carpeta mientras se repasa: no puede volver a salir
  const repaso = m.analizar('X:', casa, 1000, true); rmSync(join(casa, 'v/z.zip')); m.quitar([join(casa, 'v/z.zip')]); await repaso;
  assert.equal(m.analisis!.archivos.some(x => x.nombre === 'z.zip'), false); assert.equal((await m.carpeta(join(casa, 'v'))).bytes, 2 * MB);
  assert.equal(m.analisis!.repetidos!.length, 1);
  rmSync(b); await m.analizar('X:', casa, 1000, true); assert.equal(m.analisis!.repetidos, null);
  writeFileSync(join(donde, 'X.json.gz'), 'roto'); assert.equal(await leer(donde, [{ id: 'X:', total: 1000 }]), null);
});

const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\Ana\\AppData\\Local', USERPROFILE: 'C:\\Users\\Ana' };
const G = '{01234567-89AB-CDEF-0123-456789ABCDEF}';
test('programas: cómo se abre cada desinstalador', () => {
  const o = (orden: string, id = 'x', msi = 0) => { const r = ordenDe({ id, orden, msi }, env); return r && [r.archivo, r.args]; };
  assert.deepEqual(o('"C:\\Program Files\\A B\\unins000.exe" /SILENT'), ['C:\\Program Files\\A B\\unins000.exe', '/SILENT']);
  assert.deepEqual(o('C:\\Program Files\\A B\\quitar.exe'), ['C:\\Program Files\\A B\\quitar.exe', '']);
  assert.deepEqual(o('C:\\Program Files\\A.exe.d\\u.exe /x "a b.exe"'), ['C:\\Program Files\\A.exe.d\\u.exe', '/x "a b.exe"']);
  assert.deepEqual(o('%programfiles%\\A\\u.exe -q'), ['C:\\Program Files\\A\\u.exe', '-q']);
  assert.deepEqual(o(`MsiExec.exe /I${G}`), ['msiexec.exe', `/X${G}`]);
  assert.deepEqual(o('loquesea', `HKEY_LOCAL_MACHINE\\x\\${G}`, 1), ['msiexec.exe', `/X${G}`]);
  assert.equal(o(''), null); assert.equal(o('nada que abrir'), null);
});
test('programas: solo los que se pueden quitar, y cada uno con lo suyo', () => {
  const p = (nombre: string, sitio = '', x: Partial<Apunte> = {}): Apunte => ({ id: 'HKLM\\' + nombre, nombre, editor: 'E', kb: 10, sitio, fecha: '20240315', orden: `"C:\\${nombre}\\u.exe"`, msi: 0, oculto: 0, padre: '', fijo: 0, tipo: '', ...x });
  const l = elegirProgramas([p('Steam', 'C:\\Program Files (x86)\\Steam\\'), p('Juego', '"c:/program files (x86)/steam/steamapps/common/Juego"'), p('Malo', 'C:\\Program Files'), p('Raiz', 'C:\\'), p('Win', 'C:\\Windows\\x'),
    p('Uno', 'D:\\Junto'), p('Dos', 'D:\\junto'), p('Oculto', '', { oculto: 1 }), p('Parche', '', { padre: 'X' }), p('Fijo', '', { fijo: 1 }), p('Sin', '', { orden: '' }), p('Uno', 'D:\\Junto'),
    p('Microsoft Visual C++ 2022'), p('Atomic Space', '', { id: 'HKCU\\{76243E21-80BE-4D78-9F77-31FE48BFA05D}_is1' })], env);
  assert.deepEqual(l.map(x => x.nombre), ['Steam', 'Juego', 'Malo', 'Raiz', 'Win', 'Uno', 'Dos', 'Microsoft Visual C++ 2022']);
  assert.deepEqual(l.filter(x => x.sitio).map(x => x.nombre), ['Steam', 'Juego']);
  assert.ok(l.at(-1)!.aviso); assert.equal(l[0].aviso, '');
  const w = pesar(l, { [l[0].sitio]: 100 * MB, [l[1].sitio]: 90 * MB });
  assert.deepEqual(w.slice(0, 3).map(x => [x.nombre, x.bytes]), [['Juego', 90 * MB], ['Steam', 10 * MB], ['Dos', 10240]]);
  assert.match(w[0].detalle!, /^E · Instalado en mar.* 2024$/);
});
