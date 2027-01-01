// 스위프트 다리(DuruBridge.swift)가 파일을 다루는 규칙. UIKit 없이 Foundation만 써서 맥에서 XCTest로 시험한다.
//   swift test --package-path tools/ios/test
// 사용자의 원본을 옮기거나 지우지 않고, 앱이 정해 둔 폴더 밖은 읽지 않는 것이 이 파일의 일이다.
import Foundation
import CryptoKit

enum DuruFiles {
    /** 파일 내용의 지문(SHA-256, base64). 연 뒤에 다른 앱이 고쳤는지 견준다 → 읽지 못하면 nil */
    static func digest(_ u: URL) -> String? {
        guard let h = try? FileHandle(forReadingFrom: u) else { return nil }
        defer { try? h.close() }
        var d = SHA256()
        while let b = try? h.read(upToCount: 1 << 16), !b.isEmpty { d.update(data: b) }
        return Data(d.finalize()).base64EncodedString()
    }

    /** 연 파일(target)의 내용을 from으로 바꾼다. 옆에 다 쓴 뒤 바꿔 끼우므로, 쓰다가 멈춰도 원본은 그대로다 */
    static func replace(_ target: URL, with from: URL) throws {
        var err: NSError?, fail: Error?
        NSFileCoordinator().coordinate(writingItemAt: target, options: .forReplacing, error: &err) { at in
            do { try Data(contentsOf: from, options: .mappedIfSafe).write(to: at, options: .atomic) } catch { fail = error }
        }
        if let e = err ?? fail { throw e }
    }

    /** 화면이 준 자리가 정해 둔 폴더 안인지 본다(../ 와 바로 가기를 풀어서) → 그 자리 | nil */
    static func inside(_ path: String, _ dir: URL) -> URL? {
        let f = real(URL(fileURLWithPath: path))
        return f.path.hasPrefix(real(dir).path + "/") ? f : nil
    }
    static func real(_ u: URL) -> URL { u.standardizedFileURL.resolvingSymlinksInPath() }

    /** 같은 이름이 있으면 '이름 (2).확장자'처럼 비어 있는 이름 */
    static func free(_ u: URL) -> URL {
        let fm = FileManager.default, ext = u.pathExtension, base = u.deletingPathExtension().lastPathComponent, dir = u.deletingLastPathComponent()
        var at = u, n = 2
        while fm.fileExists(atPath: at.path) { at = dir.appendingPathComponent(ext.isEmpty ? "\(base) (\(n))" : "\(base) (\(n)).\(ext)"); n += 1 }
        return at
    }

    /** 사본 하나가 든 <무작위> 폴더를 지운다. 맨 위 폴더(top)와 그 밖은 지우지 않는다 */
    static func dropDir(_ f: URL, _ top: URL) {
        let dir = f.deletingLastPathComponent()
        if dir.path != real(top).path, inside(dir.path, top) != nil { try? FileManager.default.removeItem(at: dir) }
    }

    /** 다른 앱에서 받은 파일을 into/<무작위>/이름으로. iOS가 준 사본(inbox 안)만 옮기고, 그 밖은 원본을 건드리지 않게 복사한다 */
    static func adopt(_ u: URL, inbox: URL, into: URL) -> URL? {
        let fm = FileManager.default, to = into.appendingPathComponent("\(UUID().uuidString)/\(u.lastPathComponent)")
        do {
            try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
            if inside(u.path, inbox) != nil { try fm.moveItem(at: u, to: to) } else { try fm.copyItem(at: u, to: to) }
            return to
        } catch { return nil }
    }

    /** 압축 안의 자리('가/나/다.hwp')를 폴더 이름들로. 빈 칸, '.', '..'은 버린다(고른 폴더 밖으로 나가지 않게) */
    static func parts(_ to: String) -> [String] {
        to.split(separator: "/").map(String.init).filter { !$0.isEmpty && $0 != "." && $0 != ".." }
    }

    /** 사본 from을 고른 폴더 tree 안의 자리 to로 옮긴다 → ""이거나 못 한 까닭.
     *  made: 이번 풀기에서 만든 폴더(자리 → 폴더). 맨 위 폴더는 늘 새로 만들어 원래 있던 것과 섞이지 않는다.
     *  loose: 폴더 없이 맨 위에 놓인 파일이 있었나 */
    static func put(_ from: URL, _ to: String, in tree: URL, made: inout [String: URL], loose: inout Bool) -> String {
        let parts = parts(to)
        guard let last = parts.last else { return "name" }
        if parts.count < 2 { loose = true }
        do {
            var dir = tree
            for n in parts.indices.dropLast() {
                let key = parts[...n].joined(separator: "/")
                if let d = made[key] { dir = d; continue }
                let d = n == 0 ? free(dir.appendingPathComponent(parts[n])) : dir.appendingPathComponent(parts[n])
                try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
                made[key] = d; dir = d
            }
            try FileManager.default.moveItem(at: from, to: free(dir.appendingPathComponent(last)))
            return ""
        } catch { return String(describing: type(of: error)) }
    }
}
