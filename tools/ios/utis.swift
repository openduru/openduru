// 형식마다 애플의 형식 이름(UTI)을 재어 tools/ios/utis.json을 만든다. iOS 시뮬레이터에서 잰다(맥과 iOS가 아는 형식이 조금 다르다).
// formats.json에 형식을 더하면 다시 잰다(UDID는 xcrun simctl list devices). 우리 앱이 붙인 com.openduru.* 은 null로 바꾼다:
//   xcrun -sdk iphonesimulator swiftc -target arm64-apple-ios17.0-simulator tools/ios/utis.swift -o /tmp/utis
//   xcrun simctl spawn <UDID> /tmp/utis $(node -e 'console.log(require("./src/formats.json").groups.flatMap(g=>g.exts.map(e=>e.ext)).join(" "))')
import Foundation
import UniformTypeIdentifiers
var out: [String: Any] = [:]
for e in CommandLine.arguments.dropFirst() {
  let t = UTType(filenameExtension: e)
  out[e] = t == nil || t!.isDynamic ? NSNull() : t!.identifier // null: 애플이 모르는 형식. 우리가 이름을 붙인다(tools/mac/file-types.mjs)
}
let d = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
print(String(data: d, encoding: .utf8)!)
