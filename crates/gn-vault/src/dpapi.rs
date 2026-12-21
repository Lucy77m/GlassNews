//! Windows DPAPI boundary (the only module in `gn-vault` allowed to use
//! `unsafe`, per-block documented with `// SAFETY:`).
//!
//! Uses `CryptProtectData` / `CryptUnprotectData` from `crypt32.dll` bound to
//! the current Windows user, with application-specific additional entropy and
//! `CRYPTPROTECT_UI_FORBIDDEN` so no UI prompt can ever appear.

#![allow(unsafe_code)]

use std::io;
use std::ptr;

use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
};

/// Static application entropy mixed into every DPAPI operation.
const APP_ENTROPY: &[u8] = b"GlassNews-Rust/vault/v1";

fn last_error() -> u32 {
    io::Error::last_os_error()
        .raw_os_error()
        .and_then(|code| u32::try_from(code).ok())
        .unwrap_or(0)
}

fn entropy_blob() -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: APP_ENTROPY.len() as u32,
        // SAFETY: `APP_ENTROPY` is a `'static` byte slice; DPAPI only reads
        // `cbData` bytes from `pbData` for the duration of the call.
        pbData: APP_ENTROPY.as_ptr().cast_mut(),
    }
}

fn copy_and_free(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    if out.pbData.is_null() || out.cbData == 0 {
        return Vec::new();
    }
    // SAFETY: on success DPAPI allocated `out.pbData` via `LocalAlloc` with
    // `out.cbData` initialized bytes; we copy it into an owned `Vec` and then
    // release it exactly once with `LocalFree`.
    let bytes = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec() };
    // SAFETY: `out.pbData` came from `LocalAlloc` inside DPAPI and has not
    // been freed yet; `LocalFree` accepts the same pointer type (`HLOCAL`).
    unsafe {
        LocalFree(out.pbData.cast());
    }
    bytes
}

fn blob_from_slice(data: &[u8]) -> Option<CRYPT_INTEGER_BLOB> {
    let len = u32::try_from(data.len()).ok()?;
    Some(CRYPT_INTEGER_BLOB {
        cbData: len,
        pbData: data.as_ptr().cast_mut(),
    })
}

/// Encrypt `plaintext` with the current user's DPAPI key.
pub(crate) fn protect(plaintext: &[u8]) -> Result<Vec<u8>, u32> {
    let Some(input) = blob_from_slice(plaintext) else {
        return Err(0);
    };
    let entropy = entropy_blob();
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };

    // SAFETY: `input` points to `plaintext` for the whole call; `entropy`
    // points to a static buffer; `output` is a valid out-pointer initialized
    // by DPAPI; no prompt/reserved pointers are passed and the UI is
    // forbidden, so the call cannot block on user interaction.
    let ok = unsafe {
        CryptProtectData(
            &input,
            ptr::null(),
            &entropy,
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(last_error());
    }
    Ok(copy_and_free(output))
}

/// Decrypt a DPAPI blob produced by [`protect`] for the current user.
pub(crate) fn unprotect(ciphertext: &[u8]) -> Result<Vec<u8>, u32> {
    let Some(input) = blob_from_slice(ciphertext) else {
        return Err(0);
    };
    let entropy = entropy_blob();
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let mut description: *mut u16 = ptr::null_mut();

    // SAFETY: `input` points to `ciphertext` for the whole call; `entropy`
    // points to a static buffer; `output` and `description` are valid
    // out-pointers; `CRYPTPROTECT_UI_FORBIDDEN` prevents any UI prompt.
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            &mut description,
            &entropy,
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(last_error());
    }
    if !description.is_null() {
        // SAFETY: DPAPI allocated the optional description string with
        // `LocalAlloc`; it is released once and never dereferenced.
        unsafe {
            LocalFree(description.cast());
        }
    }
    Ok(copy_and_free(output))
}
