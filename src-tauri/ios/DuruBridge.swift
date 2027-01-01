// iOS 앱과 화면 사이. 안드로이드의 DuruBridge.kt와 같은 이름의 함수를 window.DuruApple로 내준다(src-tauri/ios/bridge.js).
// 화면이 부르면 답은 Promise로 가고(#372), 앱이 알릴 것은 window.duruNative(이름, 값)으로 보낸다.
import UIKit
import WebKit
import UniformTypeIdentifiers

@objc(DuruBridge)
final class DuruBridge: NSObject, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate {
    static var shared: DuruBridge?
    /** 러스트(src-tauri/src/android.rs)가 창을 만든 뒤 부른다 */
    @objc static func attachWeb(_ web: WKWebView, host: UIViewController) { shared = DuruBridge(web, host) }
    /** 다른 앱에서 '두루두루로 열기'로 받은 파일. 러스트(android.rs)가 RunEvent::Opened마다 부른다. 화면이 ready를 부르기 전에는 모아 둔다 */
    @objc static func openPath(_ path: UnsafePointer<CChar>) { if let u = adopt(URL(fileURLWithPath: String(cString: path))) { waiting.append(u) }; shared?.flush() }
    /** 받은 파일을 우리 임시 폴더로. iOS가 준 사본(Documents/Inbox)만 옮기고, 그 밖의 것은 원본을 건드리지 않게 복사한다 */
    private static func adopt(_ u: URL) -> URL? {
        let fm = FileManager.default
        return DuruFiles.adopt(u, inbox: fm.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Inbox"), into: fm.temporaryDirectory.appendingPathComponent("given"))
    }
    private static var waiting: [URL] = []
    private var ready = false

    private let web: WKWebView
    private weak var host: UIViewController?
    /** 고른 문서의 사본. 다 읽으면 화면이 drop으로 지운다 */
    private let inbox = FileManager.default.temporaryDirectory.appendingPathComponent("inbox", isDirectory: true)
    /** 내보낼 파일(저장, 공유)의 사본 */
    private let outbox = FileManager.default.temporaryDirectory.appendingPathComponent("out", isDirectory: true)
    /** 사진·영상·소리. 화면은 Tauri의 asset:// 주소로 읽는다(android.rs가 이 폴더만 열어 둔다) */
    private let shelf = FileManager.default.temporaryDirectory.appendingPathComponent("media", isDirectory: true)
    /** 사본을 다 읽지 않고 보기에 올리는 형식. 안드로이드 DuruBridge.kt의 MEDIA와 같다(tests/mobile.test.mjs가 본다) */
    static let media: Set<String> = [
        "jpg", "jpeg", "jfif", "png", "gif", "webp", "avif", "bmp", "svg", "ico", "heic", "heif", "tif", "tiff",
        "mp4", "m4v", "mov", "webm", "mkv", "3gp", "avi", "wmv", "asf", "flv", "mpg", "mpeg", "mts", "m2ts",
        "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "weba", "mka", "aif", "aiff", "wma", "amr",
    ]
    /** 떠 있는 고르기·저장 창마다 하는 일. 창들이 delegate를 함께 쓰므로 창으로 가른다(저장한 파일을 '연 것'으로 착각하지 않게) */
    private enum Role { case open, doc, files, folder, export(URL) }
    private var roles: [ObjectIdentifier: Role] = [:]
    /** 압축을 풀 폴더(pickFolder)와 거기 만든 폴더들, 다 푼 뒤 '폴더 열기'로 보일 곳 */
    private var tree: URL?, made: [String: URL] = [:], loose = false, unpackedAt: URL?
    /** 그 자리에 저장할 수 있는 문서: 북마크 → 연 때의 지문(lookAt, saveOver). 쓸 수 있는 것만 writable에 */
    private var seen: [String: String] = [:], writable = Set<String>()
    private static let most = 4 * 1024 * 1024

    private init(_ web: WKWebView, _ host: UIViewController) {
        self.web = web; self.host = host
        super.init()
        // 지난번에 남은 사본을 비운다(안드로이드 DuruBridge.kt와 같다). given은 켜기 전에 받은 파일이라 두고 간다
        for d in [inbox, outbox, shelf] { try? FileManager.default.removeItem(at: d) }
        web.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "duru")
        // 웹뷰는 앱이 뒤로 갈 때만 visibilitychange를 낸다. 앱 전환기를 열면 앱은 쉬기만 하고 거기서 밀어 끄면 알림 없이 꺼지므로, 쉬려는 때 화면에 알린다(bridge.js, 복구 사본)
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.web.evaluateJavaScript("window.duruVisible && window.duruVisible(false)") }
        nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.web.evaluateJavaScript("window.duruVisible && window.duruVisible(true)") }
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let o = m.body as? [String: Any], let fn = o["fn"] as? String else { return replyHandler(nil, "bad call") }
        let a = o["args"] as? [Any] ?? []
        let text = { (i: Int) in a.count > i ? a[i] as? String ?? "" : "" }, number = { (i: Int) in a.count > i ? (a[i] as? NSNumber)?.int64Value ?? 0 : 0 }
        switch fn {
        case "ready": ready = true; flush(); replyHandler(nil, nil)
        case "pick": pick(as: .doc); replyHandler(nil, nil)
        case "openAgain": openAgain(text(0)); replyHandler(nil, nil)
        case "lookAt": replyHandler(lookAt(text(0)), nil)
        case "saveOver": saveOver(text(0), text(1)); replyHandler(nil, nil)
        case "forget": replyHandler(nil, nil) // 북마크는 화면(최근 문서)에만 있으니 버리면 끝
        case "pickMedia": pick([.image, .movie, .audio]); replyHandler(nil, nil)
        case "pickFiles": pick(Self.kinds(text(0)), many: a.count > 1 && a[1] as? Bool == true, as: .files); replyHandler(nil, nil)
        case "pickFolder": pick([.folder], many: false, as: .folder); replyHandler(nil, nil)
        case "putInFolder": replyHandler(putInFolder(text(0), text(1)), nil)
        case "unpacked": let tops = made.keys.filter { !$0.contains("/") }; unpackedAt = tops.count == 1 && !loose ? made[tops[0]] : tree; replyHandler(nil, nil)
        case "openFolder": openFolder { replyHandler($0, nil) }
        case "openLink": replyHandler(openLink(text(0)), nil)
        case "unshelve": unshelve(text(0)); replyHandler(nil, nil)
        case "shelveCopy": replyHandler(inside(text(0), outbox).flatMap { f in defer { dropDir(f, outbox) }; return try? shelve(f, f.lastPathComponent)["media"] }, nil)
        case "read": let (v, e) = read(text(0), number(1), Int(number(2))); replyHandler(v, e)
        case "drop": drop(text(0)); replyHandler(nil, nil)
        case "begin": let (v, e) = begin(text(0)); replyHandler(v, e)
        case "write": replyHandler(nil, write(text(0), text(1)))
        case "saveAs": saveAs(text(0)); replyHandler(nil, nil)
        case "share": shareItems(inside(text(0), outbox).map { [$0] } ?? [], done: inside(text(0), outbox)); replyHandler(nil, nil)
        case "shareText": shareItems([text(0)]); replyHandler(nil, nil)
        case "clip": replyHandler(UIPasteboard.general.string ?? "", nil)
        case "copyText": UIPasteboard.general.string = text(0); replyHandler(nil, nil)
        // shortcut: 아직 옮기지 않은 함수(사진·영상, 폴더, 최근 문서 …)는 아무 일도 하지 않는다. 하나씩 옮길 때 채운다
        default: replyHandler(nil, nil)
        }
    }

    // ---------------- 문서 열기 ----------------
    /** 파일 고르기 창. 여러 개를 고를 수 있고, 고른 것은 사본으로 받는다 */
    private func pick(_ kinds: [UTType] = [.item], many: Bool = true, as role: Role = .open) {
        // 폴더는 그 자리에 써야 하므로 사본이 아니라 원래 자리를 받는다
        // 폴더와 문서(.doc)는 원래 자리를 받는다. 폴더는 거기 쓰고, 문서는 북마크로 최근 문서에서 다시 연다
        let p = UIDocumentPickerViewController(forOpeningContentTypes: kinds, asCopy: { switch role { case .folder, .doc: return false; default: return true } }())
        p.allowsMultipleSelection = many
        present(p, role)
    }
    private func present(_ p: UIDocumentPickerViewController, _ role: Role) {
        p.delegate = self
        roles[ObjectIdentifier(p)] = role
        host?.present(p, animated: true)
    }
    /** 안드로이드에 넘기던 종류(native.js pickMime) → iOS의 종류 */
    private static func kinds(_ mime: String) -> [UTType] {
        switch mime {
        case "image/*": return [.image]
        case "audio/*": return [.audio]
        case "application/pdf": return [.pdf]
        default: return [.item]
        }
    }

    func documentPicker(_ p: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        switch roles.removeValue(forKey: ObjectIdentifier(p)) {
        case .export(let f): dropDir(f, outbox); tell("saved", ["ok": true])
        case .files: pickedFiles(urls)
        case .folder: pickedFolder(urls.first)
        case .doc: take(urls.compactMap(keep))
        case .open, nil: take(urls)
        }
    }

    func documentPickerWasCancelled(_ p: UIDocumentPickerViewController) {
        switch roles.removeValue(forKey: ObjectIdentifier(p)) {
        case .export(let f): dropDir(f, outbox); tell("saved", ["ok": false, "cancelled": true])
        case .files: tell("picked", ["files": [], "missed": 0])
        case .folder: tell("folder", ["ok": false])
        case .open, .doc, nil: break
        }
    }

    /** 도구에 쓸 파일(pickFiles) → picked { files: [{ name, size, path }], missed }. 화면이 read로 읽고 drop으로 지운다 */
    private func pickedFiles(_ urls: [URL]) {
        var files: [[String: Any]] = [], missed = 0
        for u in urls {
            do {
                let dir = inbox.appendingPathComponent(UUID().uuidString, isDirectory: true), to = dir.appendingPathComponent("doc")
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try FileManager.default.moveItem(at: u, to: to)
                files.append(["name": u.lastPathComponent, "size": (try? to.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0, "path": to.path])
            } catch { missed += 1 }
        }
        tell("picked", ["files": files, "missed": missed])
    }

    // ---------------- 압축을 폴더에 풀기 ----------------
    private func pickedFolder(_ u: URL?) {
        tree?.stopAccessingSecurityScopedResource()
        made = [:]; loose = false; unpackedAt = nil
        tree = u.flatMap { $0.startAccessingSecurityScopedResource() ? $0 : nil }
        tell("folder", ["ok": tree != nil])
    }

    /** 써 둔 사본 하나를 고른 폴더 안의 자리(가/나/다.hwp)에 옮긴다 → ""이거나 못 한 까닭. 같은 이름이 있으면 번호를 붙인다 */
    private func putInFolder(_ path: String, _ to: String) -> String {
        guard let from = inside(path, outbox) else { return "path" }
        defer { dropDir(from, outbox) }
        guard let tree else { return "folder" }
        return DuruFiles.put(from, to, in: tree, made: &made, loose: &loose)
    }
    /** 다 푼 폴더를 파일 앱에서 연다 */
    private func openFolder(_ done: @escaping (Bool) -> Void) {
        guard let at = unpackedAt, let p = at.path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed), let u = URL(string: "shareddocuments://" + p) else { return done(false) }
        UIApplication.shared.open(u) { done($0) }
    }
    /** 문서 속 링크. 웹·메일만 */
    private func openLink(_ s: String) -> Bool {
        guard let u = URL(string: s), ["http", "https", "mailto"].contains(u.scheme?.lowercased() ?? "") else { return false }
        UIApplication.shared.open(u)
        return true
    }

    private func flush() {
        guard ready, !Self.waiting.isEmpty else { return }
        let all = Self.waiting; Self.waiting = []; take(all)
    }

    private func take(_ urls: [URL]) { take(urls.map { ($0, "") }) }
    /** (임시 사본, 다시 열 북마크 | "") */
    private func take(_ got: [(URL, String)]) {
        let urls = got.map(\.0), uri = Dictionary(got, uniquingKeysWith: { a, _ in a })
        let given = FileManager.default.temporaryDirectory.appendingPathComponent("given")
        defer { for u in urls where inside(u.path, given) != nil { dropDir(u, given) } } // 받아 온 사본의 빈 <무작위> 폴더
        // 사진·영상·소리는 한데 모아 함께 넘겨 보고, 나머지는 하나씩 연다
        let (shown, docs) = (urls.filter(isMedia), urls.filter { !isMedia($0) })
        if !shown.isEmpty {
            var files: [[String: Any]] = [], missed = 0
            for u in shown { if let f = try? shelve(u, u.lastPathComponent) { files.append(f) } else { missed += 1 } }
            tell("media", ["files": files, "missed": missed])
        }
        docs.forEach { bringIn($0, uri: uri[$0] ?? "") }
    }

    /** 고른 문서(원래 자리)를 임시 사본으로 떠 오고, 다시 열 북마크(base64)를 만든다. 사진·영상·소리는 북마크 없이 */
    private func keep(_ u: URL) -> (URL, String)? { keep(u, mark: nil) }
    /** mark: 최근 문서의 북마크. 화면은 그것으로 이 문서를 부르므로 새로 만들지 않는다 */
    private func keep(_ u: URL, mark known: String?) -> (URL, String)? {
        let on = u.startAccessingSecurityScopedResource()
        defer { if on { u.stopAccessingSecurityScopedResource() } }
        let mark = known ?? (isMedia(u) ? "" : ((try? u.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil))?.base64EncodedString() ?? ""))
        if !mark.isEmpty, FileManager.default.isWritableFile(atPath: u.path) { writable.insert(mark) }
        return Self.copyOut(u).map { ($0, mark) }
    }
    /** 최근 문서를 다시 연다. 옮겼거나 지웠으면 failed { uri }로 화면이 목록에서 뺀다 */
    private func openAgain(_ mark: String) {
        var stale = false
        guard let d = Data(base64Encoded: mark), let u = try? URL(resolvingBookmarkData: d, bookmarkDataIsStale: &stale), let (copy, _) = keep(u, mark: mark) else {
            return tell("failed", ["what": "open", "uri": mark, "why": "bookmark"])
        }
        take([(copy, mark)]) // shortcut: 북마크가 낡아도(stale) 옛 것을 그대로 쓴다. 자주 깨지면 새 북마크를 화면에 알려 바꾼다
    }
    private func original(_ mark: String) -> URL? {
        var stale = false
        guard let d = Data(base64Encoded: mark) else { return nil }
        return try? URL(resolvingBookmarkData: d, bookmarkDataIsStale: &stale)
    }
    /** 연 뒤에 그 파일이 어떻게 되었나 → same | changed 다른 앱이 고침 | gone 읽을 수 없음 */
    private func lookAt(_ mark: String) -> String {
        guard let was = seen[mark], let u = original(mark) else { return "gone" }
        let on = u.startAccessingSecurityScopedResource()
        defer { if on { u.stopAccessingSecurityScopedResource() } }
        guard let now = DuruFiles.digest(u) else { return "gone" }
        return now == was ? "same" : "changed"
    }
    /** 만든 사본을 연 파일의 자리에 쓴다. 다 쓴 뒤 바꿔 끼우므로 실패해도 원본이 남는다 → saved { ok, lost: false } */
    private func saveOver(_ path: String, _ mark: String) {
        guard let f = inside(path, outbox) else { return tell("saved", ["ok": false, "why": "path"]) }
        guard seen[mark] != nil, let u = original(mark) else { dropDir(f, outbox); return tell("saved", ["ok": false, "lost": false, "why": "uri"]) }
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            defer { dropDir(f, outbox) }
            let on = u.startAccessingSecurityScopedResource()
            defer { if on { u.stopAccessingSecurityScopedResource() } }
            do {
                try DuruFiles.replace(u, with: f)
                let now = DuruFiles.digest(u)
                DispatchQueue.main.async { self.seen[mark] = now }
                tell("saved", ["ok": true])
            } catch { tell("saved", ["ok": false, "lost": false, "why": String(describing: type(of: error))]) }
        }
    }

    /** 사본을 tmp/given/<무작위>/이름으로. 원본은 건드리지 않는다 */
    private static func copyOut(_ u: URL) -> URL? {
        let fm = FileManager.default, to = fm.temporaryDirectory.appendingPathComponent("given/\(UUID().uuidString)/\(u.lastPathComponent)")
        do { try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true); try fm.copyItem(at: u, to: to); return to } catch { return nil }
    }

    private func isMedia(_ u: URL) -> Bool { Self.media.contains(u.pathExtension.lowercased()) }

    /** 보기에 올린다 → { name, size, media: asset 주소, uri } */
    private func shelve(_ from: URL, _ name: String) throws -> [String: Any] {
        let dir = shelf.appendingPathComponent(UUID().uuidString, isDirectory: true), to = dir.appendingPathComponent(name)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try FileManager.default.moveItem(at: from, to: to)
        let size = (try? to.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        // Tauri의 convertFileSrc와 같은 꼴
        return ["name": name, "size": size, "media": "asset://localhost/" + (to.path.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""), "uri": ""]
    }

    /** 다 본 것을 내리고 지운다 */
    private func unshelve(_ id: String) {
        let asset = "asset://localhost/"
        guard id.hasPrefix(asset), let path = String(id.dropFirst(asset.count)).removingPercentEncoding,
              let dir = inside(path, shelf)?.deletingLastPathComponent(), dir.path != real(shelf).path else { return }
        try? FileManager.default.removeItem(at: dir)
    }

    private func bringIn(_ url: URL, uri: String = "") {
        let name = url.lastPathComponent
        do {
            let dir = inbox.appendingPathComponent(UUID().uuidString, isDirectory: true), to = dir.appendingPathComponent("doc")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: url, to: to)
            let size = (try? to.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            // 고칠 수 있는 자리에서 고른 문서는 그 자리에 저장할 수 있다(over). 다른 앱이 건넨 사본은 북마크가 없어 새 파일로 저장한다
            let was = writable.contains(uri) ? DuruFiles.digest(to) : nil
            if let was { seen[uri] = was }
            tell("opening", ["name": name, "size": size])
            tell("open", ["name": name, "size": size, "path": to.path, "uri": uri, "over": was == nil ? "" : uri])
        } catch {
            tell("failed", ["what": "open", "name": name, "uri": uri, "why": String(describing: type(of: error))])
        }
    }

    /** 사본(또는 보기에 올린 것)에서 한 토막(base64). 큰 문서도 메모리를 한꺼번에 쓰지 않게 나눠 읽는다 */
    private func read(_ path: String, _ at: Int64, _ n: Int) -> (String?, String?) {
        guard let f = inside(path, inbox) ?? inside(path, shelf) else { return (nil, "inbox 밖") }
        do {
            let h = try FileHandle(forReadingFrom: f)
            defer { try? h.close() }
            try h.seek(toOffset: UInt64(max(at, 0)))
            return ((try h.read(upToCount: min(max(n, 0), Self.most)) ?? Data()).base64EncodedString(), nil)
        } catch { return (nil, String(describing: error)) }
    }

    /** 다 읽은 사본은 바로 지운다 */
    private func drop(_ path: String) { inside(path, inbox).map { dropDir($0, inbox) } }
    /** 사본 하나가 든 <무작위> 폴더를 지운다. 맨 위 폴더(inbox·outbox)는 남긴다 */
    private func dropDir(_ f: URL, _ top: URL) { DuruFiles.dropDir(f, top) }

    // ---------------- 내보내기 ----------------
    /** 내보낼 파일을 만들기 시작한다 → 자리 */
    private func begin(_ name: String) -> (String?, String?) {
        let bad = CharacterSet(charactersIn: "\\/:*?\"<>|").union(.controlCharacters)
        var safe = String(String.UnicodeScalarView(name.unicodeScalars.map { bad.contains($0) ? "_" : $0 })).trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        safe = String(safe.suffix(120))
        if safe.isEmpty { safe = "문서" }
        let dir = outbox.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let f = dir.appendingPathComponent(safe)
            FileManager.default.createFile(atPath: f.path, contents: nil)
            return (f.path, nil)
        } catch { return (nil, String(describing: error)) }
    }

    /** 사본 끝에 한 토막(base64)을 붙인다 → 못 붙이면 까닭 */
    private func write(_ path: String, _ part: String) -> String? {
        guard let f = inside(path, outbox), let d = Data(base64Encoded: part) else { return "쓸 수 없는 자리" }
        do {
            let h = try FileHandle(forWritingTo: f)
            defer { try? h.close() }
            try h.seekToEnd()
            try h.write(contentsOf: d)
            return nil
        } catch { return String(describing: error) }
    }

    /** 만든 사본을 사용자가 고른 자리에 새 파일로 저장한다. 끝나면 saved { ok, cancelled } */
    private func saveAs(_ path: String) {
        guard let f = inside(path, outbox) else { return tell("saved", ["ok": false, "why": "path"]) }
        // 저장 창이 이미 떠 있으면 새 것은 그만둔다(앞 창은 그대로 끝까지 간다)
        if roles.values.contains(where: { if case .export = $0 { return true }; return false }) { dropDir(f, outbox); return tell("saved", ["ok": false, "cancelled": true]) }
        present(UIDocumentPickerViewController(forExporting: [f], asCopy: true), .export(f))
    }

    /** 공유 창. 받을 앱은 사용자가 고른다 */
    private func shareItems(_ items: [Any], done copy: URL? = nil) {
        guard !items.isEmpty, let host else { return }
        let s = UIActivityViewController(activityItems: items, applicationActivities: nil)
        s.completionWithItemsHandler = { [weak self] _, _, _, _ in if let copy, let self { self.dropDir(copy, self.outbox) } }
        // 아이패드는 공유 창을 띄울 자리가 있어야 한다
        s.popoverPresentationController?.sourceView = host.view
        s.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY, width: 0, height: 0)
        host.present(s, animated: true)
    }

    /** 화면이 준 자리가 정해 둔 폴더 안인지 본다 */
    private func inside(_ path: String, _ dir: URL) -> URL? { DuruFiles.inside(path, dir) }
    private func real(_ u: URL) -> URL { DuruFiles.real(u) }

    /** 화면에 알린다: window.duruNative(이름, 값) */
    private func tell(_ event: String, _ data: [String: Any]) {
        guard let j = try? JSONSerialization.data(withJSONObject: [event, data]), let s = String(data: j, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web.evaluateJavaScript("window.duruNative && window.duruNative(...\(s))") }
    }
}
