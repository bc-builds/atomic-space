import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('Atomic', {
  pedir: (que: string, x?: unknown) => ipcRenderer.invoke('pedir', que, x ?? {}),
  alAvanzar: (f: (a: unknown) => void) => { ipcRenderer.on('avance', (_e, a) => f(a)); },
  alCambiar: (f: () => void) => { ipcRenderer.on('cambia', () => f()); },
});
