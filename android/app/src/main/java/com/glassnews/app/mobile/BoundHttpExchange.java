package com.glassnews.app.mobile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import android.util.Base64;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import okhttp3.Call;
import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** The response is read to an explicit limit before the first byte of its body can cross the bridge. */
final class BoundHttpExchange {
    static final int MAX_TEXT_BYTES = 4 * 1024 * 1024, MAX_IMAGE_BYTES = 3 * 1024 * 1024;
    static final String CANCELLED = "NETWORK_REQUEST_CANCELLED", SIZE_LIMIT = "NETWORK_RESPONSE_TOO_LARGE";
    static final String REJECTED = "NETWORK_REQUEST_REJECTED";
    private static final Set<String> SAFE_METHODS = new HashSet<>(Arrays.asList(
        "GET","HEAD","OPTIONS","POST","PUT","PATCH","DELETE","MKCOL","PROPFIND"));
    private static final Set<String> FIXED_HEADERS = new HashSet<>(Arrays.asList(
        "host","connection","content-length","transfer-encoding","cookie","proxy-authorization"));
    private static final Set<String> PUBLIC_PRIVATE_HEADERS = new HashSet<>(Arrays.asList(
        "authorization","x-api-key","x-auth-token","x-access-token"));
    private final AtomicBoolean cancelled = new AtomicBoolean();
    private final AtomicReference<Call> pending = new AtomicReference<>();
    void cancel() {
        cancelled.set(true);
        Call call = pending.getAndSet(null);
        if (call != null) call.cancel();
    }
    void checkActive() throws IOException {
        if (cancelled.get() || Thread.currentThread().isInterrupted()) throw new IOException(CANCELLED);
    }
    boolean wasCancelled() { return cancelled.get(); }

    static Request request(BoundHttpDestination.Target target, String method, JSONObject inputHeaders, String body, boolean credentials) throws IOException {
        if (!SAFE_METHODS.contains(method)) throw new IOException(REJECTED);
        Request.Builder request = new Request.Builder().url(target.uri.toASCIIString());
        MediaType type = null;
        if (inputHeaders != null) {
            Iterator<String> keys = inputHeaders.keys();
            while (keys.hasNext()) {
                String name = keys.next(), value = inputHeaders.optString(name, ""), lower = name.toLowerCase(Locale.ROOT);
                if (FIXED_HEADERS.contains(lower) || !credentials && PUBLIC_PRIVATE_HEADERS.contains(lower)) continue;
                request.header(name, value);
                if (lower.equals("content-type")) type = MediaType.parse(value);
            }
        }
        RequestBody data = body != null ? RequestBody.create(body.getBytes(StandardCharsets.UTF_8), type) : null;
        if (data == null && (method.equals("POST") || method.equals("PUT") || method.equals("PATCH")))
            data = RequestBody.create(new byte[0], type);
        return request.method(method, data).build();
    }

    interface Encoder { String encode(byte[] body); }
    JSObject run(Call call, boolean base64, int maxBytes) throws IOException {
        int cap = Math.max(1, Math.min(maxBytes, base64 ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES));
        return run(call, cap, base64 ? bytes -> Base64.encodeToString(bytes, Base64.NO_WRAP) :
            bytes -> new String(bytes, StandardCharsets.UTF_8));
    }
    JSObject run(Call call, int cap, Encoder encoder) throws IOException {
        pending.set(call);
        try {
            if (cancelled.get()) call.cancel();
            checkActive();
            try (Response response = call.execute()) {
                checkActive();
                JSObject result = new JSObject(), headers = new JSObject();
                Headers incoming = response.headers();
                int total = 0;
                for (String key : incoming.names()) {
                    if (key.equalsIgnoreCase("Set-Cookie") || key.equalsIgnoreCase("Set-Cookie2")) continue;
                    String value = String.join(", ", incoming.values(key));
                    total += key.length() + value.length();
                    if (total > 128 * 1024) throw new IOException(SIZE_LIMIT);
                    headers.put(key, value);
                }
                result.put("headers", headers); result.put("status", response.code());
                result.put("url", response.request().url().toString());
                ResponseBody body = response.body();
                if (body == null || "HEAD".equals(call.request().method()) || response.code() == 204 ||
                    response.code() == 205 || response.code() >= 300 && response.code() < 400) {
                    result.put("data", ""); return result;
                }
                if (body.contentLength() > cap) throw new IOException(SIZE_LIMIT);
                byte[] bytes = readCapped(body.byteStream(), cap, this);
                checkActive();
                result.put("data", encoder.encode(bytes));
                return result;
            }
        } finally { pending.compareAndSet(call, null); }
    }

    static byte[] readCapped(InputStream in, int cap, BoundHttpExchange req) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(cap, 8192));
        byte[] buffer = new byte[8192];
        while (true) {
            req.checkActive();
            int read = in.read(buffer, 0, Math.min(buffer.length, cap - out.size() + 1));
            if (read < 0) break;
            if (read == 0) continue;
            if (read > cap - out.size()) throw new IOException(SIZE_LIMIT);
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }
}
