# Builds the test APK that carries the whole app (docs/android-offline.md): the web build (vite --mode android),
# Capacitor sync, then a debug-signed APK that installs on any phone. Needs Java 17 and the Android SDK (platform 36)
# in %LOCALAPPDATA%, as the studio's other Android builds; JAVA_HOME and ANDROID_HOME override them.
$ErrorActionPreference = 'Stop'
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\jdk17" }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not (Test-Path "$env:JAVA_HOME\bin\java.exe")) { throw "No Java 17 at $env:JAVA_HOME" }
if (-not (Test-Path "$env:ANDROID_HOME\platforms\android-36")) { throw "No Android platform 36 in $env:ANDROID_HOME" }
Set-Location $PSScriptRoot
# Native push needs the Firebase file of this Android app (docs/android-offline.md, Notifications); without it the
# app has no notifications switch.
if (Test-Path "$PSScriptRoot\android\app\google-services.json") { $env:VITE_PUSH = '1'; Write-Host 'Notifications: on' }
else { $env:VITE_PUSH = '0'; Write-Host 'Notifications: off (no android\app\google-services.json)' }
npm run web
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }
Set-Location "$PSScriptRoot\android"
"sdk.dir=$($env:ANDROID_HOME -replace '\\', '/')" | Set-Content -Encoding ascii local.properties
& "$env:JAVA_HOME\bin\java.exe" -Xmx64m -Xms64m "-Dorg.gradle.appname=gradlew" -classpath "$PSScriptRoot\android\gradle\wrapper\gradle-wrapper.jar" `
  org.gradle.wrapper.GradleWrapperMain --no-daemon assembleDebug
if ($LASTEXITCODE -ne 0) { throw "Gradle build failed (exit $LASTEXITCODE)" }
$version = (Get-Content "$PSScriptRoot\..\app\package.json" -Raw | ConvertFrom-Json).version
$out = "$PSScriptRoot\release\rungly-apk-test-$version.apk"
New-Item -ItemType Directory -Force "$PSScriptRoot\release" | Out-Null
Copy-Item "$PSScriptRoot\android\app\build\outputs\apk\debug\app-debug.apk" $out -Force
Write-Host "`nBuilt: $out"
