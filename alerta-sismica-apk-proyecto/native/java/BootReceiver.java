package com.alertasismica.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/** Reactiva la vigilancia al encender el teléfono o actualizar la app. */
public class BootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (!QuakeConfig.isEnabled(context)) return;
    try {
      ContextCompat.startForegroundService(context, new Intent(context, QuakeService.class));
    } catch (Exception ignored) {
      /* Android no permitió iniciar el servicio ahora; se reintenta al abrir la app */
    }
  }
}
