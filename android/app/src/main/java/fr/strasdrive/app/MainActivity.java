package fr.strasdrive.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String REMOVE_TAP_FLASH =
        "(() => {" +
        "if (!document.head) return;" +
        "let style = document.getElementById('strasdrive-native-tap-style');" +
        "if (!style) {" +
        "style = document.createElement('style');" +
        "style.id = 'strasdrive-native-tap-style';" +
        "document.head.appendChild(style);" +
        "}" +
        "style.textContent = 'html, body, body * { -webkit-tap-highlight-color: transparent !important; }';" +
        "})()";

    private void createDestinationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
            "destination_offers_gold", "Courses Destination", NotificationManager.IMPORTANCE_HIGH
        );
        Uri sound = Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getPackageName() + "/raw/destination_gold");
        channel.setSound(sound, new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        channel.enableVibration(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QrBrightnessPlugin.class);
        registerPlugin(StrasDriveSecurityPlugin.class);
        super.onCreate(savedInstanceState);
        createDestinationChannel();
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                webView.evaluateJavascript(REMOVE_TAP_FLASH, null);
            }
        });
        getBridge().getWebView().evaluateJavascript(REMOVE_TAP_FLASH, null);
    }
}
