use std::fmt;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use serde::{Deserialize, Serialize};
use thiserror::Error;
use url::{Host, Url};

use crate::error::GnError;

/// Maximum accepted URL length (bytes) for outbound fetching.
pub const MAX_URL_LEN: usize = 2048;

/// Exhaustive IP classification used by the post-resolution SSRF guard.
///
/// Only [`IpClass::Public`] is allowed for outbound fetches. Everything else
/// (loopback, private, link-local, cloud metadata, unspecified, IPv4-mapped /
/// IPv4-compatible, multicast, broadcast, documentation, benchmarking,
/// shared address space and reserved ranges) is blocked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IpClass {
    Public,
    Private,
    Loopback,
    LinkLocal,
    CloudMetadata,
    Unspecified,
    SharedAddressSpace,
    Benchmarking,
    Documentation,
    Multicast,
    Broadcast,
    Reserved,
    Ipv4Mapped,
    Ipv4Compatible,
}

impl IpClass {
    /// Only globally routable public unicast addresses are allowed.
    #[must_use]
    pub const fn is_public(self) -> bool {
        matches!(self, Self::Public)
    }

    /// Inverse of [`IpClass::is_public`].
    #[must_use]
    pub const fn is_blocked(self) -> bool {
        !self.is_public()
    }
}

/// Classify an IPv4 address (pure, total).
#[must_use]
pub fn classify_ipv4(ip: Ipv4Addr) -> IpClass {
    let bits = ip.to_bits();
    let a = (bits >> 24) as u8;
    let b = (bits >> 16) as u8;
    let c = (bits >> 8) as u8;
    let d = bits as u8;

    if bits == 0 {
        IpClass::Unspecified
    } else if a == 0 {
        IpClass::Reserved
    } else if a == 127 {
        IpClass::Loopback
    } else if a == 169 && b == 254 {
        if c == 169 && d == 254 {
            IpClass::CloudMetadata
        } else {
            IpClass::LinkLocal
        }
    } else if a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) {
        IpClass::Private
    } else if a == 100 && (64..=127).contains(&b) {
        IpClass::SharedAddressSpace
    } else if a == 198 && (b == 18 || b == 19) {
        IpClass::Benchmarking
    } else if (a == 192 && b == 0 && c == 2)
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
    {
        IpClass::Documentation
    } else if (a == 192 && b == 0 && c == 0) || (a == 192 && b == 88 && c == 99) {
        IpClass::Reserved
    } else if bits == u32::MAX {
        IpClass::Broadcast
    } else if a >= 240 {
        IpClass::Reserved
    } else if a >= 224 {
        IpClass::Multicast
    } else {
        IpClass::Public
    }
}

/// Classify an IPv6 address (pure, total).
#[must_use]
pub fn classify_ipv6(ip: Ipv6Addr) -> IpClass {
    let bits = ip.to_bits();
    let s0 = (bits >> 112) as u16;
    let s1 = (bits >> 96) as u16;
    let s2 = (bits >> 80) as u16;
    let s3 = (bits >> 64) as u16;
    let s4 = (bits >> 48) as u16;
    let s5 = (bits >> 32) as u16;
    let s6 = (bits >> 16) as u16;
    let s7 = bits as u16;

    if bits == 0 {
        IpClass::Unspecified
    } else if bits == 1 {
        IpClass::Loopback
    } else if (bits >> 32) == 0xffff {
        // ::ffff:0:0/96 (IPv4-mapped, including private/metadata/loopback).
        IpClass::Ipv4Mapped
    } else if (bits >> 32) == 0 {
        // ::/96 IPv4-compatible (excluding :: and ::1 handled above).
        IpClass::Ipv4Compatible
    } else if s0 == 0xfd00
        && s1 == 0x0ec2
        && s2 == 0
        && s3 == 0
        && s4 == 0
        && s5 == 0
        && s6 == 0
        && s7 == 0x0254
    {
        // AWS IPv6 metadata endpoint fd00:ec2::254.
        IpClass::CloudMetadata
    } else if (s0 & 0xffc0) == 0xfe80 {
        IpClass::LinkLocal
    } else if (s0 & 0xfe00) == 0xfc00 || (s0 & 0xffc0) == 0xfec0 {
        // Unique-local fc00::/7 (including fd00::/8) and deprecated site-local.
        IpClass::Private
    } else if (s0 & 0xff00) == 0xff00 {
        IpClass::Multicast
    } else if s0 == 0x2001 && s1 == 0x0db8 {
        IpClass::Documentation
    } else if s0 == 0x2001 && s1 == 0x0002 && s2 == 0 {
        IpClass::Benchmarking
    } else if s0 == 0x0100 && s1 == 0 && s2 == 0 && s3 == 0 {
        IpClass::Reserved
    } else if s0 == 0x2001 && (s1 & 0xfe00) == 0 {
        // 2001::/23 IETF protocol assignments (Teredo, ORCHID, ...).
        IpClass::Reserved
    } else if s0 == 0x2002 {
        // 6to4 relay anycast/embedded IPv4.
        IpClass::Reserved
    } else if (s0 & 0xf000) == 0xf000 {
        // Remaining f000::/4 (includes deprecated fe00::/9).
        IpClass::Reserved
    } else {
        IpClass::Public
    }
}

