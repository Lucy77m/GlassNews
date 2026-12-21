use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use gn_domain::{classify_ip, IpClass};

/// K1: no IPv4/IPv6 address (including IPv4-mapped, IPv4-compatible,
/// unspecified, loopback, link-local, unique-local, multicast, metadata,
/// documentation, benchmarking and reserved forms) in a blocked range can
/// ever classify as `Public`.
#[kani::proof]
fn prove_ssrf_ip_never_public() {
    // Arbitrary IPv4.
    let bits4: u32 = kani::any();
    let v4 = Ipv4Addr::from(bits4);
    let class4 = classify_ip(IpAddr::V4(v4));
    let a = (bits4 >> 24) as u8;
    let b = (bits4 >> 16) as u8;
    let c = (bits4 >> 8) as u8;
    let special4 = a == 0
        || a == 10
        || a == 127
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 100 && (64..=127).contains(&b))
        || a >= 224
        || (a == 198 && (b == 18 || b == 19))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || (a == 192 && b == 88 && c == 99);
    if special4 {
        assert!(class4 != IpClass::Public);
    }
    if bits4 == 0 {
        assert!(class4 == IpClass::Unspecified);
    }
    if a == 127 {
        assert!(class4 == IpClass::Loopback);
    }
    if a == 169 && b == 254 && c == 169 && (bits4 as u8) == 254 {
        assert!(class4 == IpClass::CloudMetadata);
    }
    if bits4 == 0xffff_ffff {
        assert!(class4 == IpClass::Broadcast);
    }
    if a >= 224 && bits4 != 0xffff_ffff {
        assert!(class4 == IpClass::Multicast || class4 == IpClass::Reserved);
    }

    // Arbitrary IPv6.
    let bits6: u128 = kani::any();
    let v6 = Ipv6Addr::from(bits6);
    let class6 = classify_ip(IpAddr::V6(v6));
    let s0 = (bits6 >> 112) as u16;
    let s1 = (bits6 >> 96) as u16;
    let s2 = (bits6 >> 80) as u16;
    let s3 = (bits6 >> 64) as u16;
    let special6 = bits6 == 0
        || bits6 == 1
        || (bits6 >> 32) == 0
        || (bits6 >> 32) == 0xffff
        || (s0 & 0xffc0) == 0xfe80
        || (s0 & 0xfe00) == 0xfc00
        || (s0 & 0xffc0) == 0xfec0
        || (s0 & 0xff00) == 0xff00
        || (s0 == 0x2001 && s1 == 0x0db8)
        || (s0 == 0x2001 && s1 == 0x0002 && s2 == 0)
        || (s0 == 0x0100 && s1 == 0 && s2 == 0 && s3 == 0)
        || (s0 == 0x2001 && (s1 & 0xfe00) == 0)
        || s0 == 0x2002
        || (s0 & 0xf000) == 0xf000;
    if special6 {
        assert!(class6 != IpClass::Public);
    }
    if bits6 == 0 {
        assert!(class6 == IpClass::Unspecified);
    }
    if bits6 == 1 {
        assert!(class6 == IpClass::Loopback);
    }
    if (bits6 >> 32) == 0xffff {
        assert!(class6 == IpClass::Ipv4Mapped);
    }
    if s0 == 0xfd00
        && s1 == 0x0ec2
        && s2 == 0
        && s3 == 0
        && (bits6 >> 48) as u16 == 0
        && (bits6 >> 32) as u16 == 0
        && (bits6 >> 16) as u16 == 0
        && (bits6 & 0xffff) as u16 == 0x0254
    {
        assert!(class6 == IpClass::CloudMetadata);
    }

    // IPv4-mapped / IPv4-compatible arbitrary embedding.
    let embedded: u32 = kani::any();
    let mapped = Ipv6Addr::from(0x0000_ffff_0000_0000_u128 | u128::from(embedded));
    assert!(classify_ip(IpAddr::V6(mapped)) == IpClass::Ipv4Mapped);
    let compatible = Ipv6Addr::from(u128::from(embedded));
    assert!(classify_ip(IpAddr::V6(compatible)) != IpClass::Public);
}
