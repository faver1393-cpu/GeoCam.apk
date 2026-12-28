import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');

function run(cmd, args, label) {
  console.log(`\n[GeoCam Android] ${label}...`);
  console.log(`> ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) {
    console.error(`\n[ERROR] Fallo el paso: ${label}`);
    process.exit(result.status || 1);
  }
}

function ensureCleanCapacitorJsonConfig() {
  const jsonCfgPath = path.join(ROOT, 'capacitor.config.json');
  const staleTsCfgPath = path.join(ROOT, 'capacitor.config.ts');

  if (!fs.existsSync(jsonCfgPath)) {
    const defaultCfg = {
      appId: 'com.geocam.fieldapp',
      appName: 'GeoCam',
      webDir: 'dist',
      server: {
        url: 'https://geocam-android-studio.vercel.app',
        androidScheme: 'https',
        cleartext: false,
        allowNavigation: [
          'geocam-android-studio.vercel.app',
          '*.vercel.app',
          'automated-rookery-w3zd3.firebaseapp.com',
          '*.firebaseapp.com',
          '*.googleapis.com',
          'accounts.google.com',
          'accounts.google.com.co',
          'accounts.google.*',
          '*.google.com',
          '*.google.com.co',
          '*.google.com.*',
          '*.google.*',
          '*.gstatic.com',
          '*.googleusercontent.com',
          '*.youtube.com',
          '*',
        ],
      },
      android: {
        allowMixedContent: false,
        captureInput: true,
        webContentsDebuggingEnabled: false,
        overrideUserAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      },
    };
    fs.writeFileSync(jsonCfgPath, JSON.stringify(defaultCfg, null, 2) + '\n', 'utf8');
  }

  if (fs.existsSync(staleTsCfgPath)) {
    console.log('\n[GeoCam Android] Eliminando capacitor.config.ts antiguo para evitar error de TypeScript en Capacitor CLI...');
    fs.rmSync(staleTsCfgPath, {force: true});
  }
}

function ensureRealAndroidProject() {
  const gradlewWin = path.join(ANDROID_DIR, 'gradlew.bat');
  const gradlewUnix = path.join(ANDROID_DIR, 'gradlew');
  const hasRealWrapper = fs.existsSync(gradlewWin) || fs.existsSync(gradlewUnix);

  if (fs.existsSync(ANDROID_DIR) && !hasRealWrapper) {
    console.log('\n[GeoCam Android] Detectada carpeta android/ incompleta. Regenerando proyecto nativo limpio...');
    fs.rmSync(ANDROID_DIR, {recursive: true, force: true});
  }

  if (!fs.existsSync(ANDROID_DIR)) {
    run('npx', ['cap', 'add', 'android'], 'Creando proyecto nativo Android con Capacitor');
  }
}

function patchAndroidManifest() {
  const manifestPath = path.join(ANDROID_DIR, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) {
    console.warn('[GeoCam Android] No se encontro AndroidManifest.xml, omitiendo parche de permisos.');
    return;
  }

  let xml = fs.readFileSync(manifestPath, 'utf8');

  const requiredPermissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.CAMERA',
    'android.permission.FLASHLIGHT',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.WRITE_EXTERNAL_STORAGE',
  ];

  const missingPerms = requiredPermissions.filter((perm) => !xml.includes(`android:name="${perm}"`));
  const requiredFeatures = [
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.flash" android:required="false" />',
    '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
  ].filter((feat) => !xml.includes(feat));

  const insertions = [
    ...missingPerms.map((p) =>
      p === 'android.permission.WRITE_EXTERNAL_STORAGE'
        ? `    <uses-permission android:name="${p}" android:maxSdkVersion="28" />`
        : `    <uses-permission android:name="${p}" />`,
    ),
    ...requiredFeatures.map((f) => `    ${f}`),
  ];

  if (insertions.length > 0) {
    xml = xml.replace('</manifest>', `${insertions.join('\n')}\n</manifest>`);
  }

  if (!xml.includes('android:usesCleartextTraffic')) {
    xml = xml.replace('<application', '<application android:usesCleartextTraffic="false"');
  }

  // Configure 4 native launcher activity-aliases so the user can change the real Android app icon color from Settings
  if (!xml.includes('MainActivityMagenta')) {
    xml = xml.replace(
      /<intent-filter>\s*<action android:name="android\.intent\.action\.MAIN"\s*\/>\s*<category android:name="android\.intent\.category\.LAUNCHER"\s*\/>\s*<\/intent-filter>/m,
      '',
    );
    const aliasesXml = `
        <activity-alias
            android:name=".MainActivityMagenta"
            android:enabled="true"
            android:exported="true"
            android:icon="@mipmap/ic_launcher_magenta"
            android:roundIcon="@mipmap/ic_launcher_magenta_round"
            android:label="@string/title_activity_main"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>

        <activity-alias
            android:name=".MainActivityVerde"
            android:enabled="false"
            android:exported="true"
            android:icon="@mipmap/ic_launcher_verde"
            android:roundIcon="@mipmap/ic_launcher_verde_round"
            android:label="@string/title_activity_main"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>

        <activity-alias
            android:name=".MainActivityRojo"
            android:enabled="false"
            android:exported="true"
            android:icon="@mipmap/ic_launcher_rojo"
            android:roundIcon="@mipmap/ic_launcher_rojo_round"
            android:label="@string/title_activity_main"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>

        <activity-alias
            android:name=".MainActivityDual"
            android:enabled="false"
            android:exported="true"
            android:icon="@mipmap/ic_launcher_dual"
            android:roundIcon="@mipmap/ic_launcher_dual_round"
            android:label="@string/title_activity_main"
            android:targetActivity=".MainActivity">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity-alias>
`;
    xml = xml.replace('</activity>', `</activity>${aliasesXml}`);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');

  // Ensure Capacitor FileProvider XML includes cache-path so native multi-photo Share Sheet always works
  const filePathsDir = path.join(ANDROID_DIR, 'app', 'src', 'main', 'res', 'xml');
  const filePathsPath = path.join(filePathsDir, 'file_paths.xml');
  if (fs.existsSync(filePathsPath)) {
    let fpXml = fs.readFileSync(filePathsPath, 'utf8');
    if (!fpXml.includes('geocam_shared')) {
      fpXml = fpXml.replace(
        '</paths>',
        '    <cache-path name="geocam_shared" path="shared_geocam/" />\n</paths>',
      );
      fs.writeFileSync(filePathsPath, fpXml, 'utf8');
    }
  }

  console.log('[GeoCam Android] Permisos nativos (Camara, Flash, GPS, Galeria, Compartir) aplicados en AndroidManifest.xml.');
}

function patchMainActivity() {
  const javaRoot = path.join(ANDROID_DIR, 'app', 'src', 'main', 'java');
  if (!fs.existsSync(javaRoot)) return;

  const findMainActivity = (dir) => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const found = findMainActivity(full);
        if (found) return found;
      } else if (entry.name === 'MainActivity.java') {
        return full;
      }
    }
    return null;
  };

  const mainActivityPath = findMainActivity(javaRoot);
  if (!mainActivityPath) return;

  const current = fs.readFileSync(mainActivityPath, 'utf8');
  if (current.includes('GEOCAM_MAINACTIVITY_V9')) {
    return;
  }

  const pkgMatch = current.match(/^package\s+([^;]+);/m);
  const pkgName = pkgMatch ? pkgMatch[1].trim() : 'com.geocam.fieldapp';

  const nextSource = `package ${pkgName};

import android.Manifest;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int GEOCAM_PERMISSIONS_REQUEST_CODE = 1042;
    private static final boolean GEOCAM_MAINACTIVITY_V9 = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applySafeSystemBars();
        configureGeoCamWebView();
        configureGeoCamBackNavigation();
        requestGeoCamRuntimePermissions();
    }

    private void configureGeoCamBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void applySafeSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.parseColor("#090D16"));
        getWindow().setNavigationBarColor(Color.parseColor("#090D16"));

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        // Enforce native system bar & cutout padding on Android 15+ (SDK 35 edge-to-edge)
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#090D16"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    private void configureGeoCamWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Clear stale WebView cache automatically whenever a newer compiled APK version is installed
        try {
            PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long verCode = Build.VERSION.SDK_INT >= 28 ? pInfo.getLongVersionCode() : pInfo.versionCode;
            SharedPreferences prefs = getSharedPreferences("geocam_apk_meta", MODE_PRIVATE);
            long lastCode = prefs.getLong("last_apk_version_code", -1L);
            if (lastCode != verCode) {
                webView.clearCache(true);
                prefs.edit().putLong("last_apk_version_code", verCode).apply();
            }
        } catch (Exception ignored) {
            // ignore version cache check failure
        }

        String ua = settings.getUserAgentString();
        if (ua != null && ua.contains("; wv")) {
            settings.setUserAgentString(ua.replace("; wv", ""));
        }
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);
        webView.addJavascriptInterface(new GeoCamHardwareBridge(), "GeoCamHardware");
    }

    private class GeoCamHardwareBridge {
        @JavascriptInterface
        public boolean setTorch(boolean enabled) {
            try {
                CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                if (cm == null) return false;
                for (String camId : cm.getCameraIdList()) {
                    CameraCharacteristics chars = cm.getCameraCharacteristics(camId);
                    Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                    if (Boolean.TRUE.equals(hasFlash)
                        && facing != null
                        && facing == CameraCharacteristics.LENS_FACING_BACK) {
                        cm.setTorchMode(camId, enabled);
                        return true;
                    }
                }
            } catch (Exception ignored) {
                // Camera may already be locked by WebRTC (WebRTC applyConstraints handles torch directly)
            }
            return false;
        }

        @JavascriptInterface
        public boolean savePhotoToGallery(String base64Data, String fileName, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = (fileName == null || fileName.trim().isEmpty())
                    ? ("GeoCam_" + System.currentTimeMillis() + ".jpg")
                    : fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
                String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "image/jpeg"
                    : mimeType;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/GeoCam");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) return false;
                        out.write(bytes);
                        out.flush();
                    }
                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    return true;
                } else {
                    File picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                    File geoCamDir = new File(picturesDir, "GeoCam");
                    if (!geoCamDir.exists()) geoCamDir.mkdirs();
                    File outFile = new File(geoCamDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[] { outFile.getAbsolutePath() },
                        new String[] { safeMime },
                        null
                    );
                    return true;
                }
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean sharePhotos(String jsonFiles, String text) {
            try {
                JSONArray arr = new JSONArray(jsonFiles);
                if (arr.length() == 0) return false;

                File shareDir = new File(getCacheDir(), "shared_geocam");
                if (!shareDir.exists()) shareDir.mkdirs();

                ArrayList<Uri> uris = new ArrayList<>();
                String authority = getPackageName() + ".fileprovider";

                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.getJSONObject(i);
                    String name = item.optString("fileName", "GeoCam_" + i + ".jpg")
                        .replaceAll("[^a-zA-Z0-9._-]", "_");
                    String b64 = item.optString("base64", "");
                    if (b64.isEmpty()) continue;

                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    File outFile = new File(shareDir, System.currentTimeMillis() + "_" + i + "_" + name);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, authority, outFile);
                    uris.add(uri);
                }

                if (uris.isEmpty()) return false;

                Intent intent;
                if (uris.size() == 1) {
                    intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("image/*");
                    intent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    intent.setType("image/*");
                    intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                if (text != null && !text.trim().isEmpty()) {
                    intent.putExtra(Intent.EXTRA_TEXT, text);
                }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(intent, "Compartir evidencias GeoCam");
                runOnUiThread(() -> startActivity(chooser));
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean setAppIcon(String colorKey) {
            try {
                String pkg = getPackageName();
                String targetAlias;
                if ("verde".equalsIgnoreCase(colorKey)) {
                    targetAlias = pkg + ".MainActivityVerde";
                } else if ("rojo".equalsIgnoreCase(colorKey)) {
                    targetAlias = pkg + ".MainActivityRojo";
                } else if ("dual".equalsIgnoreCase(colorKey)) {
                    targetAlias = pkg + ".MainActivityDual";
                } else {
                    targetAlias = pkg + ".MainActivityMagenta";
                }

                String[] allAliases = new String[] {
                    pkg + ".MainActivityMagenta",
                    pkg + ".MainActivityVerde",
                    pkg + ".MainActivityRojo",
                    pkg + ".MainActivityDual"
                };

                PackageManager pm = getPackageManager();
                // Enable target alias FIRST so launcher always sees an active icon
                pm.setComponentEnabledSetting(
                    new ComponentName(pkg, targetAlias),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP
                );
                for (String alias : allAliases) {
                    if (!alias.equals(targetAlias)) {
                        pm.setComponentEnabledSetting(
                            new ComponentName(pkg, alias),
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                            PackageManager.DONT_KILL_APP
                        );
                    }
                }
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }
    }

    private void requestGeoCamRuntimePermissions() {
        List<String> needed = new ArrayList<>();
        String[] basePerms = new String[] {
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.RECORD_AUDIO
        };
        for (String perm : basePerms) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                needed.add(perm);
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                needed.toArray(new String[0]),
                GEOCAM_PERMISSIONS_REQUEST_CODE
            );
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, nextSource, 'utf8');
  console.log('[GeoCam Android] MainActivity.java v8 configurado con cambio dinámico de ícono, botón Atrás nativo, IME insets, Pictures/GeoCam y Flash LED.');
}