/// Classify an IP address (pure, total).
#[must_use]
pub fn classify_ip(ip: IpAddr) -> IpClass {
    match ip {
        IpAddr::V4(v4) => classify_ipv4(v4),
        IpAddr::V6(v6) => classify_ipv6(v6),
    }
}

/// Why a URL was rejected by the SSRF guard.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum UrlRejection {
    #[error("url is empty")]
    Empty,
    #[error("url exceeds {MAX_URL_LEN} bytes")]
    TooLong,
    #[error("url cannot be parsed")]
    Parse,
    #[error("scheme not allowed: {0}")]
    SchemeNotAllowed(String),
    #[error("embedded userinfo is not allowed")]
    UserInfo,
    #[error("port not allowed: {0}")]
    PortNotAllowed(u16),
    #[error("missing host")]
    MissingHost,
    #[error("local or metadata hostname is not allowed: {0}")]
    BlockedHostname(String),
    #[error("domain did not resolve to any address")]
    NoResolvedAddress,
    #[error("ip address is not public: {0:?}")]
    BlockedIp(IpClass),
    #[error("resolved address is not public: {0:?}")]
    BlockedResolvedIp(IpClass),
}

impl From<UrlRejection> for GnError {
    fn from(value: UrlRejection) -> Self {
        Self::UrlRejected(value.to_string())
    }
}

/// A URL that has passed the full SSRF guard.
///
/// Fields are private and the only constructor is [`verify_public_url`], so
/// outbound HTTP clients can demand this type to make "unverified URL" bugs
/// unrepresentable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedPublicUrl {
    url: Url,
}

impl VerifiedPublicUrl {
    /// Canonical URL string.
    #[must_use]
    pub fn as_str(&self) -> &str {
        self.url.as_str()
    }

    /// Borrow the parsed URL.
    #[must_use]
    pub fn url(&self) -> &Url {
        &self.url
    }

    /// Host string (domain or IP literal).
    #[must_use]
    pub fn host_str(&self) -> Option<&str> {
        self.url.host_str()
    }

    /// Consume and return the parsed URL.
    #[must_use]
    pub fn into_url(self) -> Url {
        self.url
    }
}

impl fmt::Display for VerifiedPublicUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.url.as_str())
    }
}

fn authority_has_userinfo(raw: &str) -> bool {
    let Some(scheme_end) = raw.find("://") else {
        return false;
    };
    let rest = &raw[scheme_end + 3..];
    let authority_end = rest
        .find(['/', '?', '#'])
        .unwrap_or(rest.len());
    rest[..authority_end].contains('@')
}

fn is_blocked_hostname(host: &str) -> bool {
    if host.is_empty() || !host.contains('.') {
        return true;
    }
    matches!(
        host,
        "localhost" | "metadata.google.internal" | "metadata" | "instance-data" | "metadata.azure.com"
    ) || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
}

/// Structural SSRF pre-check that needs no DNS resolution.
///
/// Validates length, scheme, userinfo, port (only 80/443), hostname blocklist
/// and literal-IP classification. Domain hosts still require resolved
/// addresses via [`verify_public_url`] before any connection is made.
pub fn parse_public_url_syntax(raw: &str) -> Result<Url, UrlRejection> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(UrlRejection::Empty);
    }
    if trimmed.len() > MAX_URL_LEN {
        return Err(UrlRejection::TooLong);
    }
    if authority_has_userinfo(trimmed) {
        return Err(UrlRejection::UserInfo);
    }

    let url = Url::parse(trimmed).map_err(|_| UrlRejection::Parse)?;

    match url.scheme() {
        "http" | "https" => {}
        other => return Err(UrlRejection::SchemeNotAllowed(other.to_string())),
    }

    if !url.username().is_empty() || url.password().is_some() {
        return Err(UrlRejection::UserInfo);
    }
    if let Some(port) = url.port() {
        if port != 80 && port != 443 {
            return Err(UrlRejection::PortNotAllowed(port));
        }
    }

    let Some(host) = url.host() else {
        return Err(UrlRejection::MissingHost);
    };

    match host {
        Host::Ipv4(v4) => {
            let class = classify_ipv4(v4);
            if !class.is_public() {
                return Err(UrlRejection::BlockedIp(class));
            }
        }
        Host::Ipv6(v6) => {
            let class = classify_ipv6(v6);
            if !class.is_public() {
                return Err(UrlRejection::BlockedIp(class));
            }
        }
        Host::Domain(domain) => {
            let normalized = domain.trim_end_matches('.').to_ascii_lowercase();
            if is_blocked_hostname(&normalized) {
                return Err(UrlRejection::BlockedHostname(normalized));
            }
        }
    }

    Ok(url)
}

