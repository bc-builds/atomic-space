package app.atomicspace

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Versiones nuevas: mira en GitHub, baja el APK, comprueba que es el publicado y lo instala. */
object Novedad {
    class Nueva(val version: String, val url: String, val sha256: String)
    /** La que ya está bajada, a falta de instalarla */
    @Volatile var lista: Nueva? = null
        private set

    private fun <T> pedir(url: String, f: (HttpURLConnection) -> T): T {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 30_000
            return f(c)
        } finally { c.disconnect() }
    }

    fun buscar(): Nueva? {
        if (BuildConfig.REPOSITORIO.isEmpty()) return null
        val ultima = pedir("https://api.github.com/repos/${BuildConfig.REPOSITORIO}/releases/latest") { c ->
            c.setRequestProperty("Accept", "application/vnd.github+json")
            when (c.responseCode) {
                200 -> JSONObject(c.inputStream.bufferedReader().readText())
                404 -> null // aún no hay ninguna publicada
                else -> throw IOException("GitHub contesta ${c.responseCode}")
            }
        } ?: return null
        return elegir(ultima, BuildConfig.VERSION_NAME)
    }

    fun elegir(ultima: JSONObject, mia: String): Nueva? {
        val version = ultima.getString("tag_name").removePrefix("v")
        if (!esMasNueva(version, mia)) return null
        val adjuntos = ultima.getJSONArray("assets")
        val apk = (0 until adjuntos.length()).map { adjuntos.getJSONObject(it) }.firstOrNull { it.getString("name").endsWith(".apk") } ?: return null
        val suma = apk.optString("digest").takeIf { it.startsWith("sha256:") } ?: return null
        return Nueva(version, apk.getString("browser_download_url"), suma.removePrefix("sha256:"))
    }

    private fun archivo(c: Context) = File(c.cacheDir, "nueva.apk")

    @Synchronized
    fun bajar(c: Context, n: Nueva) {
        if (lista?.version == n.version) return
        val medio = File(c.cacheDir, "nueva.medio")
        pedir(n.url) { con ->
            if (con.responseCode != 200) throw IOException("No baja: ${con.responseCode}")
            con.inputStream.use { de -> medio.outputStream().use { de.copyTo(it) } }
        }
        if (suma(medio) != n.sha256) { medio.delete(); throw IOException("El APK bajado no es el publicado") }
        if (!medio.renameTo(archivo(c))) throw IOException("No se puede guardar")
        lista = n
    }

    private fun suma(f: File): String {
        val d = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { e -> val b = ByteArray(65536); while (true) { val n = e.read(b); if (n < 0) break; d.update(b, 0, n) } }
        return d.digest().joinToString("") { "%02x".format(it) }
    }

    /** Android pregunta la primera vez; después, si la app ya se instaló a sí misma, puede no hacerlo. */
    fun instalar(c: Context) {
        val apk = archivo(c)
        if (lista == null || !apk.exists()) { lista = null; throw ErrorUsuario("No está bajada. Busca la actualización otra vez.") }
        val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        p.setAppPackageName(c.packageName)
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val pi = c.packageManager.packageInstaller
        pi.openSession(pi.createSession(p)).use { s ->
            s.openWrite("apk", 0, apk.length()).use { a -> apk.inputStream().use { it.copyTo(a) }; s.fsync(a) }
            val marca = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            s.commit(PendingIntent.getBroadcast(c, 1, Intent(c, Instalacion::class.java), marca).intentSender)
        }
    }

    fun esMasNueva(a: String, b: String): Boolean {
        fun n(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
        val x = n(a)
        val y = n(b)
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d > 0
        }
        return false
    }
}

/** Lo que va diciendo Android mientras instala */
class Instalacion : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (val estado = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val pregunta = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                c.startActivity(pregunta.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> {}
            else -> {
                Log.e("Atomic Space", "instalar: $estado ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                val texto = if (estado == PackageInstaller.STATUS_FAILURE_CONFLICT) "La firma no coincide: desinstala esta e instala la nueva a mano" else "No se ha podido actualizar"
                Toast.makeText(c, texto, Toast.LENGTH_LONG).show()
            }
        }
    }
}
