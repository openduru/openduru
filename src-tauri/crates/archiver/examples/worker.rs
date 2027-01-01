//! 앱 없이 일꾼만 띄운다(시간 재기): cargo run --release --example worker -- --archive
fn main() {
    std::process::exit(openduru_archiver::child_main().unwrap_or(2));
}
