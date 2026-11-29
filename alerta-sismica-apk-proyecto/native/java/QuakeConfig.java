package com.alertasismica.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** Ajustes que la app web envía al servicio (se guardan en el teléfono). */
final class QuakeConfig {
  static final String PREFS = "quake_bg";

  double lat = 6.2442;
  double lon = -75.5812;
  double minMag = 4.5;
  double radiusKm = 500;
  double volume = 0.8;
  String place = "Medellín, Colombia";
  String notifMode = "reach";
  String soundMode = "reach";
  boolean notify = true;
  boolean sound = true;

  static SharedPreferences sp(Context c) {
    return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  static boolean isEnabled(Context c) {
    return sp(c).getBoolean("enabled", false);
  }

  static void setEnabled(Context c, boolean on) {
    SharedPreferences.Editor e = sp(c).edit().putBoolean("enabled", on);
    if (on) e.putBoolean("primed", false); // la primera revisión solo "memoriza" lo que ya existe
    e.apply();
  }

  static QuakeConfig load(Context c) {
    SharedPreferences p = sp(c);
    QuakeConfig q = new QuakeConfig();
    q.lat = num(p.getString("lat", null), q.lat);
    q.lon = num(p.getString("lon", null), q.lon);
    q.minMag = num(p.getString("minMag", null), q.minMag);
    q.radiusKm = num(p.getString("radiusKm", null), q.radiusKm);
    q.volume = num(p.getString("volume", null), q.volume);
    q.place = p.getString("place", q.place);
    q.notifMode = p.getString("notifMode", q.notifMode);
    q.soundMode = p.getString("soundMode", q.soundMode);
    q.notify = p.getBoolean("notify", q.notify);
    q.sound = p.getBoolean("sound", q.sound);
    return q;
  }

  static void save(Context c, JSONObject o) {
    QuakeConfig d = load(c);
    sp(c).edit()
        .putString("lat", Double.toString(o.optDouble("latitude", d.lat)))
        .putString("lon", Double.toString(o.optDouble("longitude", d.lon)))
        .putString("minMag", Double.toString(o.optDouble("minMagnitude", d.minMag)))
        .putString("radiusKm", Double.toString(o.optDouble("radiusKm", d.radiusKm)))
        .putString("volume", Double.toString(o.optDouble("volume", d.volume)))
        .putString("place", o.optString("locationName", d.place))
        .putString("notifMode", o.optString("notifMode", d.notifMode))
        .putString("soundMode", o.optString("soundMode", d.soundMode))
        .putBoolean("notify", o.optBoolean("notify", d.notify))
        .putBoolean("sound", o.optBoolean("sound", d.sound))
        .apply();
  }

  private static double num(String s, double fallback) {
    try {
      return s == null ? fallback : Double.parseDouble(s);
    } catch (NumberFormatException e) {
      return fallback;
    }
  }
}
