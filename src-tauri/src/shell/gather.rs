//! 탐색기에서 여러 개를 고르고 메뉴를 누르면 윈도우는 고른 수만큼 두루두루를 띄운다.
//! 먼저 뜬 하나가 나머지의 파일을 모아 일 하나로 만들고, 나머지는 바로 끝난다.
use super::plan::is_job;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Job {
    /// 할 일(plan.rs의 ITEMS)
    pub what: String,
    pub paths: Vec<String>,
}
pub enum Take {
    /// 이 프로세스가 맡는다
    Mine(Job),
    /// 먼저 뜬 프로세스에 넘겼다
    Given,
}

/// `--shell-job <일> <파일>…`로 떴으면 그 일
pub fn take_job() -> Option<Take> {
    let mut args = std::env::args_os().skip(1);
    if args.next()? != "--shell-job" {
        return None;
    }
    let what = args.next()?.to_string_lossy().into_owned();
    let cwd = std::env::current_dir().unwrap_or_default();
    let paths = args.map(|a| cwd.join(a)).filter(|p| p.exists()).map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>();
    if !is_job(&what) || paths.is_empty() {
        return Some(Take::Given); // 모르는 일은 하지 않는다
    }
    Some(gather(&std::env::temp_dir().join("openduru-jobs"), Job { what, paths }, Duration::from_millis(220)))
}

/// 일마다 폴더 하나. 저마다 파일 하나씩 적고, 폴더에 'lead'를 먼저 만든 쪽이 맡는다
fn gather(root: &Path, job: Job, quiet: Duration) -> Take {
    let dir = root.join(&job.what);
    if std::fs::create_dir_all(&dir).is_err() {
        return Take::Mine(job);
    }
    let lead = dir.join("lead");
    // 맡았던 쪽이 갑자기 꺼져 남은 표시는 오래되면 버린다
    let old = |p: &Path| p.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().unwrap_or_default() > Duration::from_secs(15));
    if old(&lead) {
        let _ = std::fs::remove_file(&lead);
    }
    for f in list(&dir).into_iter().filter(|f| old(f)) {
        let _ = std::fs::remove_file(f);
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let mine = dir.join(format!("{stamp:020}-{}.txt", std::process::id()));
    // 다 쓴 뒤 이름을 바꿔, 반쯤 쓴 것을 읽지 않게 한다
    let tmp = mine.with_extension("tmp");
    if std::fs::write(&tmp, job.paths.join("\n")).and_then(|_| std::fs::rename(&tmp, &mine)).is_err() {
        return Take::Mine(job);
    }
    if std::fs::OpenOptions::new().write(true).create_new(true).open(&lead).is_err() {
        // 맡은 쪽이 막 거두어 간 뒤에 적었을 수 있다. 가져가지 않으면 스스로 맡는다
        let start = Instant::now();
        while mine.exists() {
            if start.elapsed() > quiet * 4 && std::fs::OpenOptions::new().write(true).create_new(true).open(&lead).is_ok() {
                return collect(&dir, &lead, job.what, quiet);
            }
            if start.elapsed() > Duration::from_secs(20) {
                let _ = std::fs::remove_file(&mine);
                return Take::Mine(job);
            }
            std::thread::sleep(Duration::from_millis(40));
        }
        return Take::Given;
    }
    collect(&dir, &lead, job.what, quiet)
}

/// 새 파일이 더 오지 않을 때까지 기다렸다가 모두 거둔다
fn collect(dir: &Path, lead: &Path, what: String, quiet: Duration) -> Take {
    let (start, mut seen, mut since) = (Instant::now(), 0, Instant::now());
    while since.elapsed() < quiet && start.elapsed() < Duration::from_secs(8) {
        std::thread::sleep(Duration::from_millis(30));
        let n = list(dir).len();
        if n != seen {
            (seen, since) = (n, Instant::now());
        }
    }
    let mut paths: Vec<String> = Vec::new();
    for f in list(dir) {
        for p in std::fs::read_to_string(&f).unwrap_or_default().lines() {
            if !paths.iter().any(|x| x == p) {
                paths.push(p.into());
            }
        }
        let _ = std::fs::remove_file(f);
    }
    let _ = std::fs::remove_file(lead);
    paths.sort_by_key(|p| p.to_lowercase());
    Take::Mine(Job { what, paths })
}

fn list(dir: &Path) -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "txt")).collect();
    all.sort();
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn many_at_once_become_one_job() {
        let root = std::env::temp_dir().join(format!("openduru-gather-{}", std::process::id()));
        let got: Vec<Take> = std::thread::scope(|s| {
            let all: Vec<_> = (0..24)
                .map(|n| {
                    let root = &root;
                    s.spawn(move || {
                        std::thread::sleep(Duration::from_millis(n * 9));
                        gather(root, Job { what: "zip".into(), paths: vec![format!("C:\\과제\\{n:02}.hwp")] }, Duration::from_millis(300))
                    })
                })
                .collect();
            all.into_iter().map(|j| j.join().unwrap()).collect()
        });
        let jobs: Vec<&Job> = got.iter().filter_map(|t| if let Take::Mine(j) = t { Some(j) } else { None }).collect();
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].paths.len(), 24);
        assert!(jobs[0].paths[0].ends_with("00.hwp") && jobs[0].paths[23].ends_with("23.hwp"));
        // 뒤이어 누른 것은 새 일이다
        assert!(matches!(gather(&root, Job { what: "zip".into(), paths: vec!["a".into()] }, Duration::from_millis(50)), Take::Mine(j) if j.paths == ["a"]));
        std::fs::remove_dir_all(root).unwrap();
    }
}