function applyGeoCamIcons() {
  const resDir = path.join(ANDROID_DIR, 'app', 'src', 'main', 'res');
  if (!fs.existsSync(resDir)) return;

  const icon512 = path.join(ROOT, 'public', 'pwa-512x512.png');
  const iconMaskable = path.join(ROOT, 'public', 'pwa-maskable-512x512.png');
  const icon192 = path.join(ROOT, 'public', 'pwa-192x192.png');
  const sourceIcon = fs.existsSync(icon512) ? icon512 : fs.existsSync(icon192) ? icon192 : null;
  if (!sourceIcon) return;

  const defaultBuf = fs.readFileSync(sourceIcon);
  const defaultFgBuf = fs.existsSync(iconMaskable) ? fs.readFileSync(iconMaskable) : defaultBuf;

  const variants = [
    {key: 'magenta', bg: '#B51657'},
    {key: 'verde', bg: '#00796B'},
    {key: 'rojo', bg: '#B71C1C'},
    {key: 'dual', bg: '#7A1B57'},
  ];

  const densities = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  for (const density of densities) {
    const dir = path.join(resDir, density);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), defaultBuf);
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), defaultBuf);
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), defaultFgBuf);

    for (const v of variants) {
      const v512 = path.join(ROOT, 'public', 'icons', `geocam-${v.key}-512.png`);
      const vMask = path.join(ROOT, 'public', 'icons', `geocam-${v.key}-maskable.png`);
      const vBuf = fs.existsSync(v512) ? fs.readFileSync(v512) : defaultBuf;
      const vFgBuf = fs.existsSync(vMask) ? fs.readFileSync(vMask) : vBuf;
      fs.writeFileSync(path.join(dir, `ic_launcher_${v.key}.png`), vBuf);
      fs.writeFileSync(path.join(dir, `ic_launcher_${v.key}_round.png`), vBuf);
      fs.writeFileSync(path.join(dir, `ic_launcher_${v.key}_fg.png`), vFgBuf);
    }
  }

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, {recursive: true});
  const bgColorXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#B51657</color>
    <color name="ic_launcher_magenta_bg">#B51657</color>
    <color name="ic_launcher_verde_bg">#00796B</color>
    <color name="ic_launcher_rojo_bg">#B71C1C</color>
    <color name="ic_launcher_dual_bg">#7A1B57</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'ic_launcher_background.xml'), bgColorXml, 'utf8');

  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, {recursive: true});
  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');

  for (const v of variants) {
    const vAdaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_${v.key}_bg" />
    <foreground android:drawable="@mipmap/ic_launcher_${v.key}_fg" />
</adaptive-icon>
`;
    fs.writeFileSync(path.join(anydpiDir, `ic_launcher_${v.key}.xml`), vAdaptiveXml, 'utf8');
    fs.writeFileSync(path.join(anydpiDir, `ic_launcher_${v.key}_round.xml`), vAdaptiveXml, 'utf8');
  }

  console.log('[GeoCam Android] 4 variantes dinámicas de ícono (Magenta, Verde, Rojo y Magenta+Verde) aplicadas correctamente.');
}

function syncAndroidGradleVersion() {
  const gradlePath = path.join(ANDROID_DIR, 'app', 'build.gradle');
  const versionJsonPath = path.join(ROOT, 'public', 'version.json');
  if (!fs.existsSync(gradlePath) || !fs.existsSync(versionJsonPath)) return;

  try {
    const manifest = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
    const verStr = String(manifest.version || '2.5.5').trim();
    const parts = verStr.split('.').map((n) => parseInt(n, 10) || 0);
    const verCode = (parts[0] || 2) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);

    let gradle = fs.readFileSync(gradlePath, 'utf8');
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${verCode}`);
    gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${verStr}"`);
    fs.writeFileSync(gradlePath, gradle, 'utf8');
    console.log(`[GeoCam Android] build.gradle sincronizado a v${verStr} (versionCode ${verCode}).`);
  } catch (err) {
    console.warn('[GeoCam Android] No se pudo sincronizar versionCode/versionName en build.gradle:', err);
  }
}

// 0. Ensure clean capacitor.config.json and remove any leftover capacitor.config.ts
ensureCleanCapacitorJsonConfig();

// 1. Build web bundle (dist/)
run('npm', ['run', 'build'], 'Compilando aplicacion web GeoCam (dist/)');

// 2. Ensure genuine Capacitor Android Gradle project exists
ensureRealAndroidProject();

// 3. Apply native permissions, MainActivity runtime prompt, Gradle version & GeoCam icons
patchAndroidManifest();
patchMainActivity();
syncAndroidGradleVersion();
applyGeoCamIcons();

// 4. Sync Capacitor configuration (including Vercel OTA URL) into Android Studio project
run('npx', ['cap', 'sync', 'android'], 'Sincronizando Capacitor y OTA Vercel con Android');

console.log('\n====================================================================');
console.log('  GeoCam Android listo! OTA vinculado a:');
console.log('  https://geocam-android-studio.vercel.app');
console.log('  Siguiente paso: ejecuta  npm run android:open');
console.log('====================================================================\n');
