// HWP 5.x 파일 머리(FileHeader) 속성 읽기. 배포용 문서(작성자가 인쇄·복사를 막았을 수 있음)를 알아낸다.
// FileHeader 스트림은 "HWP Document File"(32바이트 칸) + 버전 4바이트 + 속성 4바이트로 시작한다.
// 속성 비트 1 = 암호, 비트 2 = 배포용 문서, 비트 14 = 변경 추적 문서. HWPX나 읽지 못하면 null.
const SIG = [72, 87, 80, 32, 68, 111, 99, 117, 109, 101, 110, 116, 32, 70, 105, 108, 101]; // "HWP Document File"

export function hwpFlags(bytes) {
  if (!bytes || bytes.length < 64 || bytes[0] !== 0xd0 || bytes[1] !== 0xcf || bytes[2] !== 0x11 || bytes[3] !== 0xe0) return null;
  outer: for (let i = 0; i + 40 < bytes.length; i++) {
    if (bytes[i] !== 72) continue;
    for (let k = 1; k < SIG.length; k++) if (bytes[i + k] !== SIG[k]) continue outer;
    const at = i + 36;
    const prop = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24);
    return { distributed: (prop & 0x4) !== 0, encrypted: (prop & 0x2) !== 0, trackChanges: (prop & 0x4000) !== 0 };
  }
  return null;
}

export const DISTRIBUTED_WARNING = '작성자가 인쇄를 제한한 문서입니다. 인쇄하거나 PDF로 만든 결과의 책임은 사용자에게 있습니다.';
