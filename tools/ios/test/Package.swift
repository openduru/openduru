// swift-tools-version:5.9
// iOS 다리가 파일을 다루는 규칙(src-tauri/ios/DuruFiles.swift)을 맥에서 시험한다: swift test --package-path tools/ios/test
// Sources/DuruCore/DuruFiles.swift는 그 파일로 가는 바로 가기다. 앱에는 tools/ios/prepare.mjs가 잇는다.
import PackageDescription

let package = Package(
    name: "DuruCore",
    platforms: [.macOS(.v13)],
    targets: [
        .target(name: "DuruCore"),
        .testTarget(name: "DuruCoreTests", dependencies: ["DuruCore"]),
    ]
)
