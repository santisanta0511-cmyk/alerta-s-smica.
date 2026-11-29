# Alerta Sísmica → APK independiente

Este proyecto convierte tu app en un APK que **no depende de Netlify ni de ningún servidor tuyo**:

- El globo (`globe.gl`) y sus texturas se **guardan dentro del APK**.
- Las alertas con la app cerrada las hace un **servicio de Android en tu teléfono**: revisa el USGS cada minuto, calcula la intensidad en tu ubicación y suena la sirena + notificación. Con la misma lógica que `app.js`.
- Lo único externo son los **datos**: el feed del USGS (sismos) y OpenStreetMap/Nominatim (nombre del lugar al usar GPS).

## Cómo obtener el APK (sin instalar nada en tu computador)

El APK se compila gratis en GitHub, en la nube:

1. Crea una cuenta en **github.com** (gratis).
2. Pulsa **New repository**, ponle un nombre (ej. `alerta-sismica`) y créalo (puede ser privado).
3. En el repositorio: **Add file → Upload files** y arrastra **todo el contenido** de esta carpeta (incluida la carpeta `.github`; si tu sistema la oculta, mira el paso 4). Pulsa **Commit changes**.
4. Si no se subió `.github/workflows/build-apk.yml`: **Add file → Create new file**, escribe como nombre `.github/workflows/build-apk.yml`, pega el contenido de `COPIAR-build-apk.yml` y confirma.
5. Ve a la pestaña **Actions → Crear APK → Run workflow**. Tarda unos 5–10 minutos.
6. Cuando termine con ✅, entra a esa ejecución y descarga **AlertaSismica-APK** (abajo, en *Artifacts*). Descomprímelo: dentro está `app-debug.apk`.
7. Pasa el APK al celular, ábrelo y acepta "instalar apps de orígenes desconocidos".

Si sale ❌, abre el paso que falló, copia el error y envíamelo: lo corregimos.

## Al instalar
1. Abre la app → ⚙ → **Alertas con la app cerrada** → **Activar**.
2. Acepta el permiso de **notificaciones**.
3. Acepta el aviso para **no restringir la batería** (importante: sin esto Android puede detener el servicio).
4. Pulsa **Probar con la app cerrada** y deslízala fuera de recientes: en 10 s debe sonar y llegar la notificación.
5. Activa "Actualizar si me muevo" / el GPS para que la ubicación guardada esté al día.

## Límites reales
- **Marcas como Xiaomi, Huawei, Oppo, Vivo, Samsung** matan servicios en segundo plano de forma agresiva. Además de la batería, activa el **"inicio automático"** y deja la app "sin restricciones" en los ajustes de la app.
- La ubicación en segundo plano es **la última guardada** (la de la última vez que abriste la app), no se lee el GPS con la app cerrada.
- La sirena usa el **volumen de alarma** del teléfono; si está en 0 o en "No molestar", no sonará.
- Se revisa cada 60 s y el USGS publica con minutos de retraso: es un aviso de eventos **ya registrados**, no predice terremotos ni sustituye las alertas oficiales de tu país.
- Es un APK de pruebas (firmado con clave de depuración), válido para uso personal. Para subirlo a Google Play habría que firmarlo con tu propia clave.
