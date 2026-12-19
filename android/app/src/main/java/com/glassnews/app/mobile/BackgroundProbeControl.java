package com.glassnews.app.mobile;

import java.io.InterruptedIOException;
import java.util.function.LongSupplier;

/** Package-private lifecycle policy; Android adapters only perform the requested operation. */
final class BackgroundProbeControl {
    interface Scheduler {
        boolean pending(); boolean matches(); void cancel(); boolean replace();
    }

    static boolean apply(boolean enabled, Scheduler scheduler) {
        if (!enabled) {
            if (scheduler.pending()) scheduler.cancel();
            return !scheduler.pending();
        }
        // Submitting the same job repeatedly restarts its periodic window; never pre-cancel it.
        return scheduler.matches() || scheduler.replace();
    }

    interface Effect { void run() throws Exception; }
    private final LongSupplier clock;
    private final long deadlineMs;
    private boolean stopped;
    private Runnable abort;

    BackgroundProbeControl(LongSupplier clock, long budgetMs) {
        this.clock = clock;
        this.deadlineMs = clock.getAsLong() + budgetMs;
    }
    synchronized void check() throws InterruptedIOException {
        if (stopped || Thread.currentThread().isInterrupted() || clock.getAsLong() >= deadlineMs) {
            throw new InterruptedIOException("Background sync stopped");
        }
    }
    synchronized int timeout(int normalMs) throws InterruptedIOException {
        check();
        return (int)Math.max(1L, Math.min((long) normalMs, deadlineMs - clock.getAsLong()));
    }
    synchronized void track(Runnable abort) throws InterruptedIOException { check(); this.abort = abort; }
    synchronized void untrack() { this.abort = null; }
    // The effect and stop are ordered: once stop returns, no append/notification can start.
    synchronized void effect(Effect effect) throws Exception { check(); effect.run(); }
    synchronized Runnable stop() { stopped = true; Runnable a = abort; abort = null; return a; }
}
