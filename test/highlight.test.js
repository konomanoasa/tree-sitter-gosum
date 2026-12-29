import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import Gosum from "@konomanoasa/tree-sitter-gosum";
import Parser from "tree-sitter";
import { createTreeSitter } from "../scripts/tree-sitter.js";
import { checkEdits, createParser } from "./support/parser.js";

const query = new Parser.Query(Gosum, Gosum.HIGHLIGHTS_QUERY);

function checkColors(root, segments) {
  const source = segments.map(([, text]) => text).join("");
  assert.equal(root.text, source);
  assert.equal(root.hasError, false);
  const actual = Array(source.length).fill("");
  for (const { node, name } of query.captures(root)) {
    assert.equal(node.childCount, 0, node.toString());
    assert.ok(node.endIndex > node.startIndex);
    actual.fill(name, node.startIndex, node.endIndex);
  }
  assert.deepEqual(
    actual,
    segments.flatMap(([name, text]) => Array(text.length).fill(name)),
  );
}

test("Only the version suffix and the first hash colon have special captures", () => {
  checkColors(
    createParser().parse("a/go.mod v/go.mod h1:x:y\nm : xyz").rootNode,
    [
      ["module", "a/go.mod"],
      ["", " "],
      ["string.special", "v"],
      ["string.special.path", "/go.mod"],
      ["", " "],
      ["string.special", "h1"],
      ["punctuation.delimiter", ":"],
      ["string", "x:y"],
      ["", "\n"],
      ["module", "m"],
      ["", " "],
      ["string.special", ":"],
      ["", " "],
      ["string", "xyz"],
    ],
  );
});

test("Version text regains its suffix capture after repairing the final character", () => {
  const initial = "m v/go.mod h";
  const startIndex = initial.indexOf(" h");
  checkEdits(
    initial,
    [
      { startIndex, insert: "x" },
      { startIndex, deleteCount: 1 },
    ],
    (root, source) => {
      checkColors(root, [
        ["module", "m"],
        ["", " "],
        ["string.special", "v"],
        source === initial
          ? ["string.special.path", "/go.mod"]
          : ["string.special", "/go.modx"],
        ["", " "],
        ["string", "h"],
      ]);
    },
  );
});

test("the CLI highlighter accepts the configured Tree-sitter and Neovim captures", () => {
  using runner = createTreeSitter();
  const names = JSON.parse(readFileSync(".tsqueryrc.json", "utf8"))
    .valid_captures.highlights;
  const captures = join(runner.directory, "captures.txt");
  writeFileSync(captures, Object.keys(names).join("\n"));
  const result = runner.run(
    [
      "highlight",
      "--check",
      "--captures-path",
      captures,
      "--config-path",
      runner.configPath,
      "--scope",
      "source.gosum",
      "--quiet",
    ],
    { input: "example.com/m v1.0.0 h1:abc" },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stderr, /non-standard highlight capture/i);
});

test("Missing and extra fields leave neighboring captures unchanged across repairs", () => {
  const initial = "a b c\nm v\nd e f";
  checkEdits(
    initial,
    [
      { startIndex: 9, insert: " k extra" },
      { startIndex: 11, deleteCount: 6 },
    ],
    (root, source) => {
      checkColors(root, [
        ["module", "a"],
        ["", " "],
        ["string.special", "b"],
        ["", " "],
        ["string", "c"],
        ["", "\n"],
        ["module", "m"],
        ["", " "],
        ["string.special", "v"],
        ...(source === initial
          ? []
          : [
              ["", " "],
              ["string", "k"],
            ]),
        ["", source.includes("extra") ? " extra\n" : "\n"],
        ["module", "d"],
        ["", " "],
        ["string.special", "e"],
        ["", " "],
        ["string", "f"],
      ]);
    },
  );
});

test("Damaged fields keep captures only on the intact leaves", () => {
  checkColors(
    createParser().parse("m\ud800n v\udc00/go.mod h\ud8001:x\udc00y z\ud800")
      .rootNode,
    [
      ["module", "m"],
      ["", "\ud800"],
      ["module", "n"],
      ["", " "],
      ["string.special", "v"],
      ["", "\udc00"],
      ["string.special.path", "/go.mod"],
      ["", " "],
      ["string.special", "h"],
      ["", "\ud800"],
      ["string.special", "1"],
      ["punctuation.delimiter", ":"],
      ["string", "x"],
      ["", "\udc00"],
      ["string", "y"],
      ["", " z\ud800"],
    ],
  );
});
