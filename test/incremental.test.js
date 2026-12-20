import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEdits, createParser, parseUtf8 } from "./support/parser.js";

test("Appending a letter merges a go.mod suffix back into version text", () => {
  const initial = "m v/go.mod h1:abc\n";
  const startIndex = initial.indexOf(" h1");
  checkEdits(
    initial,
    [
      { startIndex, insert: "x" },
      { startIndex, deleteCount: 1 },
    ],
    (root, source) => {
      assert.equal(root.hasError, false);
      const version = root.firstNamedChild.childForFieldName("version");
      assert.deepEqual(
        version.children.map((n) => [n.type, n.text]),
        source === initial
          ? [
              ["version_text", "v"],
              ["/go.mod", "/go.mod"],
            ]
          : [["version_text", "v/go.modx"]],
      );
    },
  );
});

test("Filling fields and editing line endings updates each issue at its exact range", () => {
  const expected = [
    [
      ["incomplete_syntax", "missing_version", 13, 13],
      ["incomplete_syntax", "missing_hash", 13, 13],
    ],
    [["incomplete_syntax", "missing_hash", 20, 20]],
    [["invalid_syntax", "missing_hash", 20, 20]],
    [["invalid_syntax", "missing_hash", 21, 21]],
    [
      ["invalid_syntax", "unexpected_field", 28, 29],
      ["invalid_syntax", "unexpected_field", 30, 32],
    ],
    [],
  ];
  checkEdits(
    "example.com/b",
    [
      { startIndex: 13, insert: " v1.0.0" },
      { startIndex: 20, insert: "\n" },
      { startIndex: 20, insert: "\r" },
      { startIndex: 20, deleteCount: 1, insert: " h1:abc x yz" },
      { startIndex: 27, deleteCount: 5 },
    ],
    (root, source) => {
      assert.equal(root.hasError, false, source);
      assert.equal(root.childCount, 1);
      const entry = root.firstNamedChild;
      assert.equal(entry.text, source.replace(/\n$/, ""));
      const issues = entry.childrenForFieldName("issue");
      assert.deepEqual(
        issues.map((issue) => {
          const outcome = issue.firstNamedChild;
          const reason = outcome.firstNamedChild;
          for (const node of [outcome, reason]) {
            assert.equal(node.startIndex, issue.startIndex);
            assert.equal(node.endIndex, issue.endIndex);
          }
          return [
            outcome.type,
            reason.type,
            reason.startIndex,
            reason.endIndex,
          ];
        }),
        expected.shift(),
        source,
      );
    },
  );
  assert.equal(expected.length, 0);
});

test("Deleting and restoring LF in CRLF switches damaged path text to extra text and back", () => {
  const path = "d\ud800h1:x\udc00/go.mod";
  const initial = `a b c\r\n${path} e f`;
  checkEdits(
    initial,
    [
      { startIndex: 6, deleteCount: 1 },
      { startIndex: 6, insert: "\n" },
    ],
    (root, source) => {
      assert.equal(root.hasError, false);
      assert.equal(root.childCount, source === initial ? 2 : 1);
      assert.deepEqual(
        root.descendantsOfType("unexpected_field").map((node) => node.text),
        source === initial ? [] : [path, "e", "f"],
      );
      const text = source === initial ? "path_text" : "extra_text";
      assert.deepEqual(
        root
          .descendantsOfType(["path_text", "extra_text", "invalid_encoding"])
          .map((node) => [node.type, node.text]),
        [
          [text, "d"],
          ["invalid_encoding", "\ud800"],
          [text, "h1:x"],
          ["invalid_encoding", "\udc00"],
          [text, "/go.mod"],
        ],
        source,
      );
    },
  );
});

test("Editing a continuation byte of a field separator also invalidates the preceding field", () => {
  const before = Buffer.from("a\u3000b c d");
  const after = Buffer.from([
    0x61, 0xe3, 0x41, 0x80, 0x62, 0x20, 0x63, 0x20, 0x64,
  ]);
  const edited = parseUtf8(before, "0,2 1 A");
  assert.equal(edited, parseUtf8(after));
  assert.match(edited, /0:0\s+- 0:5\s+path: module_path/);
});

