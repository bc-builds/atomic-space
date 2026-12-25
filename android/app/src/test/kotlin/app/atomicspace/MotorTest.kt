package app.atomicspace

import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files

class MotorTest {
    private val raiz = Files.createTempDirectory("atomic").toFile().canonicalFile
    private val motor = Motor(raiz)
    private val mega = 1024 * 1024
    @After fun fin() { raiz.deleteRecursively() }
    private fun poner(r: String, n: Int, letra: Char = 'a', dias: Int = 400) = File(raiz, r).apply {
        parentFile!!.mkdirs(); writeBytes(ByteArray(n) { letra.code.toByte() }); setLastModified((System.currentTimeMillis() - dias * 86_400_000L) / 1000 * 1000) }
    private fun fallo(r: JSONObject) = r.getJSONArray("fallos").getJSONObject(0).getString("porque")

    @Test fun loQueNoSeToca() {
        File(raiz, "Android/media/com.whatsapp/WhatsApp/Media").mkdirs()
        for (r in listOf("", "/DCIM", "/DCIM/Camera", "/Download", "/Android", "/Android/data/x/y", "/Android/media/com.whatsapp", "/Android/media/com.whatsapp/WhatsApp/Media",
            "/Android/media/com.whatsapp/WhatsApp/Databases/msgstore.db", "/.ajustes/x", "/${Motor.PAPELERA}/x", "/Download/../DCIM", "/../x"))
            assertNotEquals(r, "", motor.pega(raiz.path + r))
        for (r in listOf("/system/x", "x", "/")) assertNotEquals(r, "", motor.pega(r))
        for (r in listOf("/Download/a.zip", "/Telegram", "/Android/media/com.whatsapp/WhatsApp/Media/v.mp4")) assertEquals(r, "", motor.pega(raiz.path + r))
    }
    @Test fun copiasYPapelera() {
        val buena = poner("Movies/v.mp4", 2 * mega); val copia = poner("Download/v (1).mp4", 2 * mega, dias = 500)
        val falsa = poner("Movies/f.mp4", 2 * mega); java.io.RandomAccessFile(falsa, "rw").use { it.seek(mega.toLong()); it.write(7) }
        motor.analizar(); motor.repetidos()
        val g = motor.json()!!.getJSONArray("repetidos")
        assertEquals(1, g.length()); assertEquals(2, g.getJSONObject(0).getJSONArray("copias").length())
        assertEquals("se guarda la que no está en Download", buena.path, g.getJSONObject(0).getJSONArray("copias").getJSONObject(0).getString("ruta"))
        val todas = motor.borrar(listOf(buena.path, copia.path))
        assertEquals(0, todas.getInt("n")); assertTrue(fallo(todas).contains("última copia")); assertTrue(buena.exists() && copia.exists())

        assertEquals(1, motor.borrar(listOf(copia.path)).getInt("n"))
        assertFalse(copia.exists()); assertEquals(1, motor.enPapelera().size); assertEquals(0L, motor.carpeta(raiz.path + "/Download").getLong("bytes"))
        poner("Download/v (1).mp4", 5) // el sitio está ocupado: no lo pisa
        assertEquals(1, motor.restaurar(listOf(motor.enPapelera()[0].getString("id"))).getInt("n"))
        assertEquals(5L, copia.length()); assertEquals(2L * mega, File(raiz, "Download/v (1) (1).mp4").length()); assertTrue(motor.enPapelera().isEmpty())
    }
    @Test fun treintaDias() {
        val f = poner("Telegram/a/x.zip", 2 * mega)
        motor.analizar(); motor.borrar(listOf(File(raiz, "Telegram").path, f.path))
        assertEquals(1, motor.enPapelera().size)
        assertEquals(0, motor.vaciar(30).getInt("n"))
        assertEquals(2L * mega, motor.vaciar(30, System.currentTimeMillis() + 31 * 86_400_000L).getLong("bytes"))
        assertTrue(motor.enPapelera().isEmpty())
    }
    @Test fun loCambiadoSeQueda() {
        val f = poner("Download/a.zip", 2 * mega)
        assertThrows(ErrorUsuario::class.java) { motor.borrar(listOf(f.path)) }
        motor.analizar(); poner("Download/a.zip", 2 * mega, 'b', 0)
        assertTrue(fallo(motor.borrar(listOf(f.path))).contains("cambiado")); assertTrue(f.exists())
        assertThrows(ErrorUsuario::class.java) { motor.carpeta("/etc") }
    }
    @Test fun limpieza() {
        val mini = poner("DCIM/.thumbnails/1.jpg", 1000); val media = poner("Download/x.crdownload", 1000); val reciente = poner("Download/y.crdownload", 1000, dias = 1)
        val foto = poner("DCIM/Camera/f.jpg", 1000)
        File(raiz, "Pictures").mkdirs(); Files.createSymbolicLink(File(raiz, "Pictures/.thumbnails").toPath(), foto.parentFile!!.toPath())
        motor.analizar()
        assertEquals(2000L, motor.limpiar(listOf("miniaturas", "estados", "restos")).getLong("bytes"))
        assertFalse(mini.exists() || media.exists()); assertTrue(reciente.exists() && foto.exists())
    }
    @Test fun versiones() {
        fun hay(tag: String, resto: String) = Novedad.elegir(JSONObject("""{"tag_name":"$tag","assets":[{"name":"x.exe"},$resto]}"""), "0.1.9")?.version
        val apk = """{"name":"a.apk","digest":"sha256:ab","browser_download_url":"u"}"""
        assertEquals("0.1.10", hay("v0.1.10", apk)); assertNull(hay("v0.1.9", apk)); assertNull(hay("v0.1.10", """{"name":"a.apk","digest":null}"""))
    }
    @Test fun seAcuerdaDeLaUltimaVez() {
        val f = File(raiz.parentFile, raiz.name + ".gz")
        try {
            val a = poner("Movies/v.mp4", 2 * mega); val b = poner("Download/v.mp4", 2 * mega); val z = poner("Download/z.zip", 3 * mega)
            Motor(raiz, memoria = { f }).apply { analizar(); repetidos(); guardar() }
            val m = Motor(raiz, memoria = { f })
            assertNull(m.json()); assertTrue(m.recordar()); assertFalse("ya lo tiene", m.recordar())
            assertEquals(3, m.json()!!.getInt("n")); assertEquals(5L * mega, m.carpeta(raiz.path + "/Download").getLong("bytes"))
            assertTrue(fallo(m.borrar(listOf(a.path, b.path))).contains("última copia"))
            m.analizar(true)
            assertEquals("los repetidos siguen valiendo", 1, m.json()!!.getJSONArray("repetidos").length())
            assertEquals(1, m.borrar(listOf(z.path)).getInt("n")); assertEquals(2L * mega, m.carpeta(raiz.path + "/Download").getLong("bytes"))
            f.writeText("roto"); assertFalse(Motor(raiz, memoria = { f }).recordar()); assertFalse(f.exists())
        } finally { f.delete() }
    }
}
