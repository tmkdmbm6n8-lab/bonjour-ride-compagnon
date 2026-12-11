package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Instrumented test, which will execute on an Android device.
 *
 * @see <a href="http://d.android.com/tools/testing">Testing documentation</a>
 */
@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {

    @Test
    public void useAppContext() throws Exception {
        // Context of the app under test.
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();

        assertEquals("fr.strasdrive.app", appContext.getPackageName());
    }

    @Test
    public void geolocationPluginIsPackagedForCapacitor() throws Exception {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        try (InputStream input = appContext.getAssets().open("capacitor.plugins.json");
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[1024];
            for (int length; (length = input.read(buffer)) != -1;) {
                output.write(buffer, 0, length);
            }
            JSONArray plugins = new JSONArray(output.toString("UTF-8"));
            for (int index = 0; index < plugins.length(); index++) {
                JSONObject plugin = plugins.getJSONObject(index);
                if (!"@capacitor/geolocation".equals(plugin.getString("pkg"))) continue;
                Class<?> implementation = Class.forName(plugin.getString("classpath"));
                assertTrue(Plugin.class.isAssignableFrom(implementation));
                CapacitorPlugin metadata = implementation.getAnnotation(CapacitorPlugin.class);
                assertNotNull(metadata);
                assertEquals("Geolocation", metadata.name());
                return;
            }
        }
        fail("Capacitor Geolocation is missing from the generated plugin registry");
    }
}
