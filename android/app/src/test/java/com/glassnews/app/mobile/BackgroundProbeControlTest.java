package com.glassnews.app.mobile;

import static org.junit.Assert.*;
import java.io.InterruptedIOException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Test;

public class BackgroundProbeControlTest {
    static final class Fake implements BackgroundProbeControl.Scheduler {
        boolean present=true, same, accepts; int cancels, attempts;
        public boolean pending(){ return present; }
        public boolean matches(){ return same; }
        public void cancel(){ cancels++; present=false; }
        public boolean replace(){ attempts++; return accepts; }
    }
    @Test public void rejectedReplacementPreservesOldJob() {
        Fake f=new Fake(); assertFalse(BackgroundProbeControl.apply(true,f));
        assertEquals(1,f.attempts); assertEquals(0,f.cancels); assertTrue(f.present);
    }
    @Test public void equalScheduleDoesNotRestartAndDisableIsIdempotent() {
        Fake f=new Fake(); f.same=true; assertTrue(BackgroundProbeControl.apply(true,f)); assertEquals(0,f.attempts);
        assertTrue(BackgroundProbeControl.apply(false,f)); assertTrue(BackgroundProbeControl.apply(false,f)); assertEquals(1,f.cancels);
    }
    @Test public void runningProbeStopsWithoutAnotherExternalEffect() throws Exception {
        AtomicLong now=new AtomicLong(1); AtomicInteger changes=new AtomicInteger();
        BackgroundProbeControl c=new BackgroundProbeControl(now::get,1000L);
        c.track(changes::incrementAndGet); c.effect(changes::incrementAndGet);
        Runnable abort=c.stop(); assertNotNull(abort); abort.run();
        assertThrows(InterruptedIOException.class,()->c.effect(changes::incrementAndGet));
        assertThrows(InterruptedIOException.class,c::check); assertNull(c.stop()); assertEquals(2,changes.get());
    }
    @Test public void budgetAcrossRequestsPreventsLateWrites() throws Exception {
        AtomicLong now=new AtomicLong(10); BackgroundProbeControl c=new BackgroundProbeControl(now::get,2000L);
        now.set(1910); assertEquals(100,c.timeout(8000)); now.set(2010);
        assertThrows(InterruptedIOException.class,()->c.effect(()->fail("late write")));
        assertThrows(InterruptedIOException.class,()->c.track(()->fail("late request")));
    }
}
