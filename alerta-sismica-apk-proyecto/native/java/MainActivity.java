package com.alertasismica.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(QuakeBgPlugin.class);
    super.onCreate(savedInstanceState);
  }

  @Override
  public void onResume() {
    super.onResume();
    QuakeService.appForeground = true;
  }

  @Override
  public void onPause() {
    QuakeService.appForeground = false;
    super.onPause();
  }
}
