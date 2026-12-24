#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;

use gn_domain::{TimePolicy, TimeTrust};
use gn_ingest::sources::cn_html_rss::parse_aibase_html;
use gn_ingest::sources::cn_json::{
    build_cls_roll_url, parse_bilibili_hotword, parse_bilibili_popular, parse_cls_json,
    parse_dongqiudi_json, parse_ifeng_html, parse_jin10_js, parse_juejin_json, parse_kr36_json,
    parse_netease_json, parse_qqnews_json, parse_sspai_json, parse_thepaper_json, parse_tieba_json,
    parse_wallstreetcn_json, parse_zhihu_json,
};
use gn_ingest::sources::cn_observation::{
    parse_baidu_cards, parse_baidu_html, parse_douyin_word_list, parse_hupu_html,
    parse_toutiao_json, parse_weibo_json,
};
use gn_ingest::sources::helpers::parse_rss_items;
use gn_ingest::{
    find_cn_source, has_domain_drift, normalize_items, RawFeedItem, CN_DIRECT_SOURCES,
};

#[test]
fn registry_locks_exact_27_cn_direct_sources_and_time_policies() {
    assert_eq!(CN_DIRECT_SOURCES.len(), 27);
    let ids: HashSet<&str> = CN_DIRECT_SOURCES.iter().map(|s| s.id).collect();
    assert_eq!(ids.len(), 27);

    let obs: HashSet<&str> = CN_DIRECT_SOURCES
        .iter()
        .filter(|s| s.time_policy == TimePolicy::ObservationOnly)
        .map(|s| s.id)
        .collect();
    let expected_obs: HashSet<&str> = ["weibo", "baidu", "toutiao", "douyin", "hupu"]
        .into_iter()
        .collect();
    assert_eq!(obs, expected_obs);

    for required in [
        "weibo",
        "baidu",
        "toutiao",
        "douyin",
        "hupu",
        "dongqiudi",
        "cls",
        "thepaper",
        "zhihu",
        "bilibili",
        "ithome",
        "sspai",
        "juejin",
        "qbitai",
        "aibase",
        "wallstreetcn",
        "qqnews",
        "netease",
        "kr36",
        "jin10",
        "ifeng",
        "tieba",
        "chinanews-sport",
        "ifanr",
        "infoq-cn",
        "yystv",
        "gcores",
    ] {
        let meta = find_cn_source(required).unwrap();
        assert!(meta.default_enabled);
        assert_eq!(meta.network_tier, "cn-direct");
        assert_eq!(meta.region, "cn");
    }
}

#[test]
fn observation_only_sources_never_emit_published_at_ms() {
    let now = 1_765_000_000_000_i64;
    for id in ["weibo", "baidu", "toutiao", "douyin", "hupu"] {
        let meta = find_cn_source(id).unwrap();
        // Inject a malicious declared timestamp to prove TrustedTimestamp::resolve strips it.
        let fake_raw = vec![RawFeedItem {
            external_id: Some("1".to_string()),
            title: "测试热搜词条".to_string(),
            excerpt: "热搜摘要".to_string(),
            url: "https://example.com/1".to_string(),
            author_handle: None,
            declared_published_ms: Some(now - 10_000),
            declared_updated_ms: Some(now - 5_000),
            source_rank: Some(1),
            heat_raw: Some("热度 100".to_string()),
            engagement_score: 100.0,
            raw_payload: serde_json::json!({}),
        }];
        let normalized = normalize_items(meta, fake_raw, now);
        assert_eq!(normalized.len(), 1);
        assert_eq!(normalized[0].time_trust, TimeTrust::ObservedOnly);
        assert_eq!(normalized[0].published_at_ms, None);
    }
}

