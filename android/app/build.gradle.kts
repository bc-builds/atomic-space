import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// La clave de firma no va en el repo: se lee de android/firma.properties si existe.
val firma = rootProject.file("firma.properties").takeIf { it.exists() }
    ?.let { f -> Properties().apply { f.inputStream().use(::load) } }

android {
    namespace = "app.atomicspace"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.atomicspace"
        minSdk = 30
        targetSdk = 34
        // GitHub Actions pone su número: 0.1.1, 0.1.2… Las compiladas a mano son 0.1
        val compilacion = (findProperty("compilacion") as String?)?.toInt()
        versionCode = compilacion?.let { 1000 + it } ?: 1
        versionName = "0.1" + (compilacion?.let { ".$it" } ?: "")
        buildConfigField("String", "REPOSITORIO", "\"${findProperty("repositorio") ?: ""}\"")
    }
    // La interfaz es la misma que la del ordenador. Antes hay que montarla: npm run build
    sourceSets["main"].assets.srcDirs("../../dist/ui")
    buildFeatures.buildConfig = true

    if (firma != null) signingConfigs.create("propia") {
        storeFile = rootProject.file(firma.getProperty("archivo"))
        storePassword = firma.getProperty("clave")
        keyAlias = firma.getProperty("alias")
        keyPassword = firma.getProperty("clave")
    }
    buildTypes.getByName("release") {
        isMinifyEnabled = false
        signingConfig = signingConfigs.findByName("propia") ?: signingConfigs.getByName("debug")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions.jvmTarget = "17"
}

tasks.named("preBuild") {
    doFirst { check(file("../../dist/ui/app.js").exists()) { "Falta la interfaz: ejecuta antes «npm run build» en la carpeta del proyecto." } }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
