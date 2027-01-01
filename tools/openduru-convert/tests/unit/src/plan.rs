// 시험용: openduru-convert와 같은 규칙으로 만든 작업(job)을 JSON으로 출력한다(브라우저 시험이 씀).
fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let a = conv_unit::args::parse(&argv).expect("args");
    match conv_unit::job::build_job(&a) {
        Ok((job, r, w)) => println!("{}", serde_json::json!({ "job": job, "readable": r, "writable": w })),
        Err(code) => { println!("{{\"exit\":{code}}}"); std::process::exit(code) }
    }
}