#[test]
fn parses_all_5_observation_only_adapters_offline() {
    let weibo = parse_weibo_json(&serde_json::json!({
        "data": {
            "realtime": [
                { "word": "广告词", "is_ad": 1, "num": 999 },
                { "word": "国产芯片突破", "mid": "m1", "num": 120000, "category": "科技", "label_name": "沸" }
            ]
        }
    }));
    assert_eq!(weibo.len(), 1);
    assert_eq!(weibo[0].title, "国产芯片突破");
    assert_eq!(weibo[0].declared_published_ms, None);

    let baidu_html = r#"<html><!--s-data:{"data":{"cards":[{"content":[{"word":"百度头条","url":"https://www.baidu.com/s?wd=1","desc":"摘要","hotScore":"4800000"}]}]}}--></html>"#;
    let baidu = parse_baidu_html(baidu_html).unwrap();
    assert_eq!(baidu.len(), 1);
    assert_eq!(baidu[0].title, "百度头条");
    assert_eq!(baidu[0].declared_published_ms, None);
    assert_eq!(
        parse_baidu_cards(&[serde_json::json!({"content":[{"content":[{"word":"嵌套热搜"}]}]})])
            .len(),
        1
    );

    let toutiao = parse_toutiao_json(&serde_json::json!({
        "data": [{ "Title": "头条热榜第一", "Url": "https://www.toutiao.com/trending/1", "HotValue": "3500000", "ClusterId": "c1", "LabelDesc": "热" }]
    }));
    assert_eq!(toutiao.len(), 1);
    assert_eq!(toutiao[0].declared_published_ms, None);

    let douyin = parse_douyin_word_list(&[
        serde_json::json!({ "word": "抖音热点测试", "sentence_id": "s123", "hot_value": 9800000 }),
    ]);
    assert_eq!(douyin.len(), 1);
    assert_eq!(douyin[0].url, "https://www.douyin.com/hot/s123");
    assert_eq!(douyin[0].declared_published_ms, None);

    let hupu_html = r#"<html><body><a href="/63000123.html">步行街讨论NBA季后赛</a><a href="/about.html">短</a></body></html>"#;
    let hupu = parse_hupu_html(hupu_html);
    assert_eq!(hupu.len(), 1);
    assert_eq!(hupu[0].url, "https://bbs.hupu.com/63000123.html");
    assert_eq!(hupu[0].declared_published_ms, None);
}

