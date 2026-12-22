import assert from "node:assert/strict";
import { test } from "node:test";
import language from "@konomanoasa/tree-sitter-gosum";
import Parser from "tree-sitter";

test("Node.js parses a checksum entry and exposes its query and metadata", () => {
  const parser = new Parser();
  parser.setLanguage(language);
  assert.equal(parser.getLanguage(), language);
  const source = "example.com/m v1.0.0 h1:abc";
  const root = parser.parse(source).rootNode;
  assert.equal(root.type, "go_sum");
  assert.equal(root.hasError, false);
  assert.equal(root.text, source);
  assert.equal(root.descendantsOfType("syntax_issue").length, 0);
  const query = new Parser.Query(language, language.HIGHLIGHTS_QUERY);
  assert.deepEqual(
    query.captures(root).map(({ name, node }) => [name, node.text]),
    [
      ["module", "example.com/m"],
      ["string.special", "v1.0.0"],
      ["string.special", "h1"],
      ["punctuation.delimiter", ":"],
      ["string", "abc"],
    ],
  );
  assert.ok(
    language.nodeTypeInfo.some(({ type, named }) => named && type === "entry"),
  );
});
