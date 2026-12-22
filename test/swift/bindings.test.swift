import Foundation
import SwiftTreeSitter
import TreeSitterGosum
import XCTest

final class TreeSitterGosumTests: XCTestCase {
  func testHighlightsModuleWithBundledQuery() throws {
    let source = "example.com/m v1.0.0 h1:abc\n"
    let language = Language(language: tree_sitter_gosum())
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(source))
    let root = try XCTUnwrap(tree.rootNode)
    XCTAssertEqual(root.nodeType, "go_sum")
    XCTAssertFalse(root.hasError)
    XCTAssertEqual(root.range, NSRange(location: 0, length: source.utf16.count))

    let query = try Query(language: language, data: bundledHighlights())
    let highlights = query.execute(in: tree).resolve(
      with: .init(string: source)
    ).highlights()
    let matches = highlights.filter { $0.name == "module" }.map(\.range)
    XCTAssertEqual(matches, [NSRange(location: 0, length: 13)])
  }

  private func bundledHighlights() throws -> Data {
    #if os(macOS)
      let runner = Bundle(for: Self.self).bundleURL
    #else
      let runner = URL(fileURLWithPath: CommandLine.arguments[0])
        .resolvingSymlinksInPath()
    #endif
    let products = runner.deletingLastPathComponent()
    let entries = try FileManager.default.contentsOfDirectory(
      at: products, includingPropertiesForKeys: nil)
    let target = "TreeSitterGosum"
    let resources = try XCTUnwrap(
      entries.first {
        $0.deletingPathExtension().lastPathComponent.hasSuffix("_\(target)")
      },
      "Missing \(target) resources in \(products.path)")
    let root = Bundle(url: resources)?.resourceURL ?? resources
    return try Data(
      contentsOf: root.appendingPathComponent("queries/highlights.scm"))
  }
}
