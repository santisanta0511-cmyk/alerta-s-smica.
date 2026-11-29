package com.alertasismica.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Puente JS ⇄ Android para las alertas en segundo plano. */
@CapacitorPlugin(
    name = "QuakeBg",
    permissions = {@Permission(alias = "notifications", strings = {"android.permission.POST_NOTIFICATIONS"})})
public class QuakeBgPlugin extends Plugin {

  private String notifState() {
    Context c = getContext();
    if (NotificationManagerCompat.from(c).areNotificationsEnabled()) return "granted";
    boolean asked = QuakeConfig.sp(c).getBoolean("asked", false);
    return (Build.VERSION.SDK_INT >= 33 && !asked) ? "default" : "denied";
  }

  private boolean batteryIgnored() {
    Context c = getContext();
    PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
    if (Build.VERSION.SDK_INT < 23) return true;
    return pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName());
  }

  private void startService() {
    Context c = getContext();
    ContextCompat.startForegroundService(c, new Intent(c, QuakeService.class));
  }

  @PluginMethod
  public void getState(PluginCall call) {
    Context c = getContext();
    boolean enabled = QuakeConfig.isEnabled(c);
    if (enabled && !QuakeService.running) {
      try {
        startService(); // se reactiva si Android lo cerró
      } catch (Exception ignored) {
        /* se reintenta la próxima vez */
      }
    }
    JSObject o = new JSObject();
    o.put("enabled", enabled);
    o.put("running", QuakeService.running);
    o.put("notifications", notifState());
    o.put("batteryIgnored", batteryIgnored());
    call.resolve(o);
  }

  @PluginMethod
  public void requestNotifications(PluginCall call) {
    if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled() || Build.VERSION.SDK_INT < 33) {
      resolveState(call);
    } else {
      requestPermissionForAlias("notifications", call, "notifResult");
    }
  }

  @PermissionCallback
  private void notifResult(PluginCall call) {
    QuakeConfig.sp(getContext()).edit().putBoolean("asked", true).apply();
    resolveState(call);
  }

  private void resolveState(PluginCall call) {
    JSObject o = new JSObject();
    o.put("state", notifState());
    call.resolve(o);
  }

  @PluginMethod
  public void notify(PluginCall call) {
    String id = call.getString("id", String.valueOf(System.currentTimeMillis()));
    QuakeNotifier.alert(
        getContext(), id.hashCode(), call.getString("title", "Alerta Sísmica"),
        call.getString("body", ""), QuakeNotifier.CH_SILENT, false);
    call.resolve();
  }

  @PluginMethod
  public void start(PluginCall call) {
    Context c = getContext();
    QuakeConfig.save(c, call.getData());
    QuakeConfig.setEnabled(c, true);
    try {
      startService();
      call.resolve();
    } catch (Exception e) {
      call.reject("No se pudo iniciar el servicio: " + e.getMessage());
    }
  }

  @PluginMethod
  public void stop(PluginCall call) {
    Context c = getContext();
    QuakeConfig.setEnabled(c, false);
    c.stopService(new Intent(c, QuakeService.class));
    call.resolve();
  }

  @PluginMethod
  public void updateConfig(PluginCall call) {
    QuakeConfig.save(getContext(), call.getData());
    call.resolve();
  }

  @PluginMethod
  public void testAlert(PluginCall call) {
    Context c = getContext();
    if (!QuakeConfig.isEnabled(c)) {
      call.reject("Activa primero las alertas en segundo plano");
      return;
    }
    try {
      ContextCompat.startForegroundService(c, new Intent(c, QuakeService.class).setAction(QuakeService.ACTION_TEST));
      call.resolve();
    } catch (Exception e) {
      call.reject("No se pudo enviar la prueba: " + e.getMessage());
    }
  }

  @PluginMethod
  public void requestBatteryExemption(PluginCall call) {
    Context c = getContext();
    Intent i = batteryIgnored()
        ? new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        : new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + c.getPackageName()));
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try {
      c.startActivity(i);
    } catch (Exception e) {
      try {
        c.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      } catch (Exception ignored) {
        /* sin pantalla de ajustes disponible */
      }
    }
    call.resolve();
  }
}
