use flate2::write::GzEncoder;
use flate2::Compression;
use std::env;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());

    let app_exe = manifest_dir.join("../src-tauri/target/release/larpify.exe");
    let icon_ico = manifest_dir.join("../src-tauri/icons/icon.ico");
    let pkg_json = manifest_dir.join("../package.json");

    println!("cargo:rerun-if-changed={}", app_exe.display());
    println!("cargo:rerun-if-changed={}", icon_ico.display());
    println!("cargo:rerun-if-changed={}", pkg_json.display());

    // Read version from package.json so the installer always matches the release version.
    let pkg = fs::read_to_string(&pkg_json).expect("failed to read ../package.json");
    let version = pkg
        .lines()
        .find_map(|line| {
            let trimmed = line.trim();
            if trimmed.starts_with("\"version\"") {
                trimmed.split('"').nth(3).map(String::from)
            } else {
                None
            }
        })
        .unwrap_or_else(|| env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "1.0.0".into()));
    println!("cargo:rustc-env=LARPIFY_VERSION={version}");

    // Compress larpify.exe with gzip at build time so Larpify-Setup.exe stays compact (~3 MB)
    // and decompresses in < 120ms on install.
    let raw_exe = fs::read(&app_exe).unwrap_or_else(|e| {
        panic!(
            "Missing release binary at {} ({e}). Build Larpify first with `npm run tauri build`.",
            app_exe.display()
        )
    });
    let gz_path = out_dir.join("larpify.exe.gz");
    let gz_file = File::create(&gz_path).expect("failed to create compressed payload");
    let mut encoder = GzEncoder::new(gz_file, Compression::best());
    encoder.write_all(&raw_exe).expect("failed to compress payload");
    encoder.finish().expect("failed to finish gzip stream");

    // Embed the Larpify icon and version info into Larpify-Setup.exe.
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winres::WindowsResource::new();
        res.set_icon(icon_ico.to_str().unwrap());
        res.set("ProductName", "Larpify Setup");
        res.set("FileDescription", "Larpify Installer");
        res.set("CompanyName", "Larpify");
        res.set("LegalCopyright", "Larpify");
        res.compile().expect("failed to compile Windows icon resource");
    }
}
