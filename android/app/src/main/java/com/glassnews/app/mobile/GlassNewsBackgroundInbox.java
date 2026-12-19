package com.glassnews.app.mobile;

import android.util.AtomicFile;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Private v4 inbox: the producer and acknowledger share an atomic, bounded file. */
final class GlassNewsBackgroundInbox {
    private static final String FILE = "background_sync_inbox.json";
    private static final String EMPTY = "{\"items\":[]}";
    private static final int MAX_BYTES = 512 * 1024;
    private static final Object LOCK = new Object();

    private final AtomicFile file;

    GlassNewsBackgroundInbox(File filesDir) {
        this.file = new AtomicFile(new File(filesDir, FILE));
    }

    String snapshot() throws IOException, JSONException {
        synchronized (LOCK) {
            String raw = read();
            // Return the legacy array or object as-is; never clear simply because JS read it.
            items(raw);
            return raw;
        }
    }

    void append(List<BackgroundSyncConfigCodec.InboxItem> incoming) throws IOException, JSONException {
        synchronized (LOCK) {
            String raw = read();
            String updated = merge(raw, incoming);
            if (!raw.equals(updated)) write(updated);
        }
    }

    void acknowledge(Set<String> ids) throws IOException, JSONException {
        if (ids.isEmpty()) return;
        synchronized (LOCK) {
            String raw = read();
            String updated = excluding(raw, ids);
            if (!raw.equals(updated)) write(updated);
        }
    }

    static String merge(String raw, List<BackgroundSyncConfigCodec.InboxItem> incoming) throws JSONException {
        JSONArray existing = items(raw);
        Set<String> seen = new HashSet<>();
        JSONArray combined = new JSONArray();
        for (int i = 0; i < existing.length(); i++) {
            JSONObject row = existing.optJSONObject(i);
            if (row == null) continue;
            String id = row.optString("id");
            if (id.isEmpty() || seen.add(id)) combined.put(row);
        }
        for (BackgroundSyncConfigCodec.InboxItem item : incoming) {
            if (item != null && item.isValid() && seen.add(item.id)) combined.put(item.toJson());
        }
        JSONArray kept = new JSONArray();
        int start = Math.max(0, combined.length() - BackgroundSyncConfigCodec.MAX_INBOX_ITEMS);
        for (int i = start; i < combined.length(); i++) kept.put(combined.getJSONObject(i));
        return object(kept);
    }

    static String excluding(String raw, Set<String> ids) throws JSONException {
        JSONArray previous = items(raw);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < previous.length(); i++) {
            JSONObject row = previous.optJSONObject(i);
            if (row != null && !ids.contains(row.optString("id"))) kept.put(row);
        }
        return object(kept);
    }

    private static JSONArray items(String raw) throws JSONException {
        if (raw.startsWith("[")) return new JSONArray(raw);
        return new JSONObject(raw).getJSONArray("items");
    }

    private static String object(JSONArray rows) throws JSONException {
        return new JSONObject().put("items", rows).toString();
    }

    private String read() throws IOException {
        try (FileInputStream in = file.openRead()) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] block = new byte[8192];
            int count;
            while ((count = in.read(block)) != -1) {
                if (buffer.size() + count > MAX_BYTES) throw new IOException("Background inbox exceeds byte budget");
                buffer.write(block, 0, count);
            }
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8).trim();
        } catch (FileNotFoundException missing) {
            if (file.getBaseFile().exists()) throw missing;
            return EMPTY;
        }
    }

    private void write(String raw) throws IOException {
        byte[] bytes = raw.getBytes(StandardCharsets.UTF_8);
        // Fail without dropping the last valid snapshot if a probe exceeds the existing byte limit.
        if (bytes.length > MAX_BYTES) throw new IOException("Background inbox exceeds byte budget");
        FileOutputStream output = file.startWrite();
        try {
            output.write(bytes);
            file.finishWrite(output);
        } catch (IOException | RuntimeException failure) {
            file.failWrite(output);
            throw failure;
        }
    }
}
