//! 왜 못 했는지. 화면은 까닭(code)을 보고 우리말로 알린다.
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    /// 압축 파일이 아니다
    Unknown,
    /// 암호가 있어야 한다
    Password,
    /// 암호가 틀렸다
    WrongPassword,
    /// 깨졌거나 잘렸다
    Damaged,
    /// 이 엔진이 풀지 못하는 방식
    Unsupported,
    /// 한도를 넘었다(압축 폭탄 막기)
    TooBig,
    /// 나뉜 파일의 나머지가 없다
    Volumes,
    /// 쓰는 사람이 그만뒀다
    Stopped,
    /// 디스크에 쓰지 못했다(자리 모자람, 권한)
    Disk,
}

impl Why {
    pub fn code(self) -> &'static str {
        match self {
            Why::Unknown => "unknown",
            Why::Password => "password",
            Why::WrongPassword => "wrong-password",
            Why::Damaged => "damaged",
            Why::Unsupported => "unsupported",
            Why::TooBig => "too-big",
            Why::Volumes => "volumes",
            Why::Stopped => "stopped",
            Why::Disk => "disk",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Fail {
    pub why: Why,
    pub detail: String,
}

pub type Result<T> = std::result::Result<T, Fail>;

impl Fail {
    pub fn new(why: Why, detail: impl Into<String>) -> Self {
        Fail { why, detail: detail.into() }
    }
}

impl fmt::Display for Fail {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.why.code(), self.detail)
    }
}
impl std::error::Error for Fail {}

/// 라이브러리가 io 오류로 감싸 돌려준 우리 오류(한도 넘음)는 그대로 꺼낸다
impl From<std::io::Error> for Fail {
    fn from(e: std::io::Error) -> Self {
        if let Some(f) = e.get_ref().and_then(|x| x.downcast_ref::<Fail>()) {
            return f.clone();
        }
        Fail::new(Why::Damaged, e.to_string())
    }
}

impl From<zip::result::ZipError> for Fail {
    fn from(e: zip::result::ZipError) -> Self {
        use zip::result::ZipError as Z;
        match e {
            Z::Io(e) => e.into(),
            Z::InvalidPassword => Fail::new(Why::WrongPassword, "zip"),
            Z::UnsupportedArchive(z) if z == Z::PASSWORD_REQUIRED => Fail::new(Why::Password, "zip"),
            Z::UnsupportedArchive(z) => Fail::new(Why::Unsupported, z),
            Z::CompressionMethodNotSupported(n) => Fail::new(Why::Unsupported, format!("zip method {n}")),
            e => Fail::new(Why::Damaged, e.to_string()),
        }
    }
}

impl From<sevenz_rust2::Error> for Fail {
    fn from(e: sevenz_rust2::Error) -> Self {
        use sevenz_rust2::Error as S;
        match e {
            S::Io(e, _) => e.into(),
            S::PasswordRequired => Fail::new(Why::Password, "7z"),
            S::MaybeBadPassword(e) => match Fail::from(e) {
                f if matches!(f.why, Why::TooBig | Why::Stopped | Why::Disk) => f,
                f => Fail::new(Why::WrongPassword, f.detail),
            },
            S::MaxMemLimited { .. } | S::EntryLimitExceeded { .. } => Fail::new(Why::TooBig, "7z memory"),
            S::UnsupportedCompressionMethod(m) => Fail::new(Why::Unsupported, m),
            S::Unsupported(m) => Fail::new(Why::Unsupported, m),
            S::ExternalUnsupported | S::UnsupportedVersion { .. } => Fail::new(Why::Unsupported, "7z"),
            e => Fail::new(Why::Damaged, e.to_string()),
        }
    }
}

impl From<rar_reader::Error> for Fail {
    fn from(e: rar_reader::Error) -> Self {
        use rar_reader::{Error as R, Unsupported as U};
        let text = e.to_string();
        match e {
            R::Io(e) | R::Output(e) => e.into(),
            R::Unsupported(U::EncryptedData | U::EncryptedHeaders) => Fail::new(Why::Unsupported, "rar-encrypted"),
            R::Unsupported(U::Rar4Solid) => Fail::new(Why::Unsupported, "rar4-solid"),
            R::Unsupported(_) => Fail::new(Why::Unsupported, text),
            R::Limit(_) => Fail::new(Why::TooBig, text),
            R::MissingVolume(_) | R::WrongVolume { .. } | R::NotFirstVolume => Fail::new(Why::Volumes, text),
            _ => Fail::new(Why::Damaged, text),
        }
    }
}

impl From<unegg::EggError> for Fail {
    fn from(e: unegg::EggError) -> Self {
        use unegg::EggError as E;
        let text = e.to_string();
        match e {
            E::PasswordNotSet => Fail::new(Why::Password, "egg"),
            E::InvalidPassword | E::AuthenticationFailed => Fail::new(Why::WrongPassword, "egg"),
            E::UnknownCompressionMethod(_) | E::UnsupportedEncryption(_) => Fail::new(Why::Unsupported, text),
            E::CantOpenFile(e) | E::CantOpenDestFile(e) | E::Io(e) => e.into(),
            _ => Fail::new(Why::Damaged, text),
        }
    }
}

impl From<unalz::AlzError> for Fail {
    fn from(e: unalz::AlzError) -> Self {
        use unalz::AlzError as A;
        let text = e.to_string();
        match e {
            A::PasswordNotSet => Fail::new(Why::Password, "alz"),
            A::InvalidPassword => Fail::new(Why::WrongPassword, "alz"),
            A::UnknownCompressionMethod(_) => Fail::new(Why::Unsupported, text),
            A::CantOpenFile(e) | A::CantOpenDestFile(e) | A::Io(e) => e.into(),
            _ => Fail::new(Why::Damaged, text),
        }
    }
}
