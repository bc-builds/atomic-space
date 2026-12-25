package app.atomicspace

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.BasicFileAttributes
import java.security.MessageDigest
import java.util.UUID
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

class ErrorUsuario(m: String) : Exception(m)
private class Cancelado : Exception()

data class Archivo(val ruta: String, val bytes: Long, val fecha: Long, val tipo: String, val descarga: Boolean) {
    val nombre get() = ruta.substringAfterLast('/')
    fun json(): JSONObject = JSONObject().put("ruta", ruta).put("nombre", nombre).put("bytes", bytes).put("fecha", fecha).put("tipo", tipo).put("descarga", descarga)
}

/** Lo mismo que hace src/motor.ts en el ordenador, con las reglas del móvil. Sin nada de Android dentro, para poder probarlo. */
class Motor(raizDada: File, private val avisar: (JSONObject) -> Unit = {}, private val tocado: (List<String>) -> Unit = {}, memoria: () -> File? = { null }) {
    private val memoria by lazy(memoria)
    private val raiz = raizDada.canonicalFile
    private val papelera = File(raiz, PAPELERA)
    private val indice = File(papelera, "indice.json")

    private class Resultado(
        val cuando: Long, var n: Int, val sinLeer: Int, val tipos: Map<String, LongArray>, var archivos: List<Archivo>,
        var candidatos: List<Archivo>, val carpetas: HashMap<String, Long>, var limpieza: JSONArray, var repetidos: List<List<Archivo>>?)

    @Volatile private var hecho: Resultado? = null
    @Volatile private var turno = 0
    private val idos = ArrayList<String>() // lo que se borra mientras se analiza por detrás
    /** Lo que ocupan las apps lo sabe Android, no el recorrido */
    @Volatile var apps = 0L

    fun cancelar() { turno++ }

    /** Por qué no se puede borrar, o "" si se puede */
    fun pega(ruta: String): String {
        val f = File(ruta)
        if (!f.isAbsolute || '\u0000' in ruta || f.path != f.normalize().path) return "La ruta no vale"
        if (f.path == raiz.path) return "Es el almacenamiento entero"
        if (!f.path.startsWith(raiz.path + "/")) return "Es del sistema"
        val partes = f.path.removePrefix(raiz.path + "/").split('/')
        if (partes[0] == PAPELERA) return "Ya está en la papelera"
        if (partes[0].startsWith(".")) return "Son ajustes de una app"
        if (partes[0] == "Android") {
            // Android/media es donde WhatsApp y compañía guardan lo que te mandan: archivos sí, carpetas no
            if (partes.getOrNull(1) != "media" || partes.size < 5) return "Es de una app"
            if (Files.isDirectory(f.toPath(), LinkOption.NOFOLLOW_LINKS)) return "Es de una app"
            if (partes.any { it == "Databases" || it == "Backups" }) return "Es una copia de seguridad"
        }
        if (partes.size == 1 && partes[0] in FIJAS || partes.size == 2 && partes[0] == "DCIM" && partes[1] == "Camera") return "Es una carpeta del móvil"
        return ""
    }

