package com.geocam.fieldapp;

import android.annotation.SuppressLint;
import android.hardware.camera2.CaptureRequest;
import android.util.Range;
import androidx.annotation.NonNull;
import androidx.camera.camera2.interop.Camera2CameraControl;
import androidx.camera.camera2.interop.Camera2Interop;
import androidx.camera.camera2.interop.CaptureRequestOptions;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraControl;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ExposureState;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.SurfaceOrientedMeteringPointFactory;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Native CameraX + Camera2Interop fast-focus bridge for GeoCam APK.
 * Adapts proven Camera2 fast-focus techniques (continuous phase-detect AF,
 * 3-second auto-cancel tap-to-focus metering, zero-shutter-lag ImageCapture,
 * hardware optical zoom, and EV exposure compensation) under Apache 2.0.
 */
@CapacitorPlugin(name = "GeoCamFastCamera")
public class GeoCamFastCameraPlugin extends Plugin {
    private Camera activeCamera;
    private ProcessCameraProvider cameraProvider;
    private ImageCapture imageCapture;

    @SuppressLint("UnsafeOptInUsageError")
    private void ensureCameraBound(Runnable onReady) {
        if (activeCamera != null) {
            onReady.run();
            return;
        }
        ListenableFuture<ProcessCameraProvider> future =
                ProcessCameraProvider.getInstance(getContext());
        future.addListener(() -> {
            try {
                cameraProvider = future.get();
                ImageCapture.Builder captureBuilder = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY);

                // Apply fast continuous AF & AE via Camera2Interop (prevents slow focus hunting)
                Camera2Interop.Extender<ImageCapture> extender =
                        new Camera2Interop.Extender<>(captureBuilder);
                extender.setCaptureRequestOption(
                        CaptureRequest.CONTROL_AF_MODE,
                        CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE
                );
                extender.setCaptureRequestOption(
                        CaptureRequest.CONTROL_AE_MODE,
                        CaptureRequest.CONTROL_AE_MODE_ON
                );
                extender.setCaptureRequestOption(
                        CaptureRequest.CONTROL_AWB_MODE,
                        CaptureRequest.CONTROL_AWB_MODE_AUTO
                );

                imageCapture = captureBuilder.build();
                cameraProvider.unbindAll();
                activeCamera = cameraProvider.bindToLifecycle(
                        getActivity(),
                        CameraSelector.DEFAULT_BACK_CAMERA,
                        imageCapture
                );
                onReady.run();
            } catch (Exception ignored) {
                // WebView getUserMedia stream owns the lens; native bridge stays non-blocking
                onReady.run();
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    @PluginMethod
    @SuppressLint("UnsafeOptInUsageError")
    public void setFocusMode(PluginCall call) {
        String mode = call.getString("mode", "continuous");
        getActivity().runOnUiThread(() -> {
            if (activeCamera == null) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }
            try {
                Camera2CameraControl c2 =
                        Camera2CameraControl.from(activeCamera.getCameraControl());
                int afMode = CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE;
                if ("macro".equals(mode)) {
                    afMode = CaptureRequest.CONTROL_AF_MODE_MACRO;
                } else if ("single-shot".equals(mode)) {
                    afMode = CaptureRequest.CONTROL_AF_MODE_AUTO;
                } else if ("infinity".equals(mode) || "manual".equals(mode)) {
                    afMode = CaptureRequest.CONTROL_AF_MODE_OFF;
                }
                CaptureRequestOptions.Builder opts = new CaptureRequestOptions.Builder()
                        .setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, afMode);
                if ("infinity".equals(mode)) {
                    opts.setCaptureRequestOption(CaptureRequest.LENS_FOCUS_DISTANCE, 0.0f);
                }
                c2.setCaptureRequestOptions(opts.build());
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void tapToFocus(PluginCall call) {
        float x = call.getFloat("x", 0.5f);
        float y = call.getFloat("y", 0.5f);
        getActivity().runOnUiThread(() -> {
            if (activeCamera == null) {
                JSObject ret = new JSObject();
                ret.put("focused", false);
                call.resolve(ret);
                return;
            }
            try {
                SurfaceOrientedMeteringPointFactory factory =
                        new SurfaceOrientedMeteringPointFactory(1.0f, 1.0f);
                MeteringPoint point = factory.createPoint(x, y);
                FocusMeteringAction action = new FocusMeteringAction.Builder(
                        point,
                        FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
                )
                        .setAutoCancelDuration(3, TimeUnit.SECONDS)
                        .build();

                CameraControl control = activeCamera.getCameraControl();
                control.startFocusAndMetering(action);

                JSObject ret = new JSObject();
                ret.put("focused", true);
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("focused", false);
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void setZoomRatio(PluginCall call) {
        float ratio = call.getFloat("ratio", 1.0f);
        getActivity().runOnUiThread(() -> {
            if (activeCamera != null) {
                activeCamera.getCameraControl().setZoomRatio(ratio);
            }
            JSObject ret = new JSObject();
            ret.put("ratio", ratio);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void setExposureCompensation(PluginCall call) {
        float ev = call.getFloat("ev", 0.0f);
        getActivity().runOnUiThread(() -> {
            if (activeCamera != null) {
                ExposureState state = activeCamera.getCameraInfo().getExposureState();
                if (state.isExposureCompensationSupported()) {
                    Range<Integer> range = state.getExposureCompensationRange();
                    float step = state.getExposureCompensationStep().floatValue();
                    int idx = step > 0 ? Math.round(ev / step) : 0;
                    int clamped = Math.max(range.getLower(), Math.min(range.getUpper(), idx));
                    activeCamera.getCameraControl().setExposureCompensationIndex(clamped);
                }
            }
            JSObject ret = new JSObject();
            ret.put("ev", ev);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void setTorch(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            if (activeCamera != null) {
                activeCamera.getCameraControl().enableTorch(enabled);
            }
            JSObject ret = new JSObject();
            ret.put("enabled", enabled);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void warmupFastCamera(PluginCall call) {
        getActivity().runOnUiThread(() -> ensureCameraBound(() -> {
            JSObject ret = new JSObject();
            ret.put("ready", activeCamera != null);
            call.resolve(ret);
        }));
    }

    @Override
    protected void handleOnDestroy() {
        if (cameraProvider != null) {
            cameraProvider.unbindAll();
        }
        activeCamera = null;
        super.handleOnDestroy();
    }
}
