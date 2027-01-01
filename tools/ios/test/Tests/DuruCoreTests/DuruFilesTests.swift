// src-tauri/ios/DuruFiles.swift 시험. 사용자의 원본을 옮기거나 지우지 않고, 정해 둔 폴더 밖은 읽지 않는가.
import XCTest
@testable import DuruCore

final class DuruFilesTests: XCTestCase {
    var root: URL!
    let fm = FileManager.default

    override func setUpWithError() throws {
        root = fm.temporaryDirectory.appendingPathComponent("duru-test-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try? fm.removeItem(at: root) }

    @discardableResult func file(_ rel: String, _ text: String = "내용") throws -> URL {
        let u = root.appendingPathComponent(rel)
        try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try text.write(to: u, atomically: true, encoding: .utf8)
        return u
    }
    func dir(_ rel: String) throws -> URL {
        let u = root.appendingPathComponent(rel, isDirectory: true)
        try fm.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }

    // ---------------- inside: 정해 둔 폴더 밖은 읽지 않는다 ----------------
    func testDigestSeesChange() throws {
        let f = try file("a.hwp", "하나"), was = DuruFiles.digest(f)
        XCTAssertNotNil(was)
        XCTAssertEqual(DuruFiles.digest(f), was)
        try file("a.hwp", "둘")
        XCTAssertNotEqual(DuruFiles.digest(f), was)
        XCTAssertNil(DuruFiles.digest(root.appendingPathComponent("없음.hwp")))
    }

    func testReplaceWritesNewContent() throws {
        let target = try file("문서.hwp", "옛 내용"), from = try file("out/x/over", "새 내용")
        try DuruFiles.replace(target, with: from)
        XCTAssertEqual(try String(contentsOf: target, encoding: .utf8), "새 내용")
        XCTAssertTrue(fm.fileExists(atPath: from.path)) // 사본은 부른 쪽이 지운다
    }

    func testReplaceFailureKeepsOriginal() throws {
        let target = try file("문서.hwp", "옛 내용")
        XCTAssertThrowsError(try DuruFiles.replace(target, with: root.appendingPathComponent("없는 사본")))
        XCTAssertEqual(try String(contentsOf: target, encoding: .utf8), "옛 내용")
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: root.path), ["문서.hwp"]) // 쓰다 남은 임시 파일이 없다
    }

    func testInsideAcceptsFileInFolder() throws {
        let inbox = try dir("inbox"), f = try file("inbox/a/doc")
        XCTAssertEqual(DuruFiles.inside(f.path, inbox)?.lastPathComponent, "doc")
    }
    func testInsideRejectsParentEscape() throws {
        let inbox = try dir("inbox"); try file("secret")
        XCTAssertNil(DuruFiles.inside(inbox.path + "/../secret", inbox))
        XCTAssertNil(DuruFiles.inside(inbox.path + "/a/../../secret", inbox))
    }
    func testInsideRejectsSiblingWithSamePrefix() throws {
        let inbox = try dir("inbox"), f = try file("inbox2/doc") // 'inbox'로 시작하지만 다른 폴더
        XCTAssertNil(DuruFiles.inside(f.path, inbox))
    }
    func testInsideRejectsTheFolderItself() throws {
        let inbox = try dir("inbox")
        XCTAssertNil(DuruFiles.inside(inbox.path, inbox))
    }
    func testInsideRejectsSymlinkOut() throws {
        let inbox = try dir("inbox"), secret = try file("secret")
        try fm.createSymbolicLink(at: inbox.appendingPathComponent("link"), withDestinationURL: secret)
        XCTAssertNil(DuruFiles.inside(inbox.path + "/link", inbox))
    }

    // ---------------- free: 같은 이름을 덮어쓰지 않는다 ----------------
    func testFreeKeepsUnusedName() throws {
        let u = root.appendingPathComponent("새 문서.hwp")
        XCTAssertEqual(DuruFiles.free(u), u)
    }
    func testFreeNumbersTakenNames() throws {
        try file("새 문서.hwp"); try file("새 문서 (2).hwp")
        XCTAssertEqual(DuruFiles.free(root.appendingPathComponent("새 문서.hwp")).lastPathComponent, "새 문서 (3).hwp")
    }
    func testFreeWithoutExtension() throws {
        _ = try dir("묶음")
        XCTAssertEqual(DuruFiles.free(root.appendingPathComponent("묶음")).lastPathComponent, "묶음 (2)")
    }

