#![forbid(unsafe_code)]
//! Network guard rails for GlassNews Rust v2: post-resolution SSRF checks,
//! single-source `auto / direct / proxy` routing, and the public image proxy.

pub mod error;
pub mod image_proxy;
pub mod routing;
pub mod ssrf;

#[cfg(kani)]
mod kani_proofs;

pub use error::NetError;
pub use image_proxy::{
    fetch_and_cache, fetch_image, normalize_image_mime, token_for_url, ImageCache, ProxiedImage,
    ALLOWED_IMAGE_MIMES,
};
pub use routing::{
    execute_routed, execute_routed_async, route_candidates, FailureClass, RouteError, RouteFailure,
    RouteKind, RouteMode, RouteOutcome, RoutingClient,
};
pub use ssrf::{
    build_direct_client, build_proxy_client, fetch_public, fetch_public_with_options,
    next_redirect_target, resolve_domain_ips, verify_url_with_dns, FetchLimits, FetchedResponse,
    HttpMethod, PublicOnlyResolver, RequestOptions, DEFAULT_MAX_BYTES, HTML_MAX_BYTES,
    IMAGE_MAX_BYTES, MAX_REDIRECTS,
};
