package com.glassnews.app.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.Call;
import okhttp3.Request;

/** A small bounded queue shared by native HTTP flows; cancellation reaches the real OkHttp Call. */
final class BoundHttpPluginTransport {
    interface LocalAccess { String deniedReason(String scope, boolean userInitiated); }
    private final LocalAccess localAccess;
    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(4, 4, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(32), r -> { Thread t = new Thread(r, "glassnews-http"); t.setDaemon(true); return t; });
    private final ScheduledThreadPoolExecutor clock = new ScheduledThreadPoolExecutor(1, r -> {
        Thread t = new Thread(r, "glassnews-http-deadline"); t.setDaemon(true); return t;
    });
    BoundHttpPluginTransport(LocalAccess access) {
        localAccess = access; clock.setRemoveOnCancelPolicy(true); workers.allowCoreThreadTimeOut(true);
    }

    void request(PluginCall call) {
        String id = call.getString("requestId", "");
        if (!id.matches("[a-z0-9-]{1,64}")) { call.reject("NETWORK_REQUEST_REJECTED", "NETWORK_REQUEST_REJECTED"); return; }
        Job job = new Job(id, call);
        if (jobs.putIfAbsent(id, job) != null) { call.reject("NETWORK_REQUEST_REJECTED","NETWORK_REQUEST_REJECTED"); return; }
        int budget = clamp(call.getInt("readTimeout", 12000));
        job.task = new FutureTask<>(() -> { job.run(budget); return null; });
        try {
            job.alarm = clock.schedule(() -> job.stop("NETWORK_REQUEST_TIMEOUT"), budget, TimeUnit.MILLISECONDS);
            if (!job.done.get()) workers.execute(job.task); else job.alarm.cancel(false);
        } catch (RejectedExecutionException busy) { job.stop("NETWORK_REQUEST_BUSY"); }
    }

    void cancel(String id) { if (id != null) { Job job = jobs.get(id); if (job != null) job.stop(BoundHttpExchange.CANCELLED); } }
    void close() {
        for (Job job : jobs.values()) job.stop(BoundHttpExchange.CANCELLED);
        workers.shutdownNow(); clock.shutdownNow();
    }
    private static int clamp(int ms) { return Math.max(1, Math.min(45000, ms)); }
    private static String publicError(Exception failure, boolean cancelled) {
        if (cancelled) return BoundHttpExchange.CANCELLED;
        if (failure instanceof java.io.InterruptedIOException) return "NETWORK_REQUEST_TIMEOUT";
        String msg = failure.getMessage();
        if (BoundHttpDestination.REJECTED.equals(msg) || BoundHttpDestination.PROXY_UNVERIFIABLE.equals(msg) ||
            BoundHttpExchange.REJECTED.equals(msg) || BoundHttpExchange.SIZE_LIMIT.equals(msg) ||
            "LOCAL_NETWORK_PERMISSION_DENIED".equals(msg) || "LOCAL_NETWORK_MANUAL_ACTION_REQUIRED".equals(msg) ||
            "LOCAL_NETWORK_UNAVAILABLE".equals(msg)) return msg;
        return "NETWORK_REQUEST_FAILED";
    }

    private final class Job {
        final String id; final PluginCall callback;
        final AtomicBoolean done = new AtomicBoolean();
        final BoundHttpExchange exchange = new BoundHttpExchange();
        volatile FutureTask<Void> task; volatile ScheduledFuture<?> alarm;
        Job(String id, PluginCall callback) { this.id=id; this.callback=callback; }
        void finish() {
            jobs.remove(id, this);
            ScheduledFuture<?> deadline = alarm; if (deadline != null) deadline.cancel(false);
        }
        void stop(String reason) {
            if (!done.compareAndSet(false, true)) return;
            exchange.cancel();
            FutureTask<Void> active = task;
            if (active != null) { active.cancel(true); workers.remove(active); }
            finish(); callback.reject(reason, reason);
        }
        void run(int budget) {
            try {
                exchange.checkActive();
                String scope = callback.getString("scope", "");
                boolean publicOnly = "public".equals(scope);
                if (!(publicOnly || "webdav".equals(scope) || "other".equals(scope))) throw new IOException(BoundHttpExchange.REJECTED);
                String format = callback.getString("responseType", "text");
                boolean base64 = "blob".equals(format);
                if (!base64 && !"text".equals(format)) throw new IOException(BoundHttpExchange.REJECTED);
                boolean allowLan = !publicOnly && Boolean.TRUE.equals(callback.getBoolean("allowLan", false));
                BoundHttpDestination.Target target = BoundHttpDestination.parse(callback.getString("url"), publicOnly, allowLan);
                if (target.privateLiteral != null) {
                    String deny = localAccess.deniedReason(scope, Boolean.TRUE.equals(callback.getBoolean("userInitiated", false)));
                    if (deny != null) throw new IOException(deny);
                }
                String method = callback.getString("method", "GET").toUpperCase(Locale.ROOT);
                Request req = BoundHttpExchange.request(target, method, callback.getObject("headers"), callback.getString("data"), !publicOnly);
                Call call = BoundHttpClient.newCall(target, req, clamp(callback.getInt("connectTimeout", budget)), budget, budget);
                JSObject result = exchange.run(call, base64, callback.getInt("maxBytes", 4 * 1024 * 1024));
                if (done.compareAndSet(false,true)) { finish(); callback.resolve(result); }
            } catch (Exception failure) {
                if (done.compareAndSet(false,true)) {
                    finish(); String reason = publicError(failure, exchange.wasCancelled()); callback.reject(reason, reason);
                }
            }
        }
    }
}