#[test]
fn parses_all_source_declared_json_html_and_rss_adapters_offline() {
    let now = 1_765_000_000_000_i64;

    assert!(build_cls_roll_url(25).contains("sign=9f0feef1de4b45119e6bb5a9a39222f2"));
    let cls = parse_cls_json(&serde_json::json!({
        "data": { "roll_data": [{ "id": 101, "title": "央行最新公告", "brief": "流动性充裕", "ctime": 1764999000, "reading_num": 5000 }] }
    }));
    assert_eq!(cls.len(), 1);
    assert_eq!(cls[0].declared_published_ms, Some(1_764_999_000_000));

    let dqd = parse_dongqiudi_json(&serde_json::json!({
        "articles": [{ "id": 1, "title": "欧冠焦点战", "share": "https://www.dongqiudi.com/article/1", "published_at": "2026-12-19 15:31:08" }]
    }));
    assert_eq!(dqd.len(), 1);
    assert!(dqd[0].declared_published_ms.is_some());

    let paper = parse_thepaper_json(&serde_json::json!({
        "data": { "hotNews": [{ "contId": "99", "name": "澎湃深度报道", "pubTimeLong": 1764999000000_i64, "praiseTimes": 300 }] }
    }));
    assert_eq!(paper.len(), 1);
    assert_eq!(paper[0].declared_published_ms, Some(1_764_999_000_000));

    let zhihu = parse_zhihu_json(&serde_json::json!({
        "data": [{ "target": { "id": "42", "title": "如何评价 Rust v2", "url": "https://api.zhihu.com/questions/42", "created": 1764999000 } }]
    }));
    assert_eq!(zhihu.len(), 1);
    assert_eq!(zhihu[0].url, "https://www.zhihu.com/question/42");

    let bili = parse_bilibili_popular(&serde_json::json!({
        "data": { "list": [{ "bvid": "BV1xx", "title": "硬核科普视频", "pubdate": 1764999000, "owner": { "name": "科技UP" }, "stat": { "view": 150000 } }] }
    }));
    assert_eq!(bili.len(), 1);
    assert_eq!(bili[0].author_handle.as_deref(), Some("科技UP"));
    assert_eq!(
        parse_bilibili_hotword(&serde_json::json!({ "list": [{ "keyword": "B站热词", "heat_score": 100 }] })).len(),
        1
    );

    let sspai = parse_sspai_json(&serde_json::json!({
        "data": [{ "id": 88, "title": "效率工具指南", "summary": "桌面端工作流", "released_time": 1764999000, "like_count": 42, "author": { "nickname": "派友" } }]
    }));
    assert_eq!(sspai.len(), 1);

    let juejin = parse_juejin_json(&serde_json::json!({
        "data": [{ "content": { "content_id": "j1", "title": "Rust 异步并发实践", "brief": "Tokio 深入", "ctime": "1764999000" }, "content_counter": { "hot_rank": 1200 }, "author": { "name": "开发者" } }]
    }));
    assert_eq!(juejin.len(), 1);

    let wscn = parse_wallstreetcn_json(&serde_json::json!({
        "data": { "items": [{ "id": "w1", "title": "美股盘前动态", "content_text": "科技股走强", "display_time": 1764999000 }] }
    }));
    assert_eq!(wscn.len(), 1);

    let qq = parse_qqnews_json(&serde_json::json!({
        "idlist": [{ "newslist": [
            { "id": "TIP01", "title": "跳过提示" },
            { "id": "q1", "title": "腾讯新闻热点", "url": "https://new.qq.com/rain/a/q1", "timestamp": 1764999000, "hotEvent": { "hotScore": 8888 } }
        ] }]
    }));
    assert_eq!(qq.len(), 1);

    let netease = parse_netease_json(&serde_json::json!({
        "data": { "list": [{ "docid": "N1", "title": "网易热闻", "source": "澎湃", "ptime": "2026-12-19 10:00:00", "hotScore": 1234 }] }
    }));
    assert_eq!(netease.len(), 1);

    let kr36 = parse_kr36_json(&serde_json::json!({
        "data": { "itemList": [{ "itemId": "k1", "templateMaterial": { "widgetTitle": "36氪AI融资快讯", "widgetContent": "完成B轮融资", "publishTime": 1764999000000_i64 } }] }
    }));
    assert_eq!(kr36.len(), 1);

    let jin10 = parse_jin10_js(
        r#"var newest = [{"id":"j10","time":"2026-12-19 14:00:00","data":{"content":"【市场快讯】原油期货上涨2%"}}];"#,
    )
    .unwrap();
    assert_eq!(jin10.len(), 1);
    assert_eq!(jin10[0].title, "市场快讯");

    let ifeng = parse_ifeng_html(
        "var allData = {\"hotNews1\":[{\"id\":\"if1\",\"title\":\"凤凰要闻\",\"url\":\"https://news.ifeng.com/c/1\",\"newsTime\":\"2026-12-19 12:00:00\"}]};\n",
    )
    .unwrap();
    assert_eq!(ifeng.len(), 1);

    let tieba = parse_tieba_json(&serde_json::json!({
        "data": { "bang_topic": { "topic_list": [{ "topic_id": "tb1", "topic_name": "贴吧热门话题", "topic_url": "https://tieba.baidu.com/hottopic/browse/hottopic?topic_id=1", "discuss_num": 5000, "create_time": 1764999000 }] } }
    }));
    assert_eq!(tieba.len(), 1);

    let aibase = parse_aibase_html(
        r#"<html><body><a href="/zh/news/12345"><h3>10分钟前 AIbase 国产开源模型发布</h3><p>支持长上下文</p><time>10分钟前</time></a></body></html>"#,
        now,
    );
    assert_eq!(aibase.len(), 1);
    assert_eq!(aibase[0].title, "国产开源模型发布");
    assert_eq!(aibase[0].declared_published_ms, Some(now - 600_000));

    let rss_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>Feed</title>
      <item>
        <title>RSS 测试新闻</title>
        <link>https://www.ifanr.com/1600000</link>
        <description><![CDATA[<p>爱范儿深度报道</p>]]></description>
        <pubDate>Sat, 19 Dec 2026 08:00:00 +0000</pubDate>
      </item>
    </channel></rss>"#;
    let rss = parse_rss_items(rss_xml, 10, Some("爱范儿")).unwrap();
    assert_eq!(rss.len(), 1);
    assert!(rss[0].declared_published_ms.is_some());
}

#[test]
fn domain_drift_detector_matches_subdomains_and_flags_drift() {
    assert!(!has_domain_drift(
        "https://api.zhihu.com/topstory/hot-list",
        &["zhihu.com"]
    ));
    assert!(!has_domain_drift("https://zhihu.com/", &["zhihu.com"]));
    assert!(has_domain_drift(
        "https://evil-zhihu.com/phish",
        &["zhihu.com"]
    ));
}