    // ---- analizar ----
    fun analizar(fondo: Boolean = false) {
        val t = ++turno
        synchronized(idos) { idos.clear() }
        val tipos = TIPOS.associateWith { LongArray(2) }
        val carpetas = HashMap<String, Long>()
        val todos = ArrayList<Archivo>()
        var n = 0; var bytes = 0L; var sinLeer = 0; var ultimo = 0L
        val bajadas = File(raiz, "Download").path + "/"
        try {
            Files.walkFileTree(raiz.toPath(), object : SimpleFileVisitor<Path>() {
                override fun preVisitDirectory(d: Path, a: BasicFileAttributes): FileVisitResult {
                    if (t != turno) throw IOException(Cancelado())
                    val r = d.toString()
                    if (r == papelera.path || r == raiz.path + "/Android/data" || r == raiz.path + "/Android/obb") return FileVisitResult.SKIP_SUBTREE
                    carpetas[r] = 0
                    return FileVisitResult.CONTINUE
                }
                override fun visitFile(f: Path, a: BasicFileAttributes): FileVisitResult {
                    if (!a.isRegularFile) return FileVisitResult.CONTINUE
                    val ruta = f.toString(); val b = a.size(); val tipo = tipoDe(f.fileName.toString())
                    tipos.getValue(tipo).let { it[0] += b; it[1]++ }
                    carpetas.merge(f.parent.toString(), b, Long::plus)
                    n++; bytes += b
                    if (b >= MINIMO && !oculto(ruta) && pega(ruta).isEmpty()) todos += Archivo(ruta, b, a.lastModifiedTime().toMillis(), tipo, ruta.startsWith(bajadas))
                    val ya = System.currentTimeMillis()
                    if (!fondo && ya - ultimo > 150) { ultimo = ya; avisar(avance("analizar", n, bytes, ruta).put("tipos", tiposJson(tipos))) }
                    return FileVisitResult.CONTINUE
                }
                override fun visitFileFailed(f: Path, e: IOException): FileVisitResult { sinLeer++; return FileVisitResult.CONTINUE }
                override fun postVisitDirectory(d: Path, e: IOException?): FileVisitResult {
                    val r = d.toString()
                    if (r != raiz.path) carpetas.merge(d.parent.toString(), carpetas[r] ?: 0, Long::plus)
                    return FileVisitResult.CONTINUE
                }
            })
        } catch (e: IOException) {
            if (e.cause is Cancelado) return
            throw e
        }
        val listas = (todos.groupBy { it.tipo }.values + listOf(todos.filter { it.descarga }))
            .flatMap { l -> l.sortedByDescending { it.bytes }.take(POR_TIPO) }.distinctBy { it.ruta }.sortedByDescending { it.bytes }
        val limpieza = medir()
        val nuevo = Resultado(System.currentTimeMillis(), n, sinLeer, tipos, listas, todos, carpetas, limpieza, siguenIguales(hecho?.repetidos, todos))
        synchronized(idos) {
            if (t != turno) return
            quitar(nuevo, idos.toList())
            hecho = nuevo
        }
    }
    /** Los repetidos ya encontrados valen mientras no hayan cambiado. Si no queda ninguno, toca buscar otra vez */
    private fun siguenIguales(antes: List<List<Archivo>>?, ahora: List<Archivo>): List<List<Archivo>>? {
        val hay = ahora.toHashSet()
        return antes?.map { g -> g.filter { it in hay } }?.filter { it.size > 1 }?.ifEmpty { null }
    }