test("Completing a surrogate pair joins its code point to the preceding leaf", () => {
  for (const initial of ["a\ud800", "a v\ud800", "a v h1:x\ud800"]) {
    checkEdits(
      initial,
      [{ startIndex: initial.length, insert: "\udc00" }],
      (root, source) => {
        assert.equal(root.hasError, false);
        assert.equal(
          root.descendantsOfType("invalid_encoding").length,
          source === initial ? 1 : 0,
        );
      },
    );
  }
});

test("Removing a prefix that moves a BOM to the start requires a fresh parse", () => {
  const parser = createParser();
  const source = "a b c\n\ufeffm v h";
  const original = parser.parse(source).rootNode;
  assert.equal(original.namedChildren[1].firstNamedChild?.text, "\ufeffm");
  const root = parser.parse(source.slice(6)).rootNode;
  assert.equal(root.startIndex, 1);
  assert.equal(root.namedChildren[0].firstNamedChild?.text, "m");
});

test("Editing a middle checksum reuses distant entries while preserving the full tree", () => {
  const rows = 128;
  const line = "example.com/m v1.0.0 h1:a\n";
  const startIndex = line.length * (rows / 2 + 1) - 2;
  let ids;
  checkEdits(
    line.repeat(rows),
    [{ startIndex, deleteCount: 1, insert: "x" }],
    (root) => {
      assert.equal(root.childCount, rows);
      const current = [root.firstNamedChild.id, root.lastNamedChild.id];
      if (ids) assert.deepEqual(current, ids);
      ids = current;
    },
  );
});

test("Deleting the first colon and replacing LF in either order yields the same issues", () => {
  const initial = "a v h:x:y\nm v\n";
  const colon = initial.indexOf(":");
  const newline = initial.indexOf("\n");
  for (const edits of [
    [
      { startIndex: colon, deleteCount: 1 },
      { startIndex: newline - 1, deleteCount: 1, insert: " " },
    ],
    [
      { startIndex: newline, deleteCount: 1, insert: " " },
      { startIndex: colon, deleteCount: 1 },
    ],
  ]) {
    const last = checkEdits(initial, edits, (root, source) => {
      assert.equal(root.hasError, false, source);
    });
    assert.equal(last.text, "a v hx:y m v\n");
    assert.equal(last.descendantsOfType("algorithm")[0].text, "hx");
    assert.deepEqual(
      last.descendantsOfType("unexpected_field").map((n) => n.text),
      ["m", "v"],
    );
  }
});

test("Seeded edits and their inverse preserve field boundaries, issues and ranges", () => {
  const seed = 0x6773756d;
  const steps = 100;
  const initial =
    "m v1.0.0/go.mod h1:a=\r\nx v1.0.0 h1:b\nq \u3000v\r\na b c d\nz";
  const fragments = [
    "\n",
    "\r\n",
    "\t",
    " ",
    ":",
    "/go.mod",
    "/",
    "h1:",
    "日",
    "\u3000",
    "\0",
    "😀",
    "",
    "\ud800",
  ];
  let state = seed;
  function pick(size) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * size) / 2 ** 32);
  }
  let source = initial;
  const edits = [];
  const inverse = [];
  for (let i = 0; i < steps; i++) {
    const startIndex = pick(source.length);
    const insert = fragments[pick(fragments.length)];
    const deleteCount = Math.min(
      insert ? pick(3) : 1,
      source.length - startIndex,
    );
    const end = startIndex + deleteCount;
    edits.push({ startIndex, deleteCount, insert });
    inverse.push({
      startIndex,
      deleteCount: insert.length,
      insert: source.slice(startIndex, end),
    });
    source = source.slice(0, startIndex) + insert + source.slice(end);
  }
  const restored = checkEdits(
    initial,
    edits.concat(inverse.reverse()),
    (root, input) => {
      assert.equal(root.hasError, false, JSON.stringify({ seed, input }));
    },
  );
  assert.equal(restored.text, initial);
});
