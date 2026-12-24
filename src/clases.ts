import type { Suma, Tipo } from './tipos';
import { TIPOS } from './tipos';

const EXT: Partial<Record<Tipo, string>> = {
  videos: 'mp4 mkv avi mov wmv webm m4v flv mpg mpeg ts 3gp vob',
  fotos: 'jpg jpeg png gif webp heic heif bmp tif tiff raw cr2 cr3 nef arw dng psd svg avif',
  musica: 'mp3 wav flac m4a aac ogg opus wma aiff mid',
  documentos: 'pdf doc docx xls xlsx ppt pptx odt ods odp txt md csv epub mobi rtf',
  paquetes: 'zip rar 7z tar gz tgz bz2 xz iso img dmg exe msi msix apk apks xapk deb rpm appimage',
};
const POR_EXT = new Map<string, Tipo>();
for (const [t, l] of Object.entries(EXT)) for (const e of l.split(' ')) POR_EXT.set(e, t as Tipo);

export const tipoDe = (nombre: string): Tipo => {
  const i = nombre.lastIndexOf('.');
  return (i > 0 && POR_EXT.get(nombre.slice(i + 1).toLowerCase())) || 'otros';
};
export const ceros = () => Object.fromEntries(TIPOS.map(t => [t, { bytes: 0, n: 0 }])) as Record<Tipo, Suma>;
