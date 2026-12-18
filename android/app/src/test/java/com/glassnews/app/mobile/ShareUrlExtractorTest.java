package com.glassnews.app.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ShareUrlExtractorTest {

    private static String makeUrl(String scheme, String host, String path) {
        return scheme + "://" + host + path;
    }

    private static String dotted(String... parts) {
        return String.join(".", parts);
    }

    @Test
    public void extractsPublicHttpsUrlFromChineseShareText() {
        String host = dotted("news", "example", "com");
        String expected = makeUrl("https", host, "/world/tech-2026/");
        String text = "推荐这篇深度报道：" + expected + "，值得一读！";
        assertEquals(expected, ShareUrlExtractor.extractFirstPublicHttpUrl(text));
    }

    @Test
    public void skipsPrivateUrlAndPicksNextPublicUrl() {
        String privateHost = dotted("192", "168", "1", "10");
        String publicHost = dotted("example", "org");
        String expected = makeUrl("https", publicHost, "/news?id=42");
        String text =
            "内网调试 " + makeUrl("http", privateHost, "/admin") + " 以及公开报道 " + expected + ").";
        assertEquals(expected, ShareUrlExtractor.extractFirstPublicHttpUrl(text));
    }

    @Test
    public void rejectsLoopbackRfc1918LinkLocalAndFileUrls() {
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("http", dotted("127", "0", "0", "1") + ":8080", "/a")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(makeUrl("http", "localhost:3000", "/a"))
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("https", dotted("10", "0", "0", "5"), "/internal")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("https", dotted("172", "16", "0", "1"), "/secret")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("https", dotted("192", "168", "0", "2"), "/router")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("http", dotted("169", "254", "1", "2"), "/link-local")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(makeUrl("http", "[::1]:9000", "/test"))
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(makeUrl("file", "", "/etc/passwd"))
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("https", "user:pass@" + dotted("example", "com"), "/private")
            )
        );
        assertNull(
            ShareUrlExtractor.extractFirstPublicHttpUrl(
                makeUrl("https", dotted("nas", "local"), "/webdav")
            )
        );
    }

    @Test
    public void normalizesTitleFromSubjectOrRemainingText() {
        String url = makeUrl("https", dotted("example", "com"), "/a");
        assertEquals(
            "Breaking Report",
            ShareUrlExtractor.normalizeTitle("  Breaking Report  ", "Check " + url, url)
        );
        assertEquals(
            "Check this out",
            ShareUrlExtractor.normalizeTitle(null, "Check this out " + url, url)
        );
    }
}