    // ---------------- adopt: iOS가 준 사본만 옮기고 원본은 복사한다 ----------------
    func testAdoptMovesInboxCopy() throws {
        let inbox = try dir("Documents/Inbox"), given = try dir("given"), u = try file("Documents/Inbox/받은.pdf")
        let to = try XCTUnwrap(DuruFiles.adopt(u, inbox: inbox, into: given))
        XCTAssertFalse(fm.fileExists(atPath: u.path), "Inbox 사본은 옮긴다")
        XCTAssertEqual(try String(contentsOf: to, encoding: .utf8), "내용")
        XCTAssertNotNil(DuruFiles.inside(to.path, given))
    }
    func testAdoptCopiesOriginalOutsideInbox() throws {
        let inbox = try dir("Documents/Inbox"), given = try dir("given"), u = try file("나의 iPhone/원본.hwp")
        let to = try XCTUnwrap(DuruFiles.adopt(u, inbox: inbox, into: given))
        XCTAssertTrue(fm.fileExists(atPath: u.path), "사용자의 원본은 그대로 둔다")
        XCTAssertEqual(to.lastPathComponent, "원본.hwp")
    }
    func testAdoptCopiesInboxLookalike() throws {
        let inbox = try dir("Documents/Inbox"), given = try dir("given"), u = try file("Documents/Inbox2/원본.hwp")
        _ = try XCTUnwrap(DuruFiles.adopt(u, inbox: inbox, into: given))
        XCTAssertTrue(fm.fileExists(atPath: u.path))
    }

    // ---------------- dropDir: 사본 폴더만 지운다 ----------------
    func testDropDirRemovesCopyFolder() throws {
        let out = try dir("out"), f = try file("out/1234/doc")
        DuruFiles.dropDir(f, out)
        XCTAssertFalse(fm.fileExists(atPath: f.deletingLastPathComponent().path))
        XCTAssertTrue(fm.fileExists(atPath: out.path), "맨 위 폴더는 남긴다")
    }
    func testDropDirKeepsTopAndOutside() throws {
        let out = try dir("out"), top = try file("out/doc"), outside = try file("user/doc")
        DuruFiles.dropDir(top, out)
        XCTAssertTrue(fm.fileExists(atPath: top.path), "맨 위 폴더 바로 안의 파일이면 지우지 않는다")
        DuruFiles.dropDir(outside, out)
        XCTAssertTrue(fm.fileExists(atPath: outside.path), "정해 둔 폴더 밖은 지우지 않는다")
    }

    // ---------------- put: 압축을 고른 폴더에 풀기 ----------------
    func testPartsDropsEscapes() {
        XCTAssertEqual(DuruFiles.parts("../../가/./나//다.hwp"), ["가", "나", "다.hwp"])
        XCTAssertEqual(DuruFiles.parts("/"), [])
    }
    func testPutBuildsFoldersAndKeepsOldTop() throws {
        let tree = try dir("고른 폴더"); try file("고른 폴더/묶음/옛것.txt")
        var made: [String: URL] = [:], loose = false
        XCTAssertEqual(DuruFiles.put(try file("out/1/a"), "묶음/하나.txt", in: tree, made: &made, loose: &loose), "")
        XCTAssertEqual(DuruFiles.put(try file("out/2/b"), "묶음/안쪽/둘.txt", in: tree, made: &made, loose: &loose), "")
        XCTAssertTrue(fm.fileExists(atPath: tree.appendingPathComponent("묶음 (2)/하나.txt").path), "맨 위 폴더는 새로 만들어 섞이지 않는다")
        XCTAssertTrue(fm.fileExists(atPath: tree.appendingPathComponent("묶음 (2)/안쪽/둘.txt").path))
        XCTAssertTrue(fm.fileExists(atPath: tree.appendingPathComponent("묶음/옛것.txt").path), "원래 있던 것은 그대로")
        XCTAssertFalse(loose)
    }
    func testPutLooseFileGetsFreeName() throws {
        let tree = try dir("고른 폴더"); try file("고른 폴더/a.txt", "옛것")
        var made: [String: URL] = [:], loose = false
        XCTAssertEqual(DuruFiles.put(try file("out/1/a"), "a.txt", in: tree, made: &made, loose: &loose), "")
        XCTAssertTrue(loose)
        XCTAssertEqual(try String(contentsOf: tree.appendingPathComponent("a.txt"), encoding: .utf8), "옛것", "덮어쓰지 않는다")
        XCTAssertTrue(fm.fileExists(atPath: tree.appendingPathComponent("a (2).txt").path))
    }
    func testPutStaysInsideTree() throws {
        let tree = try dir("고른 폴더")
        var made: [String: URL] = [:], loose = false
        XCTAssertEqual(DuruFiles.put(try file("out/1/a"), "../../밖.txt", in: tree, made: &made, loose: &loose), "")
        XCTAssertTrue(fm.fileExists(atPath: tree.appendingPathComponent("밖.txt").path))
        XCTAssertFalse(fm.fileExists(atPath: root.appendingPathComponent("밖.txt").path))
    }
    func testPutRejectsEmptyName() throws {
        let tree = try dir("고른 폴더")
        var made: [String: URL] = [:], loose = false
        XCTAssertEqual(DuruFiles.put(try file("out/1/a"), "../", in: tree, made: &made, loose: &loose), "name")
    }
}
