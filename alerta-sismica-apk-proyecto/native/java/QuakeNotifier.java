package com.alertasismica.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/** Canales y publicación de notificaciones. */
final class QuakeNotifier {
  static final String CH_SERVICE = "quake_service"; // aviso fijo "vigilando"
  static final String CH_SILENT = "quake_alert_silent"; // alerta visible; la sirena la reproduce el servicio
  static final String CH_NOTIFY = "quake_alert_notify"; // alerta con el sonido de notificación normal

  static void ensureChannels(Context c) {
    if (Build.VERSION.SDK_INT < 26) return;
    NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm == null) return;

    NotificationChannel service = new NotificationChannel(CH_SERVICE, "Vigilancia activa", NotificationManager.IMPORTANCE_LOW);
    service.setDescription("Aviso fijo mientras la app vigila los sismos en segundo plano");
    service.setShowBadge(false);
    nm.createNotificationChannel(service);

    NotificationChannel silent = new NotificationChannel(CH_SILENT, "Alertas de sismo (con sirena)", NotificationManager.IMPORTANCE_HIGH);
    silent.setDescription("Alertas de sismo. La sirena y la vibración las controla la app.");
    silent.setSound(null, null);
    silent.enableVibration(false);
    nm.createNotificationChannel(silent);

    NotificationChannel notify = new NotificationChannel(CH_NOTIFY, "Alertas de sismo (sonido normal)", NotificationManager.IMPORTANCE_HIGH);
    notify.setDescription("Alertas de sismo con el sonido de notificación del teléfono");
    notify.enableVibration(true);
    nm.createNotificationChannel(notify);
  }

  static PendingIntent openApp(Context c) {
    Intent i = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
    if (i == null) i = new Intent();
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  static int smallIcon(Context c) {
    int id = c.getResources().getIdentifier("ic_stat_quake", "drawable", c.getPackageName());
    return id != 0 ? id : android.R.drawable.stat_sys_warning;
  }

  static Notification service(Context c) {
    ensureChannels(c);
    return new NotificationCompat.Builder(c, CH_SERVICE)
        .setSmallIcon(smallIcon(c))
        .setContentTitle("Alerta Sísmica activa")
        .setContentText("Vigilando sismos del USGS cada minuto")
        .setOngoing(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(openApp(c))
        .build();
  }

  /** @param channel CH_SILENT o CH_NOTIFY; @param withStop añade el botón para detener la sirena */
  static void alert(Context c, int id, String title, String body, String channel, boolean withStop) {
    ensureChannels(c);
    NotificationCompat.Builder b = new NotificationCompat.Builder(c, channel)
        .setSmallIcon(smallIcon(c))
        .setContentTitle(title)
        .setContentText(body.split("\n")[0])
        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setAutoCancel(true)
        .setContentIntent(openApp(c));
    if (withStop) {
      Intent stop = new Intent(c, QuakeService.class).setAction(QuakeService.ACTION_SILENCE);
      PendingIntent pi = PendingIntent.getService(c, 1, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      b.addAction(0, "Detener alarma", pi);
    }
    try {
      NotificationManagerCompat.from(c).notify(id, b.build());
    } catch (SecurityException ignored) {
      /* sin permiso de notificaciones */
    }
  }
}
