package com.glassnews.app.mobile;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Admission rules only. OkHttp owns sockets, TLS identity verification and actual HTTP semantics. */
final class BoundHttpDestination {
    static final String REJECTED = "NETWORK_DESTINATION_REJECTED";
    static final String PROXY_UNVERIFIABLE = "NETWORK_PROXY_UNVERIFIABLE";
    private BoundHttpDestination() {}

    static final class Target {
        final URI uri;
        final String host;
        final InetAddress privateLiteral;
        Target(URI uri, String host, InetAddress privateLiteral) {
            this.uri = uri; this.host = host; this.privateLiteral = privateLiteral;
        }
        boolean permits(InetAddress peer) {
            return privateLiteral == null ? isPublicAddress(peer) : privateLiteral.equals(peer);
        }
    }

    static Target parse(String raw, boolean publicOnly, boolean allowPrivateLan) throws IOException {
        return parse(raw, publicOnly, allowPrivateLan, publicOnly);
    }

    static Target forBackgroundFeed(String raw) throws IOException {
        // Preserve the existing explicit HTTPS feed-port policy of the background probe.
        if (!BackgroundSyncConfigCodec.isPublicHttpsUrl(raw)) throw new IOException(REJECTED);
        return parse(raw, true, false, false);
    }

    private static Target parse(String raw, boolean publicOnly, boolean allowPrivateLan, boolean standardPort) throws IOException {
        if (raw == null || raw.length() > 8192) throw new IOException(REJECTED);
        final URI uri;
        try { uri = new URI(raw); } catch (URISyntaxException invalid) { throw new IOException(REJECTED); }
        String scheme = uri.getScheme();
        if (!("https".equals(scheme) || publicOnly && "http".equals(scheme)) ||
            uri.getHost() == null || uri.getRawUserInfo() != null) throw new IOException(REJECTED);
        int port = uri.getPort();
        if (port != -1 && (port < 1 || port > 65535 || standardPort && port != 80 && port != 443)) throw new IOException(REJECTED);
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if (host.indexOf(':') >= 0 || host.startsWith("[") || host.endsWith(".") || host.endsWith(".local") ||
            host.equals("localhost") || host.endsWith(".localhost") || host.endsWith(".internal") ||
            host.endsWith(".home.arpa")) throw new IOException(REJECTED);
        int[] octets = LanPinningVerifier.parseIpv4Octets(host);
        if (octets != null) {
            byte[] bytes = {(byte)octets[0], (byte)octets[1], (byte)octets[2], (byte)octets[3]};
            InetAddress address = InetAddress.getByAddress(bytes);
            if (!isPublicAddress(address)) {
                if (!publicOnly && allowPrivateLan && LanPinningVerifier.isPrivateLanIpv4(host)) return new Target(uri, host, address);
                throw new IOException(REJECTED);
            }
        } else if (host.matches("[0-9.]+")) throw new IOException(REJECTED);
        return new Target(uri, host, null);
    }

    /** Never silently route around a configured proxy. Its upstream peer is not observable. */
    static void requireDirect(URI uri, ProxySelector selector) throws IOException {
        final List<Proxy> routes;
        try { routes = selector == null ? null : selector.select(uri); }
        catch (RuntimeException failure) { throw new IOException(PROXY_UNVERIFIABLE); }
        if (selector != null && (routes == null || routes.isEmpty() || routes.get(0) == null ||
            routes.get(0).type() != Proxy.Type.DIRECT)) throw new IOException(PROXY_UNVERIFIABLE);
    }

    /** This list goes directly to the HTTP client's route selector; there is no second OS lookup. */
    static List<InetAddress> publicAnswers(List<InetAddress> input) throws UnknownHostException {
        if (input == null || input.isEmpty()) throw new UnknownHostException(REJECTED);
        ArrayList<InetAddress> approved = new ArrayList<>(input.size());
        for (InetAddress address : input) {
            if (!isPublicAddress(address)) throw new UnknownHostException(REJECTED);
            approved.add(address);
        }
        return Collections.unmodifiableList(approved);
    }

    static boolean isPublicAddress(InetAddress address) {
        if (address == null || address.isAnyLocalAddress() || address.isLoopbackAddress() ||
            address.isLinkLocalAddress() || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) return isPublicIpv4(bytes, 0);
        if (bytes.length != 16) return false;
        int first = bytes[0] & 0xff;
        if ((first & 0xe0) == 0x20) {
            if (first == 0x20 && bytes[1] == 0x01) {
                int third = bytes[2] & 0xff, fourth = bytes[3] & 0xff;
                if (third < 0x02 || (third == 0x0d && fourth == 0xb8)) return false;
            }
            if (first == 0x20 && bytes[1] == 0x02) return false;
            return !(first == 0x3f && (bytes[1] & 0xff) == 0xff && (bytes[2] & 0xf0) == 0);
        }
        // The standard well-known NAT64 prefix is public only for a public embedded IPv4 address.
        if (first != 0x00 || (bytes[1] & 0xff) != 0x64 ||
            (bytes[2] & 0xff) != 0xff || (bytes[3] & 0xff) != 0x9b) return false;
        for (int i = 4; i < 12; i++) if (bytes[i] != 0) return false;
        return isPublicIpv4(bytes, 12);
    }

    private static boolean isPublicIpv4(byte[] bytes, int start) {
        int a = bytes[start] & 0xff, b = bytes[start + 1] & 0xff, c = bytes[start + 2] & 0xff;
        if (a == 0 || a == 10 || a == 127 || a >= 224) return false;
        if (a == 100 && b >= 64 && b <= 127) return false;
        if (a == 169 && b == 254 || a == 172 && b >= 16 && b <= 31) return false;
        if (a == 192 && (b == 168 || b == 0 && (c == 0 || c == 2) || b == 88 && c == 99)) return false;
        if (a == 198 && (b == 18 || b == 19 || b == 51 && c == 100)) return false;
        return !(a == 203 && b == 0 && c == 113);
    }
}
