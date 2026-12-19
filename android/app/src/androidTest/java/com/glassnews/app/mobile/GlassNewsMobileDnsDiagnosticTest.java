package com.glassnews.app.mobile;

import android.app.Instrumentation;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ProxySelector;
import java.net.UnknownHostException;
import java.util.List;
import okhttp3.Dns;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

/** No Activity, HTTP client call, custom resolver, raw DNS answer or exception output. */
@RunWith(AndroidJUnit4.class)
public final class GlassNewsMobileDnsDiagnosticTest {
    @Test public void classifyOnlyTwoPublicHosts() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        assumeTrue("owned-avd-dns-only".equals(args.getString("a5Fixture")));
        String id = args.getString("a5RunId", "");
        assertTrue(id.matches("[a-f0-9]{32}"));
        Instrumentation runner = InstrumentationRegistry.getInstrumentation();
        Context app = runner.getTargetContext();
        assertEquals(37, Build.VERSION.SDK_INT);
        assertEquals("ranchu", Build.HARDWARE);
        assertTrue((app.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        ConnectivityManager cm = app.getSystemService(ConnectivityManager.class);
        assertNull(cm.getActiveNetwork());
        emit(runner, id, "READY");
        long until = SystemClock.elapsedRealtime() + 80000;
        while (SystemClock.elapsedRealtime() < until) {
            NetworkCapabilities cap = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                    cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                String bbc = classify("https://feeds.bbci.co.uk/sport/rss.xml");
                String hn = classify("https://hn.algolia.com/api/v1/items/43279239");
                emit(runner, id, "BBC_" + bbc + ":HN_" + hn);
                return;
            }
            SystemClock.sleep(250);
        }
        fail("No validated diagnostic network");
    }

    private static void emit(Instrumentation runner, String id, String state) {
        Bundle status = new Bundle();
        status.putString("a5Dns", id + ":" + state);
        runner.sendStatus(2, status);
    }

    private static String classify(String url) throws IOException {
        BoundHttpDestination.Target target = BoundHttpDestination.parse(url, true, false);
        try {
            BoundHttpDestination.requireDirect(target.uri, ProxySelector.getDefault());
        } catch (IOException blocked) {
            return "PROXY_REFUSED";
        }
        final List<InetAddress> answers;
        try {
            answers = Dns.SYSTEM.lookup(target.host);
        } catch (UnknownHostException unavailable) {
            return "DNS_ERROR";
        }
        boolean benchmarkOnly = !answers.isEmpty();
        for (InetAddress ip : answers) {
            byte[] b = ip.getAddress();
            benchmarkOnly &= b.length == 4 && (b[0] & 255) == 198 && (b[1] == 18 || b[1] == 19);
        }
        try {
            // Replay the same OS answers once through the production route filter.
            BoundHttpClient.checkedLookup(target.host, ignored -> answers);
            return "ACCEPTED";
        } catch (UnknownHostException blocked) {
            return benchmarkOnly ? "BENCHMARK_REFUSED" : "OTHER_REFUSED";
        }
    }
}
