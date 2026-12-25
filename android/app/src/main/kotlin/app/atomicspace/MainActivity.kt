package app.atomicspace

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AppOpsManager
import android.app.usage.StorageStatsManager
import android.app.usage.UsageStatsManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Process
import android.os.storage.StorageManager
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : Activity() {
    private lateinit var web: WebView
    private val hilos = Executors.newCachedThreadPool()
    private val motor = Motor(Motor.RAIZ, { js("window.avanzar && avanzar($it)") }, { l ->
        // que la galería se entere de lo que se ha ido o ha vuelto
        if (l.isNotEmpty()) MediaScannerConnection.scanFile(applicationContext, l.toTypedArray(), null, null)
    }, { File(filesDir, "analisis.json.gz") })
    private val repasado = AtomicBoolean()
    @Volatile private var repasando = false
    private val trabajo = Any()
    @Volatile private var medidas: List<JSONObject> = emptyList()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        web = WebView(this).apply {
            setBackgroundColor(0xFF000000.toInt())
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.textZoom = 100
            webViewClient = Cliente()
            addJavascriptInterface(Puente(), "Nativo")
            loadUrl("$ORIGEN/index.html")
        }
        setContentView(web)
        hilos.execute {
            if (Environment.isExternalStorageManager()) try { synchronized(trabajo) { motor.vaciar(Motor.DIAS) } } catch (e: Exception) { Log.e(TAG, "papelera", e) }
            try { Novedad.buscar()?.let(::bajar) } catch (e: Exception) { Log.w(TAG, "sin mirar versiones", e) }
        }
    }

    private fun bajar(n: Novedad.Nueva) { Novedad.bajar(applicationContext, n); js("window.cambiar && cambiar()") }

    private fun buscarVersion(): String {
        val n = try { Novedad.buscar() } catch (e: IOException) { throw ErrorUsuario("No he podido mirar si hay versión nueva. Revisa tu conexión y prueba otra vez.") }
        if (n == null) return "Tienes la última versión: la ${BuildConfig.VERSION_NAME}."
        if (Novedad.lista?.version == n.version) return "La ${n.version} ya está bajada."
        hilos.execute { try { bajar(n) } catch (e: Exception) { Log.e(TAG, "bajar", e) } }
        return "Bajando la ${n.version}. Te aviso aquí cuando esté."
    }

    // se vuelve de dar un permiso o de desinstalar algo
    override fun onResume() {
        super.onResume()
        hilos.execute { medirApps(); js("window.cambiar && cambiar()") }
    }

    @Deprecated("Basta para una sola pantalla")
    override fun onBackPressed() {
        web.evaluateJavascript("atras()") { if (it != "true") moveTaskToBack(true) }
    }

    override fun onDestroy() {
        motor.cancelar()
        hilos.shutdown()
        web.destroy()
        super.onDestroy()
    }

    private fun js(codigo: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(codigo, null) }

    /** Sirve la interfaz desde el APK y no deja navegar a ningún otro sitio. */
    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true

        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
            val archivo = r.url.path.orEmpty().removePrefix("/")
            val tipo = when (archivo.substringAfterLast('.')) {
                "html" -> "text/html"
                "css" -> "text/css"
                "js" -> "text/javascript"
                "svg" -> "image/svg+xml"
                "ttf" -> "font/ttf"
                else -> "application/octet-stream"
            }
            return try {
                if (!r.url.toString().startsWith("$ORIGEN/")) throw IOException()
                WebResourceResponse(tipo, "utf-8", assets.open(archivo))
            } catch (e: IOException) {
                WebResourceResponse("text/plain", "utf-8", 404, "No existe", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }
    }

    private inner class Puente {
        @JavascriptInterface
        fun pedir(n: Int, que: String, x: String) {
            hilos.execute {
                val r = JSONObject()
                try {
                    r.put("valor", atender(que, JSONObject(x)) ?: JSONObject.NULL)
                } catch (e: Exception) {
                    if (e !is ErrorUsuario) Log.e(TAG, que, e)
                    r.put("error", (e as? ErrorUsuario)?.message ?: "Algo ha fallado.")
                }
                js("responder($n, $r)")
            }
        }
    }

    /** Al abrir se ve lo de la última vez y, si ya tiene un rato, se rehace por detrás. Sin el cerrojo: mientras tanto se puede seguir usando */
    private fun recordar() {
        if (!repasado.compareAndSet(false, true) || !motor.recordar() || System.currentTimeMillis() - motor.cuando < 3_600_000L) return
        repasando = true
        hilos.execute {
            try { motor.analizar(true); synchronized(trabajo) { motor.guardar() } } catch (e: Exception) { Log.e(TAG, "repasar", e) }
            repasando = false
            js("window.cambiar && cambiar()")
        }
    }

    private fun lista(a: JSONArray) = (0 until a.length()).map { a.getString(it) }

    private fun atender(que: String, x: JSONObject): Any? = when (que) {
        "estado" -> estado()
        "cancelar" -> { motor.cancelar(); null }
        "permiso" -> { permiso(x.getString("cual")); null }
        "mostrar" -> { abrir(File(x.getString("ruta"))); null }
        "desinstalar" -> { ir(Intent(Intent.ACTION_DELETE, Uri.fromParts("package", x.getString("paquete"), null))); null }
        // Android enseña su propia pregunta antes de vaciar nada
        "cacheApps" -> { conAcceso(); runOnUiThread { @Suppress("DEPRECATION") try { startActivityForResult(Intent(StorageManager.ACTION_CLEAR_APP_CACHE), 1) } catch (e: ActivityNotFoundException) { ajustes() } }; null }
        "buscarVersion" -> buscarVersion()
        "actualizar" -> { Novedad.instalar(applicationContext); null }
        else -> { conAcceso(); synchronized(trabajo) { val r = when (que) {
            "analizar" -> { medirApps(); motor.analizar(); null }
            "repetidos" -> { motor.repetidos(); null }
            "carpeta" -> motor.carpeta(x.getString("ruta"))
            "limpiar" -> motor.limpiar(lista(x.getJSONArray("ids")))
            "borrar" -> motor.borrar(lista(x.getJSONArray("rutas")))
            "restaurar" -> motor.restaurar(lista(x.getJSONArray("ids")))
            "vaciar" -> motor.vaciar()
            else -> throw ErrorUsuario("No sé hacer eso.")
        }; if (que != "carpeta") motor.guardar(); r } }
    }

    private fun conAcceso() { if (!Environment.isExternalStorageManager()) throw ErrorUsuario("Falta el permiso de archivos. Dáselo desde Inicio.") }

    private fun estado(): JSONObject {
        val s = getSystemService(StorageStatsManager::class.java)
        val acceso = Environment.isExternalStorageManager()
        if (acceso) synchronized(repasado) { recordar() }
        return JSONObject().put("plataforma", "android").put("demo", false).put("version", BuildConfig.VERSION_NAME).put("novedad", Novedad.lista?.version ?: "")
            .put("unidades", JSONArray().put(JSONObject().put("id", Motor.UNIDAD).put("nombre", "Este móvil")
                .put("total", s.getTotalBytes(StorageManager.UUID_DEFAULT)).put("libre", s.getFreeBytes(StorageManager.UUID_DEFAULT))))
            .put("repasando", repasando).put("permiso", acceso).put("permisoApps", usoPermitido())
            .put("analisis", (if (acceso) motor.json() else null) ?: JSONObject.NULL)
            .put("apps", JSONArray(medidas)).put("papelera", JSONArray(if (acceso) motor.enPapelera().sortedByDescending { it.getLong("cuando") } else emptyList<JSONObject>()))
    }

    private fun usoPermitido(): Boolean {
        val m = getSystemService(AppOpsManager::class.java).unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), packageName)
        return m == AppOpsManager.MODE_ALLOWED
    }

    private fun medirApps() {
        if (!usoPermitido()) return
        val s = getSystemService(StorageStatsManager::class.java)
        val hoy = System.currentTimeMillis()
        val uso = getSystemService(UsageStatsManager::class.java).queryAndAggregateUsageStats(hoy - 365 * 86_400_000L, hoy)
        var total = 0L
        val propias = ArrayList<JSONObject>()
        for (a in packageManager.getInstalledApplications(0)) try {
            val q = s.queryStatsForPackage(a.storageUuid, a.packageName, Process.myUserHandle())
            val b = q.appBytes + q.dataBytes // la caché ya va dentro de los datos
            total += b
            if (a.flags and ApplicationInfo.FLAG_SYSTEM == 0 && a.packageName != packageName)
                propias += JSONObject().put("paquete", a.packageName).put("nombre", a.loadLabel(packageManager).toString()).put("bytes", b).put("cache", q.cacheBytes)
                    .put("usada", uso[a.packageName]?.lastTimeUsed ?: 0)
        } catch (e: Exception) { /* desinstalada justo ahora */ }
        motor.apps = total
        medidas = propias.sortedByDescending { it.getLong("bytes") }
    }

    private fun permiso(cual: String) {
        val mia = Uri.fromParts("package", packageName, null)
        val intentos = if (cual == "archivos") listOf(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, mia), Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        else listOf(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, mia), Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        runOnUiThread { intentos.any { try { startActivity(it); true } catch (e: ActivityNotFoundException) { false } } }
    }
    private fun ajustes() = ir(Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS))
    private fun ir(i: Intent) = runOnUiThread { try { startActivity(i) } catch (e: ActivityNotFoundException) { Log.w(TAG, "nadie abre $i") } }

    private fun abrir(f: File) {
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(Prestar.uri(f), Prestar.tipo(f.path)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (packageManager.resolveActivity(i, 0) == null) throw ErrorUsuario("No tienes ninguna app que abra esto.")
        ir(i)
    }

    companion object {
        private const val TAG = "Atomic Space"
        private const val ORIGEN = "https://atomicspace.invalid"
    }
}
