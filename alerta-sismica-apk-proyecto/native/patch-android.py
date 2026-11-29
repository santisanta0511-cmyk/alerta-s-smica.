#!/usr/bin/env python3
"""Integra el código nativo (servicio, plugin, iconos, permisos) en el proyecto android/ que genera Capacitor."""
import pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANDROID = ROOT / "android"
APP_ID = "com.alertasismica.app"
SRC = ANDROID / "app" / "src" / "main"

if not SRC.exists():
    sys.exit("No existe android/app/src/main: ejecuta antes 'npx cap add android'")

# 1) Código Java (MainActivity de Capacitor se reemplaza por la nuestra)
java_dir = SRC / "java" / pathlib.Path(*APP_ID.split("."))
java_dir.mkdir(parents=True, exist_ok=True)
for f in (ROOT / "native" / "java").glob("*.java"):
    shutil.copy(f, java_dir / f.name)
print("Java copiado a", java_dir)

# 2) Iconos: se elimina el icono adaptable de Capacitor y se usan los PNG propios
shutil.rmtree(SRC / "res" / "mipmap-anydpi-v26", ignore_errors=True)
for d in (ROOT / "native" / "res").iterdir():
    dest = SRC / "res" / d.name
    dest.mkdir(parents=True, exist_ok=True)
    for f in d.iterdir():
        shutil.copy(f, dest / f.name)

# 3) AndroidManifest: permisos, servicio y receptor de arranque
manifest = SRC / "AndroidManifest.xml"
xml = manifest.read_text(encoding="utf-8")
if "QuakeService" not in xml:
    perms = "\n".join(
        f'    <uses-permission android:name="android.permission.{p}" />'
        for p in [
            "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_SPECIAL_USE",
            "RECEIVE_BOOT_COMPLETED", "WAKE_LOCK", "VIBRATE", "ACCESS_FINE_LOCATION",
            "ACCESS_COARSE_LOCATION", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "INTERNET",
        ]
        if f'android.permission.{p}"' not in xml
    )
    components = f"""
        <service
            android:name="{APP_ID}.QuakeService"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="earthquake_monitoring" />
        </service>

        <receiver android:name="{APP_ID}.BootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
"""
    xml, n = re.subn(r"</application>", components + "    </application>", xml, count=1)
    assert n == 1, "No se encontró </application> en AndroidManifest.xml"
    xml, n = re.subn(r"(\s*)<application", "\n" + perms + r"\n\1<application", xml, count=1)
    assert n == 1, "No se encontró <application en AndroidManifest.xml"
    xml = xml.replace('android:label="@string/app_name"', 'android:label="@string/app_name"', 1)
    manifest.write_text(xml, encoding="utf-8")
    print("AndroidManifest.xml actualizado")
else:
    print("AndroidManifest.xml ya estaba actualizado")
