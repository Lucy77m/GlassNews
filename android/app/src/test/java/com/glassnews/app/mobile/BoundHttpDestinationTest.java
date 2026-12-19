package com.glassnews.app.mobile;

import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.Test;

public class BoundHttpDestinationTest {
    private static InetAddress address(int a,int b,int c,int d) throws Exception {
        return InetAddress.getByAddress(new byte[]{(byte)a,(byte)b,(byte)c,(byte)d});
    }
    private static ProxySelector fixed(Proxy p) {
        return new ProxySelector() {
            @Override public List<Proxy> select(URI uri) { return Collections.singletonList(p); }
            @Override public void connectFailed(URI uri, SocketAddress address, IOException e) { }
        };
    }
    @Test public void originalHostAndCheckedAddressesAreSeparateAndBothRetained() throws Exception {
        InetAddress first=address(8,8,4,4), second=address(1,1,1,1); // in-memory address values only
        BoundHttpDestination.Target target=BoundHttpDestination.parse("https://fixture.example.net/public/reading?limit=1",true,false);
        assertEquals(Arrays.asList(first,second),BoundHttpClient.checkedLookup(target.host,h -> Arrays.asList(first,second)));
        assertTrue(target.permits(first)); assertTrue(target.permits(second));
        Request r=BoundHttpExchange.request(target,"GET",null,null,false);
        assertEquals("fixture.example.net",r.url().host());
        assertEquals("/public/reading",r.url().encodedPath()); assertEquals("limit=1",r.url().query());
        assertEquals(8443,BoundHttpDestination.forBackgroundFeed("https://feed.example.net:8443/news").uri.getPort());
    }
    @Test public void nonPublicDnsAndUnverifiableProxyAreRejectedBeforeUse() throws Exception {
        InetAddress local=address(192,168,2,42), publicPeer=address(8,8,4,4);
        BoundHttpDestination.Target web=BoundHttpDestination.parse("https://news.example.org",true,false);
        assertThrows(IOException.class,() -> BoundHttpDestination.parse("https://news.example.org./feed",true,false));
        assertThrows(IOException.class,() -> BoundHttpClient.checkedLookup(web.host,h -> Arrays.asList(publicPeer,local)));
        assertFalse(web.permits(local));
        assertThrows(IOException.class,() -> BoundHttpDestination.requireDirect(web.uri,
            fixed(new Proxy(Proxy.Type.HTTP,new InetSocketAddress(local,8080)))));
        BoundHttpDestination.requireDirect(web.uri,fixed(Proxy.NO_PROXY));
    }
    @Test public void benchmarkDnsCannotEnterPublicRoutesEvenWithAnotherPublicAnswer() throws Exception {
        BoundHttpDestination.Target target = BoundHttpDestination.parse("https://fixture.example.org/feed", true, false);
        InetAddress normal = address(8,8,4,4);
        for (int second : new int[]{18, 19}) {
            InetAddress benchmark = address(198,second,0,1);
            assertFalse(target.permits(benchmark));
            assertThrows(IOException.class, () -> BoundHttpClient.checkedLookup(target.host,
                host -> Collections.singletonList(benchmark)));
            assertThrows(IOException.class, () -> BoundHttpClient.checkedLookup(target.host,
                host -> Arrays.asList(normal, benchmark)));
        }
        assertEquals(Collections.singletonList(normal), BoundHttpClient.checkedLookup(target.host,
            host -> Collections.singletonList(normal)));
    }

    @Test public void optedInPrivateLiteralIsOnlyAllowedForTheSameScopedAddress() throws Exception {
        String url="https://192.168.2.42:8443/dav";
        assertThrows(IOException.class,() -> BoundHttpDestination.parse(url,false,false));
        assertThrows(IOException.class,() -> BoundHttpDestination.parse(url,true,true));
        BoundHttpDestination.Target scoped=BoundHttpDestination.parse(url,false,true);
        assertTrue(scoped.permits(address(192,168,2,42))); assertFalse(scoped.permits(address(192,168,2,43)));
    }
    @Test public void preservesActualWebdavExtensionMethodsUsingNormalLibraryRequests() throws Exception {
        BoundHttpDestination.Target scoped=BoundHttpDestination.parse("https://dav.example.org/store",false,false);
        for (String verb:new String[]{"MKCOL","PROPFIND","PUT","GET","DELETE"}) {
            Request request=BoundHttpExchange.request(scoped,verb,null,
                verb.equals("PROPFIND")?"<?xml version=\"1.0\"?><propfind/>":null,true);
            assertEquals(verb,request.method());
            OkHttpClient fixture=new OkHttpClient.Builder().addInterceptor(chain -> {
                assertEquals(verb,chain.request().method());
                return synthetic(chain.request(),verb.equals("PROPFIND")?207:200,new byte[]{1,2,3});
            }).build();
            BoundHttpExchange exchange=new BoundHttpExchange();
            assertEquals(verb.equals("PROPFIND")?207:200,exchange.run(fixture.newCall(request),3,bytes -> "ok").getInt("status"));
        }
    }
    @Test public void stopsAtLimitBeforePublishingAnyPartialResult() throws Exception {
        byte[] bytes={1,2,3,4,5,6}; BoundHttpExchange x=new BoundHttpExchange();
        assertArrayEquals(Arrays.copyOf(bytes,3),BoundHttpExchange.readCapped(new ByteArrayInputStream(bytes,0,3),3,x));
        ByteArrayInputStream longer=new ByteArrayInputStream(bytes);
        assertEquals(BoundHttpExchange.SIZE_LIMIT,assertThrows(IOException.class,
            () -> BoundHttpExchange.readCapped(longer,2,x)).getMessage());
        assertEquals("reads at most cap+one",3,longer.available());
    }
    @Test public void nativeCancellationReachesTheRunningOkHttpCall() throws Exception {
        CountDownLatch entered=new CountDownLatch(1), release=new CountDownLatch(1);
        OkHttpClient fixture=new OkHttpClient.Builder().addInterceptor(chain -> {
            entered.countDown();
            try { if (!release.await(5,TimeUnit.SECONDS)) throw new IOException("fixture deadline"); }
            catch (InterruptedException stop) {Thread.currentThread().interrupt();throw new IOException("fixture stopped");}
            return synthetic(chain.request(),200,new byte[]{1});
        }).build();
        Call call=fixture.newCall(new Request.Builder().url("https://fixture.example.org/read").build());
        BoundHttpExchange exchange=new BoundHttpExchange();
        ExecutorService worker=Executors.newSingleThreadExecutor();
        try {
            Future<?> result=worker.submit(() -> exchange.run(call,3,b -> "fixture"));
            assertTrue(entered.await(5,TimeUnit.SECONDS)); exchange.cancel();
            assertTrue(call.isCanceled()); release.countDown();
            assertThrows(ExecutionException.class,() -> result.get(5,TimeUnit.SECONDS));
        } finally {release.countDown();worker.shutdownNow();}
    }
    private static Response synthetic(Request request,int status,byte[] bytes) {
        return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("Fixture")
            .body(ResponseBody.create(bytes,null)).build();
    }
}