/// Verify a raw URL against the SSRF policy.
///
/// `resolved_ips` must contain the addresses the hostname resolved to (empty
/// is only valid for literal IPv4/IPv6 host URLs). Every resolved address
/// must classify as [`IpClass::Public`].
pub fn verify_public_url(
    raw: &str,
    resolved_ips: &[IpAddr],
) -> Result<VerifiedPublicUrl, UrlRejection> {
    let url = parse_public_url_syntax(raw)?;

    if matches!(url.host(), Some(Host::Domain(_))) && resolved_ips.is_empty() {
        return Err(UrlRejection::NoResolvedAddress);
    }

    for ip in resolved_ips {
        let class = classify_ip(*ip);
        if !class.is_public() {
            return Err(UrlRejection::BlockedResolvedIp(class));
        }
    }

    Ok(VerifiedPublicUrl { url })
}

/// Whether `ip` is in the IPv4 `198.18.0.0/15` range used by Clash/Mihomo
/// Fake-IP TUN adapters on Windows (ADR R27 §2.2).
///
/// Note: `classify_ip` still reports `IpClass::Benchmarking` (`is_public() == false`)
/// so Kani K1 and literal-IP checks remain strictly unchanged.
#[must_use]
pub const fn is_clash_fake_ip_v4(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let octets = v4.octets();
            octets[0] == 198 && (octets[1] == 18 || octets[1] == 19)
        }
        IpAddr::V6(_) => false,
    }
}

