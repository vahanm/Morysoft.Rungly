# Builds the Rungly app without online play (docs/android-store.md): the web build (vite --mode store), Capacitor sync,
# then Gradle. Without a switch: the test app, a debug-signed APK that installs on any phone. -Store: the Google Play
# bundle, unsigned (the user signs it). Needs Java 17 and the Android SDK (platform 36) in %LOCALAPPDATA%, as the
# studio's other Android builds; JAVA_HOME and ANDROID_HOME override them.
param([switch]$Store)
$ErrorActionPreference = 'Stop'
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\jdk17" }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not (Test-Path "$env:JAVA_HOME\bin\java.exe")) { throw "No Java 17 at $env:JAVA_HOME" }
if (-not (Test-Path "$env:ANDROID_HOME\platforms\android-36")) { throw "No Android platform 36 in $env:ANDROID_HOME" }
if (-not (Test-Path "$PSScriptRoot\node_modules\@capacitor\cli")) { throw "Run npm install in android-store first" }
Set-Location $PSScriptRoot
npm run web
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }
Set-Location "$PSScriptRoot\android"
"sdk.dir=$($env:ANDROID_HOME -replace '\\', '/')" | Set-Content -Encoding ascii local.properties
$task = if ($Store) { 'bundleRelease' } else { 'assembleDebug' }
& "$env:JAVA_HOME\bin\java.exe" -Xmx64m -Xms64m "-Dorg.gradle.appname=gradlew" -classpath "$PSScriptRoot\android\gradle\wrapper\gradle-wrapper.jar" `
  org.gradle.wrapper.GradleWrapperMain --no-daemon $task
if ($LASTEXITCODE -ne 0) { throw "Gradle build failed (exit $LASTEXITCODE)" }
$version = (Get-Content "$PSScriptRoot\..\app\package.json" -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force "$PSScriptRoot\release" | Out-Null
$built = "$PSScriptRoot\android\app\build\outputs"
if ($Store) { $from = "$built\bundle\release\app-release.aab"; $out = "$PSScriptRoot\release\rungly-store-$version-unsigned.aab" }
else { $from = "$built\apk\debug\app-debug.apk"; $out = "$PSScriptRoot\release\rungly-store-test-$version.apk" }
Copy-Item $from $out -Force
Write-Host "`nBuilt: $out"
