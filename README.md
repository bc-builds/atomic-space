<img src="ui/logo.svg" width="120" alt="Logo de Atomic Space">

# Atomic Space

App personal para ver qué ocupa el disco y hacer hueco, en Windows y en Android. Sin cuentas ni anuncios: nada de lo que
analiza sale de tu equipo (solo mira en GitHub si hay versión nueva).

- **Inicio:** tu disco en 100 casillas, cada una un 1 %, con una trama por tipo de archivo.
- **Limpiar:** temporales, cachés y restos que se vuelven a crear solos. Se borran del todo.
- **Archivos:** los que más pesan y las descargas de hace más de medio año.
- **Repetidos:** archivos idénticos por dentro, aunque se llamen distinto. Siempre se queda uno.
- **Carpetas:** un mapa en el que cada cosa mide lo que ocupa.
- **Apps** (Android): cuánto ocupa cada una y cuánto hace que no la abres.

## Lo que no hace

- Lo que marcas va siempre a la papelera: la de Windows, o una propia en Android que se vacía sola a los 30 días.
- No toca Windows, los programas, los juegos, otras cuentas ni los ajustes ocultos. Las reglas están en `src/seguro.ts` y, para
  Android, en `pega()` de `Motor.kt`. Cambian juntas y llevan pruebas.
- Justo antes de borrar comprueba que el archivo no ha cambiado desde el análisis.
- Los archivos de OneDrive que solo están en la nube no se cuentan ni se abren.

## Usarla

**Windows:** baja `Atomic-Space-Instalador-….exe` de [Releases](https://github.com/bc-builds/atomic-space/releases/latest) y ábrelo.
Es solo para tu usuario y no pide permisos de administrador.

**Android:** baja el `.apk` de la misma página.

**Se actualiza sola:** mira cada hora si hay versión nueva, la baja y comprueba que es la publicada. En Windows se pone al cerrar
la app o con «Actualizar ahora». En Android, tocando «Actualizar ahora». Abajo en Inicio está «Buscar actualización».
Si algo falla, el porqué está en `%LOCALAPPDATA%\Atomic Space\registro.txt`.

**Windows desde el código:** con [Node.js](https://nodejs.org) 22 o más nuevo, doble clic en `iniciar.bat`.

    npm run demo     datos inventados, sin tocar ningún disco
    npm test         pruebas
    npm run dist     deja la app montada en salida/win-unpacked

**Android** (11 o más nuevo; JDK 17 o más nuevo y SDK de Android para compilar):

    npm install && npm run build
    cd android && ./gradlew assembleRelease

Pide «acceso a todos los archivos» para analizar y, si quieres ver las apps, «acceso al uso».

**Se acuerda del último análisis:** al abrir enseña el de la última vez y, si tiene más de una hora, lo rehace por detrás.
Se guarda solo en tu equipo, en `%LOCALAPPDATA%\Atomic Space\analisis`.

**Programas (Windows):** los que se pueden quitar, por tamaño. Cada uno se quita con su propio desinstalador.

## Cómo está hecha

El instalador es `windows/instalador.iss` (Inno Setup) y sus pantallas salen de `windows/arte/generar.js`. `windows/probar.ps1`
lo instala, usa la app, la actualiza y la desinstala en un Windows de GitHub antes de publicar nada.

La interfaz (`ui/`) es la misma en los dos sitios. En el ordenador le contesta `src/` (Electron) y en el móvil `Motor.kt`; las dos
hablan con las formas de `src/tipos.ts`. `ui/base.css` es el estilo de Atomic Elo y no se toca aquí.

Con cada cambio en `main`, GitHub compila, prueba y publica las dos. Para publicar el APK hace falta el secreto `FIRMA`,
igual que en Atomic Download.

Fuente JetBrains Mono (OFL).