    // ---- el análisis de la última vez ----
    val cuando get() = hecho?.cuando ?: 0L
    fun guardar() {
        val f = memoria ?: return
        val h = hecho ?: return
        val g = JSONObject().put("v", 1).put("cuando", h.cuando).put("n", h.n).put("sinLeer", h.sinLeer).put("limpieza", h.limpieza)
            .put("tipos", JSONObject().apply { for ((k, v) in h.tipos) put(k, JSONArray(v.toList())) })
            .put("carpetas", JSONObject(h.carpetas as Map<*, *>)).put("candidatos", JSONArray(h.candidatos.map { it.json() })).put("archivos", JSONArray(h.archivos.map { it.ruta }))
            .put("repetidos", h.repetidos?.let { r -> JSONArray(r.map { g -> JSONArray(g.map { it.ruta }) }) } ?: JSONObject.NULL)
        try {
            val medio = File(f.path + ".medio")
            GZIPOutputStream(medio.outputStream()).bufferedWriter().use { it.write(g.toString()) }
            Files.move(medio.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        } catch (e: IOException) { /* se queda el de antes */ }
    }
    fun recordar(): Boolean {
        val f = memoria ?: return false
        if (hecho != null || !f.exists()) return false
        try {
            val g = JSONObject(GZIPInputStream(f.inputStream()).bufferedReader().use { it.readText() })
            if (g.getInt("v") != 1) return false
            fun <T> lista(a: JSONArray, x: (Int) -> T) = (0 until a.length()).map(x)
            val c = g.getJSONArray("candidatos")
            val todos = lista(c) { i -> c.getJSONObject(i).let { Archivo(it.getString("ruta"), it.getLong("bytes"), it.getLong("fecha"), it.getString("tipo"), it.getBoolean("descarga")) } }
            val por = todos.associateBy { it.ruta }
            fun rutas(a: JSONArray) = lista(a) { a.getString(it) }.mapNotNull { por[it] }
            val tipos = g.getJSONObject("tipos").let { t -> TIPOS.associateWith { k -> t.getJSONArray(k).let { longArrayOf(it.getLong(0), it.getLong(1)) } } }
            val carpetas = HashMap<String, Long>().apply { val x = g.getJSONObject("carpetas"); for (k in x.keys()) put(k, x.getLong(k)) }
            hecho = Resultado(g.getLong("cuando"), g.getInt("n"), g.getInt("sinLeer"), tipos, rutas(g.getJSONArray("archivos")), todos, carpetas, g.getJSONArray("limpieza"),
                g.optJSONArray("repetidos")?.let { r -> lista(r) { rutas(r.getJSONArray(it)) }.filter { it.size > 1 } })
            return true
        } catch (e: Exception) { f.delete(); return false } // roto: se analiza y ya está
    }

    private fun oculto(ruta: String) = ruta.removePrefix(raiz.path).contains("/.")
    private fun tiposJson(t: Map<String, LongArray>) = JSONObject().apply {
        for ((k, v) in t) put(k, JSONObject().put("bytes", if (k == "apps") apps else v[0]).put("n", v[1]))
    }
    private fun avance(fase: String, n: Int, bytes: Long, donde: String) = JSONObject().put("fase", fase).put("n", n).put("bytes", bytes).put("donde", donde)

    fun json(): JSONObject? = hecho?.let { h ->
        JSONObject().put("unidad", UNIDAD).put("raiz", raiz.path).put("cuando", h.cuando).put("n", h.n).put("sinLeer", h.sinLeer)
            .put("tipos", tiposJson(h.tipos)).put("limpieza", h.limpieza).put("archivos", JSONArray(h.archivos.map { it.json() }))
            .put("repetidos", h.repetidos?.let { r -> JSONArray(r.map { g -> JSONObject().put("bytes", sobra(g)).put("copias", JSONArray(g.map { it.json() })) }) } ?: JSONObject.NULL)
    }
    private fun sobra(g: List<Archivo>) = g[0].bytes * (g.size - 1)

    // ---- repetidos: mismo tamaño, mismas puntas y mismo contenido entero ----
    fun repetidos() {
        val h = hecho ?: return
        val t = ++turno
        val parejas = h.candidatos.groupBy { it.bytes }.values.filter { it.size > 1 }
        val total = parejas.sumOf { it.size }
        var vistos = 0; var ultimo = 0L
        val salida = ArrayList<List<Archivo>>()
        fun <T> iguales(l: List<Archivo>, f: (Archivo) -> T?) = l.mapNotNull { a -> f(a)?.let { a to it } }.groupBy({ it.second }, { it.first }).values.filter { it.size > 1 }
        try {
            for (g in parejas) {
                val puntas = iguales(g) { a ->
                    vistos++
                    val ya = System.currentTimeMillis()
                    if (ya - ultimo > 150) { ultimo = ya; avisar(avance("repetidos", salida.size, 0, a.ruta).put("p", vistos.toDouble() / total)) }
                    huella(a, t, false)
                }
                for (p in puntas) for (e in iguales(p) { huella(it, t, true) })
                    salida += e.sortedWith(compareBy({ it.descarga }, { it.fecha }, { it.ruta.length }))
            }
        } catch (e: Cancelado) { return }
        if (hecho === h) h.repetidos = salida.sortedByDescending(::sobra)
    }

    private fun huella(a: Archivo, t: Int, entero: Boolean): String? = try {
        RandomAccessFile(a.ruta, "r").use { f ->
            if (f.length() != a.bytes) return null
            val d = MessageDigest.getInstance("SHA-256")
            val b = ByteArray(if (entero) 1 shl 20 else PUNTA)
            if (entero) while (true) { if (t != turno) throw Cancelado(); val n = f.read(b); if (n < 0) break; d.update(b, 0, n) }
            else for (desde in listOf(0L, maxOf(0L, a.bytes - PUNTA))) { if (t != turno) throw Cancelado(); f.seek(desde); val n = f.read(b); if (n > 0) d.update(b, 0, n) }
            d.digest().joinToString("") { "%02x".format(it) }
        }
    } catch (e: IOException) { null }

    // ---- carpetas ----
    fun carpeta(ruta: String): JSONObject {
        val c = hecho?.carpetas
        val total = c?.get(ruta) ?: throw ErrorUsuario("Esa carpeta no está en el análisis.")
        val hijos = File(ruta).listFiles().orEmpty().mapNotNull { f ->
            if (Files.isSymbolicLink(f.toPath())) return@mapNotNull null
            val dir = f.isDirectory
            val b = if (dir) c[f.path] ?: 0 else f.length()
            if (b <= 0) null else Triple(f, dir, b)
        }.sortedByDescending { it.third }
        return JSONObject().put("ruta", ruta).put("padre", if (ruta == raiz.path) JSONObject.NULL else File(ruta).parent).put("bytes", total).put("fijo", pega(ruta))
            .put("hijos", JSONArray(hijos.take(HIJOS).map { (f, dir, b) -> JSONObject().put("ruta", f.path).put("nombre", f.name).put("bytes", b).put("dir", dir).put("fijo", pega(f.path)) }))
            .put("mas", maxOf(0, hijos.size - HIJOS))
    }

    // ---- borrar: a la papelera de la app ----
    fun borrar(rutas: List<String>): JSONObject {
        val h = hecho ?: throw ErrorUsuario("Analiza antes de borrar.")
        val quiere = rutas.toSet(); val fallos = JSONArray(); val idos = ArrayList<String>()
        var bytes = 0L
        val conocidos = (h.candidatos + h.archivos).associateBy { it.ruta }
        fun encima(r: String): Boolean = generateSequence(File(r)) { it.parentFile }.any { it.path in quiere }
        fun sigue(a: Archivo) = File(a.ruta).let { it.isFile && it.length() == a.bytes && it.lastModified() == a.fecha }
        for (r in quiere) {
            val f = File(r)
            fun no(porque: String) { fallos.put(JSONObject().put("nombre", f.name).put("porque", porque)) }
            val pega = pega(r)
            if (pega.isNotEmpty()) { no(pega); continue }
            if (encima(f.parent!!)) continue // ya se va con su carpeta
            if (Files.isSymbolicLink(f.toPath())) { no("Es un enlace"); continue }
            if (!f.exists()) { no("Ya no está"); continue }
            // que ningún tramo de la ruta sea un enlace a otro sitio
            if (f.canonicalPath != f.path) { no("Es un enlace"); continue }
            if (if (f.isDirectory) r !in h.carpetas else f.parent !in h.carpetas) { no("No está en el análisis"); continue }
            if (f.isFile && conocidos[r]?.let(::sigue) == false) { no("Ha cambiado: analiza otra vez"); continue }
            val g = h.repetidos?.find { g -> g.any { it.ruta == r } }
            if (g != null && g.none { !encima(it.ruta) && sigue(it) }) { no("Es la última copia que queda"); continue }
            val b = if (f.isDirectory) h.carpetas.getValue(r) else f.length()
            val id = UUID.randomUUID().toString()
            val ficha = JSONObject().put("id", id).put("nombre", f.name).put("de", f.parent).put("bytes", b).put("cuando", System.currentTimeMillis())
            // primero la ficha: si algo se corta a medias, el archivo nunca queda perdido sin saber de dónde era
            apuntar(enPapelera() + ficha)
            try { Files.move(f.toPath(), File(papelera, id).toPath(), StandardCopyOption.ATOMIC_MOVE) }
            catch (e: IOException) { apuntar(enPapelera().filter { it.getString("id") != id }); no("El móvil no deja moverlo"); continue }
            idos += r; bytes += b
            avisar(avance("borrar", idos.size, bytes, r).put("p", idos.size.toDouble() / quiere.size))
        }
        synchronized(this.idos) { this.idos += idos; hecho?.let { quitar(it, idos) } } // puede haber entrado el del repaso a mitad
        tocado(idos)
        return resultado(idos.size, bytes, fallos)
    }
    private fun resultado(n: Int, bytes: Long, fallos: JSONArray) = JSONObject().put("n", n).put("bytes", bytes).put("fallos", fallos)

    private fun quitar(h: Resultado, rutas: List<String>) {
        val fuera = rutas.toSet()
        fun ido(r: String) = generateSequence(File(r)) { it.parentFile }.any { it.path in fuera }
        val todos = (h.candidatos + h.archivos).associateBy { it.ruta }
        for (r in fuera) {
            val b = h.carpetas[r] ?: todos[r]?.bytes ?: 0
            generateSequence(File(r).parentFile) { it.parentFile }.takeWhile { it.path in h.carpetas }.forEach { h.carpetas.merge(it.path, -b, Long::plus) }
        }
        for (a in todos.values) if (ido(a.ruta)) h.tipos.getValue(a.tipo).let { it[0] -= a.bytes; it[1]-- }
        h.carpetas.keys.removeAll(::ido)
        h.archivos = h.archivos.filter { !ido(it.ruta) }
        h.candidatos = h.candidatos.filter { !ido(it.ruta) }
        h.repetidos = h.repetidos?.map { g -> g.filter { !ido(it.ruta) } }?.filter { it.size > 1 }
    }

    // ---- papelera ----
    fun enPapelera(): List<JSONObject> {
        if (!indice.exists()) return emptyList()
        val a = JSONArray(indice.readText())
        return (0 until a.length()).map { a.getJSONObject(it) }
    }
    private fun apuntar(l: List<JSONObject>) {
        papelera.mkdirs()
        File(papelera, ".nomedia").createNewFile() // que la galería no enseñe lo borrado
        val nuevo = File(papelera, "indice.nuevo")
        nuevo.writeText(JSONArray(l).toString())
        Files.move(nuevo.toPath(), indice.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    }
    fun restaurar(ids: List<String>): JSONObject {
        var n = 0; var bytes = 0L; val fallos = JSONArray(); val vueltos = ArrayList<String>()
        for (x in enPapelera().filter { it.getString("id") in ids }) {
            val dir = File(x.getString("de")); val nombre = x.getString("nombre")
            var a = File(dir, nombre); var i = 1
            while (a.exists()) a = File(dir, "${nombre.substringBeforeLast('.', nombre)} (${i++})" + if ('.' in nombre) "." + nombre.substringAfterLast('.') else "")
            try {
                dir.mkdirs()
                Files.move(File(papelera, x.getString("id")).toPath(), a.toPath(), StandardCopyOption.ATOMIC_MOVE)
                apuntar(enPapelera().filter { it.getString("id") != x.getString("id") })
                n++; bytes += x.getLong("bytes"); vueltos += a.path
            } catch (e: IOException) { fallos.put(JSONObject().put("nombre", nombre).put("porque", "No se ha podido devolver")) }
        }
        tocado(vueltos)
        return resultado(n, bytes, fallos)
    }
    /** Vacía lo que lleve ahí más de tantos días (0: todo) */
    fun vaciar(dias: Int = 0, ahora: Long = System.currentTimeMillis()): JSONObject {
        var n = 0; var bytes = 0L; val fallos = JSONArray(); val quedan = ArrayList<JSONObject>()
        for (x in enPapelera()) {
            if (dias > 0 && ahora - x.getLong("cuando") < dias * DIA) { quedan += x; continue }
            val f = File(papelera, File(x.getString("id")).name)
            borrarEntero(f)
            if (f.exists()) { quedan += x; fallos.put(JSONObject().put("nombre", x.getString("nombre")).put("porque", "No se ha podido borrar")) }
            else { n++; bytes += x.getLong("bytes") }
        }
        if (n > 0) apuntar(quedan)
        return resultado(n, bytes, fallos)
    }
    /** Nunca entra en un enlace: solo quita el enlace */
    private fun borrarEntero(f: File) {
        if (Files.isDirectory(f.toPath(), LinkOption.NOFOLLOW_LINKS)) f.listFiles()?.forEach(::borrarEntero)
        try { Files.deleteIfExists(f.toPath()) } catch (e: IOException) { /* se cuenta por lo que quede */ }
    }

    // ---- limpieza ----
    private class Grupo(val id: String, val nombre: String, val que: String, val archivos: (Motor) -> List<File>)

    private fun dentro(ruta: String, vale: (File) -> Boolean = { true }): List<File> {
        val d = File(raiz, ruta)
        if (d.canonicalPath != d.path) return emptyList()
        return d.listFiles().orEmpty().filter { Files.isRegularFile(it.toPath(), LinkOption.NOFOLLOW_LINKS) && it.name != ".nomedia" && vale(it) }
    }
    private val grupos = listOf(
        Grupo("miniaturas", "Miniaturas", "Copias pequeñas de tus fotos. Se vuelven a crear solas.") { m -> listOf("DCIM", "Pictures", "Movies", "Music").flatMap { m.dentro("$it/.thumbnails") } },
        Grupo("estados", "Estados de WhatsApp", "Estados de otros que ya has visto. No toca tus chats.") { m ->
            listOf("com.whatsapp/WhatsApp", "com.whatsapp.w4b/WhatsApp Business").flatMap { m.dentro("Android/media/$it/Media/.Statuses") } },
        Grupo("restos", "Restos", "Descargas a medias y temporales de hace más de una semana.") { m ->
            m.dentro("Download") { it.extension.lowercase() in RESTOS && System.currentTimeMillis() - it.lastModified() > 7 * DIA } })

    private fun medir() = JSONArray(grupos.map { g ->
        val l = g.archivos(this)
        JSONObject().put("id", g.id).put("nombre", g.nombre).put("que", g.que).put("bytes", l.sumOf { it.length() }).put("n", l.size).put("marcado", true)
    })
    fun limpiar(ids: List<String>): JSONObject {
        var n = 0; var bytes = 0L; val fallos = JSONArray(); val idos = ArrayList<String>()
        for (g in grupos.filter { it.id in ids }) {
            var quedan = 0
            for (f in g.archivos(this)) { val b = f.length(); if (f.delete()) { n++; bytes += b; idos += f.path; hecho?.tipos?.getValue(tipoDe(f.name))?.let { it[0] = maxOf(0, it[0] - b) } } else quedan++ }
            if (quedan > 0) fallos.put(JSONObject().put("nombre", g.nombre).put("porque", "$quedan en uso: se quedan"))
        }
        hecho?.limpieza = medir()
        tocado(idos)
        return resultado(n, bytes, fallos)
    }

    companion object {
        val RAIZ = File("/storage/emulated/0")
        const val UNIDAD = "interno"
        const val PAPELERA = ".atomic-space-papelera"
        const val DIAS = 30
        private const val DIA = 86_400_000L
        private const val MINIMO = 1024L * 1024
        private const val POR_TIPO = 200
        private const val HIJOS = 60
        private const val PUNTA = 65536
        private val RESTOS = setOf("crdownload", "part", "partial", "tmp", "download")
        private val FIJAS = setOf("Android", "DCIM", "Download", "Pictures", "Movies", "Music", "Documents", "Alarms", "Audiobooks", "Notifications", "Podcasts", "Recordings", "Ringtones", "Screenshots")
        val TIPOS = listOf("videos", "fotos", "musica", "documentos", "paquetes", "apps", "otros")
        private val EXT = mapOf(
            "videos" to "mp4 mkv avi mov wmv webm m4v flv mpg mpeg ts 3gp vob",
            "fotos" to "jpg jpeg png gif webp heic heif bmp tif tiff raw cr2 cr3 nef arw dng psd svg avif",
            "musica" to "mp3 wav flac m4a aac ogg opus wma aiff mid",
            "documentos" to "pdf doc docx xls xlsx ppt pptx odt ods odp txt md csv epub mobi rtf",
            "paquetes" to "zip rar 7z tar gz tgz bz2 xz iso img dmg exe msi msix apk apks xapk deb rpm appimage",
        ).flatMap { (t, l) -> l.split(' ').map { it to t } }.toMap()
        fun tipoDe(nombre: String) = if (nombre.lastIndexOf('.') > 0) EXT[nombre.substringAfterLast('.').lowercase()] ?: "otros" else "otros"
    }
}
