package com.alertasismica.app;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Servicio en primer plano: revisa el USGS cada minuto y avisa con sirena + notificación
 * aunque la app esté cerrada. Usa las mismas reglas que app.js / safety.js.
 */
public class QuakeService extends Service {
  static final String ACTION_SILENCE = "com.alertasismica.app.SILENCE";
  static final String ACTION_TEST = "com.alertasismica.app.TEST";
  static volatile boolean running = false;
  static volatile boolean appForeground = false;

  private static final String TAG = "AlertaSismica";
  private static final String FEED = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson";
  private static final int NOTIF_ID = 1;
  private static final long POLL_SECONDS = 60;
  private static final int MAX_AGE_MIN = 60; // igual que ALERT_MAX_AGE_MIN
  private static final int SIREN_MAX_AGE_MIN = 15; // igual que SOUND_MAX_AGE_MIN
  private static final String[] ROMAN = {"I", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"};

  private static final class Quake {
    String id;
    double mag;
    String place;
    long time;
    boolean tsunami;
    double lat;
    double lon;
    double depth = Double.NaN;
  }

  private ScheduledExecutorService ex;
  private AudioTrack track;
  private final Object sirenLock = new Object();

  @Override
  public void onCreate() {
    super.onCreate();
    running = true;
    Notification n = QuakeNotifier.service(this);
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
    } else {
      startForeground(NOTIF_ID, n);
    }
    ex = Executors.newSingleThreadScheduledExecutor();
    ex.scheduleWithFixedDelay(this::pollSafe, 0, POLL_SECONDS, TimeUnit.SECONDS);
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    String action = intent == null ? null : intent.getAction();
    if (ACTION_SILENCE.equals(action)) {
      stopSiren();
    } else if (ACTION_TEST.equals(action)) {
      try {
        ex.schedule(this::sendTest, 10, TimeUnit.SECONDS);
      } catch (RejectedExecutionException ignored) {
        /* servicio deteniéndose */
      }
    }
    return START_STICKY;
  }

  @Override
  public void onDestroy() {
    running = false;
    if (ex != null) ex.shutdownNow();
    stopSiren();
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  /* ---------------- Revisión del USGS ---------------- */

  private void pollSafe() {
    PowerManager.WakeLock wl = null;
    try {
      PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
      wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "alertasismica:poll");
      wl.acquire(60_000L);
      if (!QuakeConfig.isEnabled(this)) {
        stopSelf();
        return;
      }
      poll();
    } catch (Throwable t) {
      Log.w(TAG, "No se pudo revisar el USGS", t); // sin conexión, etc.: se reintenta en 1 minuto
    } finally {
      try {
        if (wl != null && wl.isHeld()) wl.release();
      } catch (Throwable ignored) {
        /* ya liberado */
      }
    }
  }

  private void poll() throws Exception {
    JSONArray feats = new JSONObject(download()).getJSONArray("features");
    SharedPreferences sp = QuakeConfig.sp(this);
    boolean primed = sp.getBoolean("primed", false);
    LinkedHashSet<String> seen = loadSeen(sp);
    QuakeConfig cfg = QuakeConfig.load(this);

    List<Quake> fresh = new ArrayList<>();
    for (int i = 0; i < feats.length(); i++) {
      Quake q = parse(feats.optJSONObject(i));
      if (q == null || seen.contains(q.id)) continue;
      seen.add(q.id);
      if (primed) fresh.add(q); // la primera vez solo se memoriza lo que ya existía
    }
    saveSeen(sp, seen);
    sp.edit().putBoolean("primed", true).apply();

    Collections.sort(fresh, (a, b) -> Long.compare(a.time, b.time));
    for (Quake q : fresh) handle(q, cfg, false);
  }