/// Verify a raw URL against the SSRF policy, additionally permitting resolved
/// domain answers in the IPv4 `198.18.0.0/15` Fake-IP TUN pool (ADR R27 §2.2).
///
/// Literal IP URLs (including `http://198.18.0.1/`) remain strictly rejected by
/// [`parse_public_url_syntax`], and all loopback, private, link-local, cloud
/// metadata, unspecified, and IPv4-mapped/compatible resolved addresses remain
/// hard-blocked.
pub fn verify_public_url_allowing_tun_fake_ip(
    raw: &str,
    resolved_ips: &[IpAddr],
) -> Result<VerifiedPublicUrl, UrlRejection> {
    let url = parse_public_url_syntax(raw)?;

    if matches!(url.host(), Some(Host::Domain(_))) && resolved_ips.is_empty() {
        return Err(UrlRejection::NoResolvedAddress);
    }

    for ip in resolved_ips {
        let class = classify_ip(*ip);
        if !class.is_public() && !is_clash_fake_ip_v4(*ip) {
            return Err(UrlRejection::BlockedResolvedIp(class));
        }
    }

    Ok(VerifiedPublicUrl { url })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use proptest::prelude::*;

    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn classifies_ipv4_blocked_ranges() {
        assert_eq!(classify_ip(ip("127.0.0.1")), IpClass::Loopback);
        assert_eq!(classify_ip(ip("127.1.2.3")), IpClass::Loopback);
        assert_eq!(classify_ip(ip("0.0.0.0")), IpClass::Unspecified);
        assert_eq!(classify_ip(ip("0.1.2.3")), IpClass::Reserved);
        assert_eq!(classify_ip(ip("10.0.0.1")), IpClass::Private);
        assert_eq!(classify_ip(ip("172.16.0.1")), IpClass::Private);
        assert_eq!(classify_ip(ip("172.31.255.254")), IpClass::Private);
        assert_eq!(classify_ip(ip("192.168.1.1")), IpClass::Private);
        assert_eq!(classify_ip(ip("169.254.1.1")), IpClass::LinkLocal);
        assert_eq!(classify_ip(ip("169.254.169.254")), IpClass::CloudMetadata);
        assert_eq!(classify_ip(ip("100.64.0.1")), IpClass::SharedAddressSpace);
        assert_eq!(classify_ip(ip("198.18.0.1")), IpClass::Benchmarking);
        assert_eq!(classify_ip(ip("192.0.2.1")), IpClass::Documentation);
        assert_eq!(classify_ip(ip("224.0.0.1")), IpClass::Multicast);
        assert_eq!(classify_ip(ip("255.255.255.255")), IpClass::Broadcast);
        assert_eq!(classify_ip(ip("240.0.0.1")), IpClass::Reserved);
        assert_eq!(classify_ip(ip("8.8.8.8")), IpClass::Public);
        assert_eq!(classify_ip(ip("1.1.1.1")), IpClass::Public);
    }

    #[test]
    fn classifies_ipv6_blocked_ranges() {
        assert_eq!(classify_ip(ip("::")), IpClass::Unspecified);
        assert_eq!(classify_ip(ip("::1")), IpClass::Loopback);
        assert_eq!(classify_ip(ip("::ffff:127.0.0.1")), IpClass::Ipv4Mapped);
        assert_eq!(
            classify_ip(ip("::ffff:169.254.169.254")),
            IpClass::Ipv4Mapped
        );
        assert_eq!(classify_ip(ip("::ffff:8.8.8.8")), IpClass::Ipv4Mapped);
        assert_eq!(classify_ip(ip("::8.8.8.8")), IpClass::Ipv4Compatible);
        assert_eq!(classify_ip(ip("fe80::1")), IpClass::LinkLocal);
        assert_eq!(classify_ip(ip("fc00::1")), IpClass::Private);
        assert_eq!(classify_ip(ip("fd00::1")), IpClass::Private);
        assert_eq!(classify_ip(ip("fd00:ec2::254")), IpClass::CloudMetadata);
        assert_eq!(classify_ip(ip("ff02::1")), IpClass::Multicast);
        assert_eq!(classify_ip(ip("2001:db8::1")), IpClass::Documentation);
        assert_eq!(
            classify_ip(ip("2606:4700:4700::1111")),
            IpClass::Public
        );
    }

    #[test]
    fn verifies_urls_and_rejects_ssrf_shapes() {
        let resolved = [ip("93.184.216.34")];
        let ok = verify_public_url("https://example.com/article?id=1", &resolved).unwrap();
        assert_eq!(ok.host_str(), Some("example.com"));

        assert!(matches!(
            verify_public_url("https://example.com:8443/", &resolved),
            Err(UrlRejection::PortNotAllowed(8443))
        ));
        assert!(matches!(
            verify_public_url("https://example.com:22/", &resolved),
            Err(UrlRejection::PortNotAllowed(22))
        ));
        assert!(matches!(
            verify_public_url("https://user:pass@example.com/", &resolved),
            Err(UrlRejection::UserInfo)
        ));
        assert!(matches!(
            verify_public_url("https://@example.com/", &resolved),
            Err(UrlRejection::UserInfo)
        ));
        assert!(matches!(
            verify_public_url("http://127.0.0.1/", &[]),
            Err(UrlRejection::BlockedIp(IpClass::Loopback))
        ));
        assert!(matches!(
            verify_public_url("http://[::ffff:127.0.0.1]/", &[]),
            Err(UrlRejection::BlockedIp(IpClass::Ipv4Mapped))
        ));
        assert!(matches!(
            verify_public_url("http://169.254.169.254/latest/meta-data", &[]),
            Err(UrlRejection::BlockedIp(IpClass::CloudMetadata))
        ));
        assert!(matches!(
            verify_public_url("http://localhost:80/", &resolved),
            Err(UrlRejection::BlockedHostname(_))
        ));
        assert!(matches!(
            verify_public_url("ftp://example.com/", &resolved),
            Err(UrlRejection::SchemeNotAllowed(_))
        ));
        assert!(matches!(
            verify_public_url("https://example.com/", &[ip("10.0.0.7")]),
            Err(UrlRejection::BlockedResolvedIp(IpClass::Private))
        ));
        assert!(matches!(
            verify_public_url("https://example.com/", &[]),
            Err(UrlRejection::NoResolvedAddress)
        ));
        assert!(verify_public_url("https://example.com:443/", &resolved).is_ok());
        assert!(verify_public_url("http://example.com:80/", &resolved).is_ok());

        // Fake-IP TUN allowance (ADR R27 §2.2): domain -> 198.18/15 allowed,
        // literal 198.18/15 and all private/loopback/metadata answers still blocked.
        assert!(verify_public_url_allowing_tun_fake_ip(
            "https://www.cls.cn/telegraph",
            &[ip("198.18.0.5")],
        )
        .is_ok());
        assert!(matches!(
            verify_public_url_allowing_tun_fake_ip("http://198.18.0.5/", &[]),
            Err(UrlRejection::BlockedIp(IpClass::Benchmarking))
        ));
        assert!(matches!(
            verify_public_url_allowing_tun_fake_ip(
                "https://www.cls.cn/",
                &[ip("198.18.0.5"), ip("127.0.0.1")],
            ),
            Err(UrlRejection::BlockedResolvedIp(IpClass::Loopback))
        ));
        assert!(matches!(
            verify_public_url_allowing_tun_fake_ip("https://www.cls.cn/", &[ip("169.254.169.254")]),
            Err(UrlRejection::BlockedResolvedIp(IpClass::CloudMetadata))
        ));
        assert!(matches!(
            verify_public_url_allowing_tun_fake_ip("https://www.cls.cn/", &[ip("10.0.0.1")]),
            Err(UrlRejection::BlockedResolvedIp(IpClass::Private))
        ));
    }

    proptest! {
        #[test]
        fn prop_ipv4_special_never_public(bits in any::<u32>()) {
            let v4 = Ipv4Addr::from(bits);
            let cls = classify_ipv4(v4);
            let a = (bits >> 24) as u8;
            let b = (bits >> 16) as u8;
            let special = a == 0
                || a == 10
                || a == 127
                || (a == 169 && b == 254)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && b == 168)
                || (a == 100 && (64..=127).contains(&b))
                || a >= 224
                || (a == 198 && (b == 18 || b == 19))
                || (a == 192 && b == 0)
                || (a == 198 && b == 51)
                || (a == 203 && b == 0)
                || a == 192 && b == 88;
            if special {
                prop_assert!(!cls.is_public());
            }
        }

        #[test]
        fn prop_ipv6_blocked_never_public(bits in any::<u128>()) {
            let v6 = Ipv6Addr::from(bits);
            let cls = classify_ipv6(v6);
            let s0 = (bits >> 112) as u16;
            let s1 = (bits >> 96) as u16;
            let special = bits == 0
                || bits == 1
                || (bits >> 32) == 0
                || (bits >> 32) == 0xffff
                || (s0 & 0xffc0) == 0xfe80
                || (s0 & 0xfe00) == 0xfc00
                || (s0 & 0xffc0) == 0xfec0
                || (s0 & 0xff00) == 0xff00
                || (s0 == 0x2001 && s1 == 0x0db8)
                || (s0 & 0xf000) == 0xf000
                || (s0 == 0x2001 && (s1 & 0xfe00) == 0)
                || s0 == 0x2002
                || (s0 == 0x0100 && s1 == 0);
            if special {
                prop_assert!(!cls.is_public());
            }
        }

        #[test]
        fn prop_ipv4_mapped_never_public(v4bits in any::<u32>()) {
            let mapped = Ipv6Addr::from(0xffff_0000_0000u128 | u128::from(v4bits));
            prop_assert!(!classify_ipv6(mapped).is_public());
            let compatible = Ipv6Addr::from(u128::from(v4bits));
            prop_assert!(!classify_ipv6(compatible).is_public());
        }

        #[test]
        fn prop_private_literal_url_rejected(
            a in 0u8..=255, b in 0u8..=255, c in 0u8..=255, d in 0u8..=255
        ) {
            let v4 = Ipv4Addr::new(a, b, c, d);
            let url = format!("http://{v4}/path");
            if classify_ipv4(v4).is_public() {
                prop_assert!(verify_public_url(&url, &[]).is_ok());
            } else {
                prop_assert!(verify_public_url(&url, &[]).is_err());
            }
        }

        #[test]
        fn prop_userinfo_and_odd_ports_rejected(
            user in "[A-Za-z0-9]{1,12}",
            port in 1u16..=65535,
        ) {
            let with_user = format!("https://{user}:secret@example.com/");
            prop_assert!(matches!(
                verify_public_url(&with_user, &[ip("93.184.216.34")]),
                Err(UrlRejection::UserInfo)
            ));
            if port != 80 && port != 443 {
                let with_port = format!("https://example.com:{port}/");
                prop_assert!(matches!(
                    verify_public_url(&with_port, &[ip("93.184.216.34")]),
                    Err(UrlRejection::PortNotAllowed(_))
                ));
            }
        }
    }
}
