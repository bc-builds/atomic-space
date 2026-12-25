# Instala con la interfaz de verdad, usa la app, la actualiza y la desinstala. Deja capturas en capturas\
param([string]$Instalador)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public class V{[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);}'
New-Item -ItemType Directory -Force capturas | Out-Null
function Captura($n) {
  $r = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $b = New-Object Drawing.Bitmap $r.Width, $r.Height
  [Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size)
  $b.Save("$pwd\capturas\$n.png")
}
function Esperar($que, $s, [scriptblock]$c) {
  for ($i = 0; $i -lt $s * 2; $i++) { if (& $c) { Write-Host "ok: $que ($($i / 2) s)"; return }; Start-Sleep -Milliseconds 500 }
  Captura 'fallo'; throw "No ha pasado: $que"
}
$app = "$env:LOCALAPPDATA\Programs\Atomic Space"; $exe = "$app\Atomic Space.exe"; $datos = "$env:LOCALAPPDATA\Atomic Space"
function Ventana { Get-Process 'Atomic Space' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq 'Atomic Space' } | Select-Object -First 1 }
function Asistente { Get-Process | Where-Object { $_.MainWindowTitle -like '*Atomic Space*' -and $_.ProcessName -like 'Atomic-Space-Instalador*' } | Select-Object -First 1 }
function Instalando { @(Get-Process | Where-Object { $_.ProcessName -like 'Atomic-Space-Instalador*' -or $_.ProcessName -like 'nuevo*' }).Count -gt 0 }
function Intro { [V]::SetForegroundWindow((Asistente).MainWindowHandle) | Out-Null; Start-Sleep -Milliseconds 400; [Windows.Forms.SendKeys]::SendWait('{ENTER}') }
function Cerrar { (Ventana).CloseMainWindow() | Out-Null }
function Usar($que) { node windows/probar.mjs $que; if ($LASTEXITCODE) { Captura "fallo-$que"; throw "Ha fallado: $que" } }

