package com.glassnews.app.mobile;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Connection;
import okhttp3.Dns;
import okhttp3.OkHttpClient;
import okhttp3.Request;

/** Android's stock trust manager, TLS provider, certificate validation and hostname verifier are unchanged. */
final class BoundHttpClient {
    private BoundHttpClient() {}

    static List<InetAddress> checkedLookup(String hostname, Dns upstream) throws java.net.UnknownHostException {
        int[] ip = LanPinningVerifier.parseIpv4Octets(hostname);
        if (ip != null) {
            // Literal admission happens before Call creation. No private hostname resolution is allowed.
            byte[] bytes = {(byte)ip[0], (byte)ip[1], (byte)ip[2], (byte)ip[3]};
            return Collections.singletonList(InetAddress.getByAddress(bytes));
        }
        return BoundHttpDestination.publicAnswers(upstream.lookup(hostname));
    }

    private static final class ClientHolder {
        static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .dns(host -> checkedLookup(host, Dns.SYSTEM))
            .addNetworkInterceptor(chain -> {
                Request request = chain.request();
                BoundHttpDestination.Target target = request.tag(BoundHttpDestination.Target.class);
                Connection conn = chain.connection();
                if (target == null || conn == null || !target.host.equalsIgnoreCase(request.url().host()) ||
                    conn.route().proxy().type() != Proxy.Type.DIRECT || !target.permits(conn.socket().getInetAddress())) {
                    throw new IOException(BoundHttpDestination.REJECTED);
                }
                return chain.proceed(request);
            })
            .build();
    }

    static Call newCall(BoundHttpDestination.Target target, Request request, int connectMs, int readMs, int totalMs) throws IOException {
        BoundHttpDestination.requireDirect(target.uri, ProxySelector.getDefault());
        if (!target.host.equalsIgnoreCase(request.url().host())) throw new IOException(BoundHttpDestination.REJECTED);
        // Use only the user's selected DIRECT route after checking it. Do not quietly bypass a configured proxy.
        OkHttpClient client = ClientHolder.CLIENT.newBuilder().proxy(Proxy.NO_PROXY)
            .connectTimeout(connectMs, TimeUnit.MILLISECONDS).readTimeout(readMs, TimeUnit.MILLISECONDS)
            .writeTimeout(readMs, TimeUnit.MILLISECONDS).callTimeout(totalMs, TimeUnit.MILLISECONDS).build();
        return client.newCall(request.newBuilder().tag(BoundHttpDestination.Target.class, target).build());
    }
}
