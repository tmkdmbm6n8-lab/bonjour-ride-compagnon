package fr.strasdrive.app;

import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.net.NetworkInterface;
import java.util.Collections;

@CapacitorPlugin(name = "StrasDriveSecurity")
public class StrasDriveSecurityPlugin extends Plugin {
    @PluginMethod
    public void checkDeviceIntegrity(PluginCall call) {
        JSObject signals = new JSObject();
        signals.put("rooted", (Build.TAGS != null && Build.TAGS.contains("test-keys"))
            || new File("/system/bin/su").exists() || new File("/system/xbin/su").exists());
        signals.put("emulator", Build.FINGERPRINT.startsWith("generic")
            || Build.HARDWARE.contains("goldfish") || Build.HARDWARE.contains("ranchu")
            || Build.PRODUCT.contains("sdk_gphone"));
        signals.put("developerOptions", Settings.Global.getInt(getContext().getContentResolver(),
            Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0);
        try {
            signals.put("vpn", Collections.list(NetworkInterface.getNetworkInterfaces()).stream()
                .anyMatch(network -> network.getName().matches("(tun|tap|ppp|ipsec)[0-9]+")));
        } catch (Exception ignored) {
            // The platform may restrict network interface visibility.
        }
        try {
            LocationManager manager = getContext().getSystemService(LocationManager.class);
            boolean mock = false;
            for (String provider : manager.getProviders(true)) {
                Location location = manager.getLastKnownLocation(provider);
                if (location == null || SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos() > 60_000_000_000L) continue;
                mock |= Build.VERSION.SDK_INT >= 31 ? location.isMock() : location.isFromMockProvider();
            }
            signals.put("mockLocation", mock);
        } catch (SecurityException ignored) {
            // Location permission is owned by the WebView GPS flow.
        }
        call.resolve(signals);
    }
}
