package com.glassnews.app.mobile;

import android.content.Context;
import android.os.Build;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Stage A4 W4 — native pinned LAN transfer transport.
 *
 * Enforces, before any socket is opened:
 * - target host strictly RFC1918 / Tailscale private IPv4 (no public/loopback/IPv6/hostnames),
 * - port 1024–65535, HTTPS-only path whitelist, GET/POST only,
 * - exact temporary-certificate SHA-256 pinning via {@link LanPinningVerifier},
 * - no redirects (`setInstanceFollowRedirects(false)`, 3xx hard-rejected).
 *
 * `cleartextTrafficPermitted="false"` and the system trust store stay completely untouched.
 */
@CapacitorPlugin(
    name = "GlassNewsLanTransfer",
    permissions = @Permission(
        alias = LocalNetworkAccessPolicy.ALIAS,
        strings = LocalNetworkAccessPolicy.MANIFEST_PERMISSION
    )
)
public class GlassNewsLanTransferPlugin extends Plugin {

    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 8_000;
    private static final int MAX_BODY_BYTES = 8 * 1024 * 1024;
    private static final int MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

    private ExecutorService executor;
    private BoundHttpPluginTransport web;

    @Override
    public void load() {
        super.load();
        web = new BoundHttpPluginTransport((scope, explicit) -> {
            Context context = getContext();
            if (context == null) return "LOCAL_NETWORK_UNAVAILABLE";
            return switch (localAccessDecision(context, scope, explicit)) {
                case ALLOW -> null;
                case MANUAL_ACTION_REQUIRED -> "LOCAL_NETWORK_MANUAL_ACTION_REQUIRED";
                case REQUEST_PERMISSION -> "LOCAL_NETWORK_PERMISSION_DENIED";
            };
        });
        executor = Executors.newSingleThreadExecutor(r -> {
            Thread thread = new Thread(r, "glassnews-lan-transfer");
            thread.setDaemon(true);
            return thread;
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (web != null) { web.close(); web = null; }
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void requestBound(PluginCall call) {
        BoundHttpPluginTransport current = web;
        if (current != null) current.request(call);
        else call.reject("NETWORK_REQUEST_FAILED", "NETWORK_REQUEST_FAILED");
    }

    @PluginMethod
    public void cancelBound(PluginCall call) {
        BoundHttpPluginTransport current = web;
        if (current != null) current.cancel(call.getString("requestId"));
        call.resolve();
    }

    /** Requests ACCESS_LOCAL_NETWORK only for an explicit, already-validated local flow. */
    @PluginMethod
    public void ensureLocalNetworkAccess(PluginCall call) {
        String host = call.getString("host");
        String scope = call.getString("scope");
        boolean explicit = Boolean.TRUE.equals(call.getBoolean("userInitiated", false));
        Context context = getContext();
        if (context == null || !LanPinningVerifier.isPrivateLanIpv4(host)) {
            resolveLocalAccess(call, "LOCAL_NETWORK_UNAVAILABLE");
            return;
        }
        switch (localAccessDecision(context, scope, explicit)) {
            case ALLOW -> resolveLocalAccess(call, "granted");
            case MANUAL_ACTION_REQUIRED -> resolveLocalAccess(call, "LOCAL_NETWORK_MANUAL_ACTION_REQUIRED");
            case REQUEST_PERMISSION -> requestPermissionForAlias(
                LocalNetworkAccessPolicy.ALIAS, call, "localNetworkPermissionCallback"
            );
        }
    }

    @PermissionCallback
    private void localNetworkPermissionCallback(PluginCall call) {
        resolveLocalAccess(call,
            getPermissionState(LocalNetworkAccessPolicy.ALIAS) == PermissionState.GRANTED
                ? "granted" : "LOCAL_NETWORK_PERMISSION_DENIED"
        );
    }

    private static void resolveLocalAccess(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }

    private LocalNetworkAccessPolicy.Decision localAccessDecision(
        Context context, String scope, boolean userInitiated
    ) {
        int sdk = Build.VERSION.SDK_INT;
        int target = context.getApplicationInfo().targetSdkVersion;
        boolean foreground = getActivity() != null && !getActivity().isFinishing()
            && !getActivity().isDestroyed()
            && getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED);
        boolean granted = LocalNetworkAccessPolicy.isEnforced(sdk, target)
            && getPermissionState(LocalNetworkAccessPolicy.ALIAS) == PermissionState.GRANTED;
        return LocalNetworkAccessPolicy.decide(sdk, target, scope, userInitiated && foreground, granted);
    }

    @PluginMethod
    public void request(PluginCall call) {
        String host = call.getString("host");
        Integer portValue = call.getInt("port");
        String certFp = call.getString("certFp");
        String method = call.getString("method", "POST");
        String path = call.getString("path", "/v1/sync");
        String body = call.getString("body", "");
        if (body == null) {
            body = "";
        }
        int port = portValue == null ? -1 : portValue;
        String upperMethod = method == null ? "" : method.trim().toUpperCase(Locale.ROOT);
        String cleanPath = path == null ? "" : path.trim();

        String validationError = LanPinningVerifier.validateRequest(
            host,
            port,
            certFp,
            upperMethod,
            cleanPath
        );
        if (validationError != null) {
            call.reject(validationError);
            return;
        }
        if (body.getBytes(StandardCharsets.UTF_8).length > MAX_BODY_BYTES) {
            call.reject("REQUEST_TOO_LARGE");
            return;
        }
        JSONObject headers = call.getObject("headers");
        String contentType = "application/json";
        String accept = "application/json";
        if (headers != null) {
            for (java.util.Iterator<String> it = headers.keys(); it.hasNext();) {
                String key = it.next();
                String lower = key == null ? "" : key.toLowerCase(Locale.ROOT);
                String value = headers.optString(key, "");
                if (value.contains("\r") || value.contains("\n") || value.length() > 256) {
                    call.reject("INVALID_HEADER");
                    return;
                }
                if ("content-type".equals(lower)) {
                    contentType = value.isEmpty() ? contentType : value;
                } else if ("accept".equals(lower)) {
                    accept = value.isEmpty() ? accept : value;
                } else {
                    // Only content negotiation headers are accepted; Host/Auth/credential headers are forbidden.
                    call.reject("HEADER_NOT_ALLOWED");
                    return;
                }
            }
        } else {
            contentType = "application/json";
            accept = "application/json";
        }
        final String finalContentType = contentType;
        final String finalAccept = accept;
        final String finalHost = host.trim();
        final String finalCertFp = certFp.trim().toLowerCase(Locale.ROOT);
        final String finalBody = body;
        final Context context = getContext();
        if (context == null) {
            call.reject("Android context unavailable");
            return;
        }
        boolean userInitiated = Boolean.TRUE.equals(call.getBoolean("userInitiated", false));
        LocalNetworkAccessPolicy.Decision access = localAccessDecision(context, "pairing", userInitiated);
        if (access != LocalNetworkAccessPolicy.Decision.ALLOW) {
            String error = access == LocalNetworkAccessPolicy.Decision.MANUAL_ACTION_REQUIRED
                ? "LOCAL_NETWORK_MANUAL_ACTION_REQUIRED" : "LOCAL_NETWORK_PERMISSION_DENIED";
            call.reject(error, error);
            return;
        }
        final ExecutorService activeExecutor = executor;
        if (activeExecutor == null) {
            call.reject("Lan transfer executor unavailable");
            return;
        }
        activeExecutor.execute(() -> executePinnedRequest(
            call,
            finalHost,
            port,
            finalCertFp,
            upperMethod,
            cleanPath,
            finalBody,
            finalContentType,
            finalAccept
        ));
    }

    private void executePinnedRequest(
        PluginCall call,
        String host,
        int port,
        String certFp,
        String method,
        String path,
        String body,
        String contentType,
        String accept
    ) {
        HttpsURLConnection connection = null;
        try {
            String urlText = LanPinningVerifier.buildRequestUrl(host, port, path);
            URL url = new URL(urlText);
            HttpURLConnection raw = (HttpURLConnection) url.openConnection();
            if (!(raw instanceof HttpsURLConnection)) {
                raw.disconnect();
                call.reject("HTTPS_REQUIRED");
                return;
            }
            connection = (HttpsURLConnection) raw;
            connection.setSSLSocketFactory(LanPinningVerifier.createPinnedSocketFactory(certFp));
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", accept);
            connection.setRequestProperty("Connection", "close");
            if ("POST".equals(method)) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", contentType);
                byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(payload.length);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(payload);
                    out.flush();
                }
            }
            int status = connection.getResponseCode();
            if (status >= 300 && status <= 399) {
                // Hard reject redirects — never follow to another host or downgrade.
                call.reject("HTTP_REDIRECT_REJECTED");
                return;
            }
            InputStream stream = status >= 200 && status < 300
                ? connection.getInputStream()
                : connection.getErrorStream();
            String responseBody = "";
            if (stream != null) {
                try (InputStream in = stream) {
                    responseBody = readLimitedUtf8(in, MAX_RESPONSE_BYTES);
                }
            }
            if (responseBody == null) {
                call.reject("RESPONSE_TOO_LARGE");
                return;
            }
            JSObject result = new JSObject();
            result.put("status", status);
            result.put("body", responseBody);
            call.resolve(result);
        } catch (javax.net.ssl.SSLException ex) {
            call.reject("CERTIFICATE_PIN_OR_TLS_FAILED");
        } catch (java.net.SocketTimeoutException ex) {
            call.reject("LAN_TIMEOUT");
        } catch (IOException ex) {
            call.reject("LAN_IO_ERROR");
        } catch (Exception ex) {
            call.reject("LAN_REQUEST_FAILED");
        } finally {
            if (connection != null) {
                try {
                    connection.disconnect();
                } catch (Exception ignored) {
                    // no-op
                }
            }
        }
    }

    private static String readLimitedUtf8(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = in.read(buffer)) >= 0) {
            if (read == 0) {
                continue;
            }
            total += read;
            if (total > maxBytes) {
                return null;
            }
            out.write(buffer, 0, read);
        }
        return out.toString(StandardCharsets.UTF_8.name());
    }
}
