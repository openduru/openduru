//! 체크섬: 받은 파일이 보낸 것과 같은지 견주는 값.
use crate::{disk, Result, Talk};
use serde_json::{json, Value};
use sha2::Digest;
use std::io::Read;

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn hash(paths: &[String], talk: &mut Talk) -> Result<Value> {
    talk.begin(paths.iter().filter_map(|p| std::fs::metadata(p).ok()).map(|m| m.len()).sum());
    let mut out = Vec::new();
    let mut buf = vec![0u8; 1 << 20];
    for p in paths {
        let name = p.rsplit(['/', '\\']).next().unwrap_or(p);
        let mut f = match std::fs::File::open(p).and_then(|f| if f.metadata()?.is_dir() { Err(std::io::ErrorKind::NotFound.into()) } else { Ok(f) }) {
            Ok(f) => f,
            Err(e) => {
                out.push(json!({ "path": p, "error": disk::fail(e).detail }));
                continue;
            }
        };
        let (mut crc, mut md5, mut sha1, mut sha256, mut size) = (crc32fast::Hasher::new(), md5::Md5::new(), sha1::Sha1::new(), sha2::Sha256::new(), 0u64);
        loop {
            let n = f.read(&mut buf).map_err(disk::fail)?;
            if n == 0 {
                break;
            }
            let b = &buf[..n];
            crc.update(b);
            md5.update(b);
            sha1.update(b);
            sha256.update(b);
            size += n as u64;
            talk.step(n as u64, name)?;
        }
        out.push(json!({ "path": p, "size": size, "crc32": format!("{:08x}", crc.finalize()), "md5": hex(&md5.finalize()), "sha1": hex(&sha1.finalize()), "sha256": hex(&sha256.finalize()) }));
    }
    Ok(json!(out))
}
