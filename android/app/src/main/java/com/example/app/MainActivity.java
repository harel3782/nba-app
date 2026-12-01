package com.example.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The WebView scales text with the phone's font-size setting (Chrome doesn't), which made
        // the layout wider than the screen. Keep text at 100% so the app matches the website.
        getBridge().getWebView().getSettings().setTextZoom(100);
    }
}