  private String download() throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(FEED).openConnection();
    try {
      c.setConnectTimeout(15000);
      c.setReadTimeout(20000);
      c.setRequestProperty("Accept", "application/json");
      c.setRequestProperty("Cache-Control", "no-cache");
      int code = c.getResponseCode();
      if (code != 200) throw new IOException("HTTP " + code);
      try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
        StringBuilder sb = new StringBuilder();
        char[] buf = new char[8192];
        int n;
        while ((n = r.read(buf)) > 0) sb.append(buf, 0, n);
        return sb.toString();
      }
    } finally {
      c.disconnect();
    }
  }

  private static Quake parse(JSONObject f) {
    try {
      if (f == null) return null;
      JSONObject p = f.optJSONObject("properties");
      JSONObject g = f.optJSONObject("geometry");
      if (p == null || g == null || p.isNull("mag")) return null;
      JSONArray c = g.getJSONArray("coordinates");
      Quake q = new Quake();
      q.id = f.getString("id");
      q.mag = p.getDouble("mag");
      q.place = p.optString("place", "Ubicación desconocida");
      q.time = p.getLong("time");
      q.tsunami = p.optInt("tsunami", 0) == 1;
      q.lon = c.getDouble(0);
      q.lat = c.getDouble(1);
      if (c.length() > 2 && !c.isNull(2)) q.depth = c.getDouble(2);
      return q;
    } catch (Exception e) {
      return null;
    }
  }

  private static LinkedHashSet<String> loadSeen(SharedPreferences sp) {
    LinkedHashSet<String> set = new LinkedHashSet<>();
    String raw = sp.getString("seen", "");
    if (raw != null && !raw.isEmpty()) Collections.addAll(set, raw.split("\n"));
    return set;
  }

  private static void saveSeen(SharedPreferences sp, LinkedHashSet<String> seen) {
    List<String> all = new ArrayList<>(seen);
    if (all.size() > 800) all = all.subList(all.size() - 800, all.size());
    StringBuilder sb = new StringBuilder();
    for (String id : all) {
      if (sb.length() > 0) sb.append('\n');
      sb.append(id);
    }
    sp.edit().putString("seen", sb.toString()).apply();
  }

  /* ---------------- Reglas de aviso (igual que la app web) ---------------- */

  private void handle(Quake q, QuakeConfig cfg, boolean test) {
    double dist = haversineKm(cfg.lat, cfg.lon, q.lat, q.lon);
    double depth = !Double.isNaN(q.depth) && q.depth > 0 ? q.depth : 10;
    double hypo = Math.max(5, Math.sqrt(dist * dist + depth * depth));
    double mmi = Math.min(12, Math.max(1, 1.5 * q.mag - 3.5 * Math.log10(hypo) + 2.5));
    boolean reach = mmi >= 2.5;
    double ageMin = (System.currentTimeMillis() - q.time) / 60000.0;

    // Avisa si supera la magnitud mínima o si puede sentirse donde estás (y es reciente)
    if (!test && !((q.mag >= cfg.minMag || mmi >= 3.5) && ageMin <= MAX_AGE_MIN)) return;

    boolean wantNotify = test || (cfg.notify && ("all".equals(cfg.notifMode) || reach));
    boolean wantSiren = (test || cfg.sound)
        && (test || "all".equals(cfg.soundMode) || reach)
        && (test || ageMin <= SIREN_MAX_AGE_MIN)
        && !appForeground; // con la app abierta suena la sirena de la propia app
    if (!wantNotify && !wantSiren) return;

    String title = (test ? "[PRUEBA] " : "")
        + String.format(Locale.US, "Sismo M%.1f", q.mag)
        + " · " + (reach ? "puede sentirse en tu ubicación" : "lejos de tu ubicación");
    StringBuilder body = new StringBuilder(q.place);
    body.append('\n').append(Math.round(dist)).append(" km al ")
        .append(direction(cfg.lat, cfg.lon, q.lat, q.lon)).append(" de ").append(cfg.place);
    body.append("\nHora: ").append(new SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(new Date(q.time)))
        .append(" (").append(timeAgo(q.time)).append(')');
    body.append("\nIntensidad estimada aquí: ").append(levelLabel(mmi))
        .append(" (").append(ROMAN[Math.min(12, Math.max(1, (int) Math.round(mmi)))]).append(')');
    body.append("\nProfundidad: ")
        .append(Double.isNaN(q.depth) ? "N/D" : Math.round(q.depth) + " km");
    if (q.tsunami) body.append("\nPosible alerta de tsunami: consulta fuentes oficiales");
    if (reach && mmi >= 3.5) body.append("\nAgáchate, cúbrete y sujétate si sientes movimiento");

    String channel = (wantSiren || appForeground) ? QuakeNotifier.CH_SILENT : QuakeNotifier.CH_NOTIFY;
    QuakeNotifier.alert(this, q.id.hashCode(), title, body.toString(), channel, wantSiren);
    if (wantSiren) {
      startSiren(test ? 6 : (mmi >= 4.5 ? 20 : 12), cfg.volume, mmi >= 3.5 || test);
    }
  }

  private void sendTest() {
    try {
      QuakeConfig cfg = QuakeConfig.load(this);
      Quake q = new Quake();
      q.id = "prueba-" + System.currentTimeMillis();
      q.mag = 5.4;
      q.place = "PRUEBA: evento de ejemplo";
      q.time = System.currentTimeMillis();
      q.lat = Math.min(90, cfg.lat + 0.6);
      q.lon = cfg.lon;
      q.depth = 15;
      handle(q, cfg, true);
    } catch (Throwable t) {
      Log.w(TAG, "Fallo en la prueba", t);
    }
  }

  private static String levelLabel(double mmi) {
    if (mmi >= 7.5) return "Severo";
    if (mmi >= 6.5) return "Muy fuerte";
    if (mmi >= 5.5) return "Fuerte";
    if (mmi >= 4.5) return "Moderado";
    if (mmi >= 3.5) return "Leve";
    if (mmi >= 2.5) return "Débil";
    return "No perceptible";
  }

  private static String timeAgo(long ms) {
    long s = Math.max(0, (System.currentTimeMillis() - ms) / 1000);
    if (s < 5) return "ahora";
    if (s < 60) return "hace " + s + " s";
    long m = s / 60;
    if (m < 60) return "hace " + m + " min";
    return "hace " + (m / 60) + " h " + (m % 60) + " min";
  }

  private static double haversineKm(double lat1, double lon1, double lat2, double lon2) {
    double dLat = Math.toRadians(lat2 - lat1);
    double dLon = Math.toRadians(lon2 - lon1);
    double a = Math.pow(Math.sin(dLat / 2), 2)
        + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dLon / 2), 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private static String direction(double lat1, double lon1, double lat2, double lon2) {
    double dLon = Math.toRadians(lon2 - lon1);
    double y = Math.sin(dLon) * Math.cos(Math.toRadians(lat2));
    double x = Math.cos(Math.toRadians(lat1)) * Math.sin(Math.toRadians(lat2))
        - Math.sin(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.cos(dLon);
    double deg = (Math.toDegrees(Math.atan2(y, x)) + 360) % 360;
    String[] names = {"norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"};
    return names[(int) Math.round(deg / 45) % 8];
  }

  /* ---------------- Sirena (sintetizada, sin archivos de audio) ---------------- */

  private void startSiren(int seconds, double volume, boolean urgent) {
    synchronized (sirenLock) {
      stopSirenLocked();
      try {
        final int rate = 22050;
        final int n = rate * seconds;
        short[] buf = new short[n];
        double period = urgent ? 0.9 : 1.6;
        double phase = 0;
        for (int i = 0; i < n; i++) {
          double t = i / (double) rate;
          double pos = (t % period) / period;
          double tri = pos < 0.5 ? pos * 2 : (1 - pos) * 2;
          phase += 2 * Math.PI * (620 + (1350 - 620) * tri) / rate;
          double s = (Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase)) / 1.55;
          double bt = t % 1.8; // pitidos agudos encima de la sirena
          if (bt < 0.12 || (bt >= 0.24 && bt < 0.36)) {
            s = s * 0.7 + 0.3 * Math.signum(Math.sin(2 * Math.PI * 2100 * t));
          }
          double env = Math.min(1, Math.min(t / 0.1, (seconds - t) / 0.2));
          buf[i] = (short) (Math.max(-1, Math.min(1, s)) * env * 0.85 * Short.MAX_VALUE);
        }
        track = new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build())
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(rate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build())
            .setBufferSizeInBytes(n * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build();
        track.write(buf, 0, n);
        track.setVolume((float) Math.max(0.1, Math.min(1, volume)));
        track.play();
        vibrate();
        ex.schedule(this::stopSiren, seconds + 1L, TimeUnit.SECONDS);
      } catch (Throwable t) {
        Log.w(TAG, "No se pudo reproducir la sirena", t);
        stopSirenLocked();
      }
    }
  }

  private void stopSiren() {
    synchronized (sirenLock) {
      stopSirenLocked();
    }
  }

  private void stopSirenLocked() {
    if (track != null) {
      try {
        track.stop();
      } catch (Throwable ignored) {
        /* ya detenido */
      }
      try {
        track.release();
      } catch (Throwable ignored) {
        /* ya liberado */
      }
      track = null;
    }
    Vibrator v = vibrator();
    if (v != null) v.cancel();
  }

  private Vibrator vibrator() {
    try {
      if (Build.VERSION.SDK_INT >= 31) {
        VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
        return vm == null ? null : vm.getDefaultVibrator();
      }
      return (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
    } catch (Throwable t) {
      return null;
    }
  }

  @SuppressWarnings("deprecation")
  private void vibrate() {
    Vibrator v = vibrator();
    if (v == null) return;
    long[] pattern = {0, 600, 200, 600, 200, 600, 200, 1200};
    if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, -1));
    else v.vibrate(pattern, -1);
  }
}
