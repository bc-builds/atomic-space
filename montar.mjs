import { build } from 'esbuild';
import { cpSync, readdirSync, rmSync } from 'node:fs';

const comun = { bundle: true, logLevel: 'warning', target: 'es2023' };
if (process.argv.includes('--test')) {
  rmSync('dist-test', { recursive: true, force: true });
  await build({ ...comun, platform: 'node', format: 'cjs', external: ['koffi'], outdir: 'dist-test',
    entryPoints: readdirSync('test').filter(f => f.endsWith('.test.ts')).map(f => 'test/' + f) });
} else {
  rmSync('dist', { recursive: true, force: true });
  if (!process.argv.includes('--ui')) await build({ ...comun, platform: 'node', format: 'cjs', external: ['electron', 'koffi'], outdir: 'dist',
    entryPoints: ['src/main.ts', 'src/preload.ts', 'src/proceso.ts'] });
  // la misma interfaz va en el APK, y allí el WebView puede ser viejo
  await build({ ...comun, target: 'es2020', platform: 'browser', format: 'iife', outdir: 'dist/ui', entryPoints: ['ui/app.ts'] });
  cpSync('ui', 'dist/ui', { recursive: true, filter: f => !f.endsWith('.ts') });
}
