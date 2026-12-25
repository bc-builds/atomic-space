// Lo que se dicen la interfaz y el motor. Android (Motor.kt) contesta con estas mismas formas

export type Tipo = 'videos' | 'fotos' | 'musica' | 'documentos' | 'paquetes' | 'apps' | 'otros';
export const TIPOS: Tipo[] = ['videos', 'fotos', 'musica', 'documentos', 'paquetes', 'apps', 'otros'];

export interface Suma { bytes: number; n: number }
export interface Unidad { id: string; nombre: string; total: number; libre: number }
export interface Archivo { ruta: string; nombre: string; bytes: number; fecha: number; tipo: Tipo; descarga: boolean }
export interface Limpieza { id: string; nombre: string; que: string; bytes: number; n: number; marcado: boolean; aviso?: string }
export interface Copias { bytes: number; copias: Archivo[] }   // la primera es la que se propone guardar
export interface Hijo { ruta: string; nombre: string; bytes: number; dir: boolean; fijo: string }  // fijo: por qué no se puede borrar
export interface Carpeta { ruta: string; padre: string | null; bytes: number; fijo: string; hijos: Hijo[]; mas: number }
export interface AppMovil { paquete: string; nombre: string; bytes: number; cache: number; usada: number; detalle?: string; aviso?: string }   // en PC, un programa: paquete es su clave del registro
export interface EnPapelera { id: string; nombre: string; de: string; bytes: number; cuando: number }

export interface Analisis {
  unidad: string; raiz: string; cuando: number; n: number;
  tipos: Record<Tipo, Suma>;
  archivos: Archivo[];
  limpieza: Limpieza[];
  repetidos: Copias[] | null;   // null: aún no se han buscado
  sinLeer: number;              // carpetas que el sistema no deja ver
}
export interface Avance { fase: 'analizar' | 'repetidos' | 'borrar'; n: number; bytes: number; donde: string; p?: number; tipos?: Record<Tipo, Suma> }
export interface Estado {
  plataforma: 'pc' | 'android'; demo: boolean; version: string; novedad: string;   // novedad: versión ya bajada, lista para ponerse
  unidades: Unidad[]; analisis: Analisis | null;
  repasando: boolean;           // hay un análisis de otro día a la vista y se está haciendo el nuevo por detrás
  permiso: boolean; permisoApps: boolean;
  apps: AppMovil[]; papelera: EnPapelera[];
}
export interface Hecho { n: number; bytes: number; fallos: { nombre: string; porque: string }[] }

export interface Peticiones {
  estado: [undefined, Estado];
  analizar: [{ unidad: string }, null];
  recordar: [{ unidad: string }, null];       // PC: el último análisis guardado de ese disco
  cancelar: [undefined, null];
  repetidos: [undefined, null];
  carpeta: [{ ruta: string }, Carpeta];
  limpiar: [{ ids: string[] }, Hecho];
  borrar: [{ rutas: string[] }, Hecho];       // a la papelera
  mostrar: [{ ruta: string }, null];
  papelera: [undefined, null];                // PC: abre la de Windows
  restaurar: [{ ids: string[] }, Hecho];      // Android
  vaciar: [undefined, Hecho];
  permiso: [{ cual: 'archivos' | 'apps' }, null];
  programas: [undefined, null];               // PC: lee los instalados y los deja en estado.apps
  desinstalar: [{ paquete: string }, null];
  cacheApps: [undefined, null];
  buscarVersion: [undefined, string];
  actualizar: [undefined, null];           // instala la que ya está bajada
}
