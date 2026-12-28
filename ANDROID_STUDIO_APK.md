# Cómo compilar GeoCam en un archivo APK con Android Studio

GeoCam está configurado como proyecto híbrido **React + Capacitor** listo para compilarse a `.apk` desde Android Studio (sin publicidad ni restricciones).

## Requisitos previos
- Node.js 20+
- Android Studio (Ladybug / Jellyfish o superior) con Android SDK 35 y JDK 17

## Pasos rápidos para generar el APK

1. Instala dependencias y agrega el runtime nativo de Capacitor Android:
   ```bash
   npm install
   npm install @capacitor/android @capacitor/cli
   ```

2. Compila la aplicación web de producción:
   ```bash
   npm run build
   ```

3. Sincroniza la carpeta `dist/` con el proyecto nativo `android/`:
   ```bash
   npx cap sync android
   ```

4. Abre la carpeta `android/` en **Android Studio** (o ejecuta `npx cap open android`).

5. En Android Studio, selecciona:
   **Build → Build Bundle(s) / APK(s) → Build APK(s)**

6. El archivo resultante quedará en:
   `android/app/build/outputs/apk/debug/app-debug.apk`

## Motor de enfoque rápido (CameraX + Camera2Interop)
GeoCam incluye `GeoCamFastCameraPlugin.java` (licencia Apache 2.0) inspirado en los principios ópticos de Open Camera sin incorporar código GPL v3:
- **Enfoque continuo rápido (`CONTROL_AF_MODE_CONTINUOUS_PICTURE`)** desde el inicio para evitar el "cazado" lento de foco.
- **Toque para enfocar (`tapToFocus`)** con medición AE/AF y retorno automático a enfoque continuo a los 3 segundos (`setAutoCancelDuration`).
- **Captura de mínima latencia (`CAPTURE_MODE_MINIMIZE_LATENCY`)** junto con precarga en segundo plano del mini-mapa y logotipos para disparo instantáneo.
- **Zoom óptico por hardware**, control de exposición (`EV`), bloqueo `AF-L` y selector de modos (`AF-C`, `AF-S`, `Macro`, `Infinito`, `Manual`).

## Notas importantes de producción
- Para APIs del servidor (`/api/time`, `/api/maps/*`, `/api/ai/*`), despliega el backend (`server.ts`) en Cloud Run / tu servidor HTTPS y configura `server.url` en `capacitor.config.ts` apuntando a tu dominio HTTPS.
- Agrega el SHA-1 de tu keystore de firma en la consola de Firebase Authentication para que Google Sign-In funcione en el APK firmado.