# cosas que encontrar: una copia en Descargas, un temporal viejo y uno de hoy
$bajadas = "$env:USERPROFILE\Downloads"; New-Item -ItemType Directory -Force $bajadas | Out-Null
$b = New-Object byte[] 5MB; (New-Object Random).NextBytes($b)
[IO.File]::WriteAllBytes("$bajadas\atomic-a.zip", $b); [IO.File]::WriteAllBytes("$bajadas\atomic-b.zip", $b)
foreach ($n in 'viejo', 'nuevo') { $d = New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\Temp\atomic-$n"; [IO.File]::WriteAllBytes("$d\x.tmp", $b[0..3MB]) }
$hace = (Get-Date).AddDays(-30)
foreach ($f in "$env:LOCALAPPDATA\Temp\atomic-viejo\x.tmp", "$env:LOCALAPPDATA\Temp\atomic-viejo") { $i = Get-Item $f; $i.CreationTime = $hace; $i.LastWriteTime = $hace }

Start-Process $Instalador
Esperar 'se abre el instalador' 60 { Asistente }
Start-Sleep 2; Captura '1-inicio'
Intro; Start-Sleep 1; Captura '2-instalando-a'; Start-Sleep 3; Captura '2-instalando-b'
$menu = "$([Environment]::GetFolderPath('Programs'))\Atomic Space.lnk"; $escritorio = "$([Environment]::GetFolderPath('Desktop'))\Atomic Space.lnk"
Esperar 'termina de instalar' 240 { Test-Path $menu }
Start-Sleep 5; Captura '3-listo'
if (-not (Test-Path $escritorio)) { throw 'Falta el icono del escritorio' }
Intro
Esperar 'Abrir abre la app' 60 { Ventana }
Start-Sleep 4; Captura '4-app'
Cerrar; Esperar 'al cerrar la ventana se cierra' 30 { -not (Get-Process 'Atomic Space' -ErrorAction SilentlyContinue) }

# --- versión nueva, desde una lista de mentira. El instalador vacía resources\: la marca desaparece cuando ha pasado
$falsa = New-Item -ItemType Directory -Force "$env:TEMP\falsa"; Copy-Item $Instalador "$falsa\nuevo.exe"
$suma = (Get-FileHash "$falsa\nuevo.exe" -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$falsa\lista.json", (ConvertTo-Json -Depth 5 @(@{ tag_name = 'v99.0.1'; assets = @(@{ name = 'nuevo.exe'; digest = "sha256:$suma"; browser_download_url = 'http://127.0.0.1:9124/nuevo.exe' }) })))
$web = Start-Process python "-m http.server 9124 --bind 127.0.0.1 --directory `"$falsa`"" -PassThru -WindowStyle Hidden
$marca = "$app\resources\marca.txt"
try {
  Esperar 'el servidor de mentira contesta' 60 { try { (Invoke-RestMethod 'http://127.0.0.1:9124/lista.json' -TimeoutSec 5)[0].tag_name -eq 'v99.0.1' } catch { $false } }
  $env:ATOMIC_SPACE_VERSIONES = 'http://127.0.0.1:9124/lista.json'
  Remove-Item $escritorio
  Set-Content $marca x
  Start-Process $exe '--remote-debugging-port=9222'
  Usar 'boton'
  Esperar 'el botón la actualiza' 120 { -not (Test-Path $marca) }
  Esperar 'y se vuelve a abrir' 120 { -not (Instalando) -and (Ventana) }
  if (Test-Path $escritorio) { throw 'Vuelve a poner el icono quitado' }
  Start-Sleep 3; Captura '6-actualizada'
  Cerrar; Start-Sleep 5
  Esperar 'cerrada' 120 { -not (Instalando) -and -not (Get-Process 'Atomic Space' -ErrorAction SilentlyContinue) }

  Remove-Item "$datos\intentos.txt" -ErrorAction SilentlyContinue
  Set-Content $marca x
  Start-Process $exe '--remote-debugging-port=9222'
  Usar 'cerrar'; Captura '7-aviso'
  Cerrar
  Esperar 'al cerrarla se actualiza sola' 120 { -not (Test-Path $marca) }
  Esperar 'acaba' 120 { -not (Instalando) }
  Start-Sleep 3
  if (Get-Process 'Atomic Space' -ErrorAction SilentlyContinue) { throw 'Se ha vuelto a abrir sin pedirlo' }
} finally {
  Stop-Process $web -ErrorAction SilentlyContinue; $env:ATOMIC_SPACE_VERSIONES = ''
  if (Test-Path "$datos\registro.txt") { '--- registro'; Get-Content "$datos\registro.txt" }
}

# --- usarla entera; va al final porque analizar C: tarda minutos en el disco de GitHub
$env:ATOMIC_SPACE_VERSIONES = ''
$prueba = New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\Programs\Atomic Prueba"; [IO.File]::WriteAllBytes("$prueba\datos.bin", $b[0..3MB])
$clave = 'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\AtomicPrueba'
Set-Content "$prueba\quitar.cmd" "@if not `"%~1`"==`"/quitar`" exit /b 1`r`n@reg delete $clave /f`r`n@rd /s /q `"$prueba`""
$k = New-Item -Force "Registry::HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Uninstall\AtomicPrueba"
$k | Set-ItemProperty -Name DisplayName -Value 'Atomic Prueba'; $k | Set-ItemProperty -Name InstallLocation -Value "$prueba"; $k | Set-ItemProperty -Name UninstallString -Value "`"$prueba\quitar.cmd`" /quitar"
Start-Process $exe '--remote-debugging-port=9222'
Usar 'entera'; Start-Sleep 2; Captura '5-programas'
Cerrar; Esperar 'se cierra' 30 { -not (Get-Process 'Atomic Space' -ErrorAction SilentlyContinue) }

node windows/probar.mjs envejecer; if ($LASTEXITCODE) { throw 'No ha guardado el análisis' }
Start-Process $exe '--remote-debugging-port=9222'
Usar 'memoria'; Captura '8-memoria'
Cerrar; Esperar 'se cierra otra vez' 30 { -not (Get-Process 'Atomic Space' -ErrorAction SilentlyContinue) }

Start-Process "$app\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES' -Wait
Esperar 'se desinstala' 60 { -not (Test-Path $exe) }
Esperar 'no deja restos' 30 { -not (Test-Path $datos) -and -not (Test-Path $menu) }
if (-not (Test-Path "$bajadas\atomic-a.zip")) { throw 'Ha borrado algo tuyo' }
Write-Host 'TODO BIEN'
