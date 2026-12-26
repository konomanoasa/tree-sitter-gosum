import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createParser, parseUtf8 } from "./support/parser.js";

test("Horizontal whitespace separates fields and only LF separates entries", () => {
  const parser = createParser();
  const spaces =
    "\t\v\f\r \u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000";
  for (const space of [...spaces, spaces]) {
    const entry = ["a", "b", "c"].join(space);
    const source = [space, entry, space, "\r\n\n", "d e f", space].join("");
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.equal(root.text, source);
    assert.deepEqual(
      root.namedChildren.map((n) => n.text),
      [entry, "d e f"],
    );
    assert.deepEqual(
      root.namedChildren[0].namedChildren.map((n) => n.text),
      ["a", "b", "c"],
    );
  }
});

test("Layout alone belongs to the root and creates no entries", () => {
  const root = createParser().parse(" \r\n\t\n\u3000").rootNode;
  assert.equal(root.text, " \r\n\t\n\u3000");
  assert.equal(root.childCount, 0);
});

test("Only the leading BOM is excluded and NUL does not terminate a field", () => {
  const source = "\uFEFF a\0b v\uFEFF1/go.mod h1:x\0y\n";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  assert.equal(root.startIndex, 1);
  assert.equal(root.endIndex, source.length);
  assert.deepEqual(
    root.namedChildren[0].namedChildren.map((n) => n.text),
    ["a\0b", "v\uFEFF1/go.mod", "h1:x\0y"],
  );
});

test("A surrogate pair split across input buffers stays in one leaf", () => {
  const parser = createParser();
  for (const [source, type, text] of [
    ["abcdef😀 v h", "module_path", "abcdef😀"],
    ["m v123😀/go.mod h", "version_text", "v123😀"],
    ["m v h1😀:x", "algorithm", "h1😀"],
    ["m v :x😀", "digest", "x😀"],
    ["m v :😀x", "digest", "😀x"],
    ["m v xy😀", "hash_text", "xy😀"],
  ]) {
    const root = parser.parse(source, null, { bufferSize: 8 }).rootNode;
    assert.equal(root.hasError, false, source);
    assert.equal(root.descendantsOfType("syntax_issue").length, 0, source);
    assert.deepEqual(
      root.descendantsOfType(type).map((n) => n.text),
      [text],
    );
  }
});

test("A split surrogate pair ends a run of decoding errors", () => {
  const source = "m v \ud800\ud800😀";
  const root = createParser().parse(source, null, { bufferSize: 8 }).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("invalid_encoding").map((n) => n.text),
    ["\ud800\ud800"],
  );
  assert.equal(root.descendantsOfType("hash_text")[0].text, "😀");
});

test("UTF-8 and UTF-16 trees agree on fields, hierarchy and byte ranges including the BOM", () => {
  const source = "\uFEFF日本/😀　v1.0.0/go.mod h1:x:y\r\nm v\n😀 b c  d\nm";
  const rows = source.split("\n");
  function bytes({ row, column }) {
    return `${row}:${Buffer.byteLength(rows[row].slice(0, column))}`;
  }
  const utf16 = [];
  function visit(node, field, depth) {
    utf16.push([
      bytes(node.startPosition),
      bytes(node.endPosition),
      depth,
      field,
      node.isNamed ? node.type : JSON.stringify(node.type),
    ]);
    node.children.forEach((child, i) => {
      visit(child, node.fieldNameForChild(i) ?? "", depth + 1);
    });
  }
  visit(createParser().parse(source).rootNode, "", 0);
  const utf8 = [];
  let base;
  for (const line of parseUtf8(Buffer.from(source)).split("\n")) {
    if (!line.trim()) continue;
    const match = /^(\d+:\d+)\s+- (\d+:\d+)\s+((?:(\w+): )?(\w+|".*"))/.exec(
      line,
    );
    assert.ok(match, line);
    const [, start, end, entry, field = "", type] = match;
    const indent = line.indexOf(entry);
    base ??= indent;
    utf8.push([start, end, (indent - base) / 2, field, type]);
  }
  assert.deepEqual(utf8, utf16);
});

test("Complete, missing, extra and undecodable fields follow the declared fields, cardinality and child types in node-types.json", () => {
  const metadata = JSON.parse(
    readFileSync(new URL("../src/node-types.json", import.meta.url), "utf8"),
  );
  function checkNode(node) {
    const info = metadata.find(
      ({ type, named }) => type === node.type && named === node.isNamed,
    );
    assert.ok(info, node.type);
    if (!node.isNamed) return;
    const slots = new Map(Object.entries(info.fields ?? {}));
    if (info.children) slots.set("", info.children);
    const counts = new Map();
    node.children.forEach((child, i) => {
      checkNode(child);
      const field = node.fieldNameForChild(i) ?? "";
      if (!field && !child.isNamed) return;
      const spec = slots.get(field);
      const label = `${node.type}.${field} -> ${child.type}`;
      assert.ok(spec, label);
      assert.ok(
        spec.types.some(
          ({ type, named }) => type === child.type && named === child.isNamed,
        ),
        label,
      );
      counts.set(field, (counts.get(field) ?? 0) + 1);
    });
    for (const [field, spec] of slots) {
      const count = counts.get(field) ?? 0;
      const label = `${node.type}.${field}`;
      if (spec.required) assert.ok(count > 0, label);
      if (!spec.multiple) assert.ok(count <= 1, label);
    }
  }
  const source =
    "a b h:x\nm\nm 1\nm v/go.mod x y z\n\uD800a\uDC00 b\uDC00/go.mod h\uD800:x\uD800 a\uD800\nx /go.mod :\ny z";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  checkNode(root);
  const entry = metadata.find(({ type }) => type === "entry");
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(entry.fields).map(([field, spec]) => [
        field,
        [spec.required, spec.multiple],
      ]),
    ),
    {
      path: [true, false],
      version: [false, false],
      hash: [false, false],
      issue: [false, true],
    },
  );
});

test("UTF-8 errors retain the bytes of each issue and the text on both sides", () => {
  const bytes = Buffer.from("a@@b v@/go.mod h@1:x@x e@x\n@ @ @ @\nq v x\n");
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 64) bytes[i] = 255;
  const result = parseUtf8(bytes);
  const nodes = Array.from(
    result.matchAll(/^(\d+:\d+)\s+- (\d+:\d+)\s+(?:\w+: )?(\w+|".*")/gm),
    ([, start, end, type]) => [type, start, end],
  );
  assert.deepEqual(
    nodes.filter(([type]) => type === "invalid_encoding"),
    [
      ["invalid_encoding", "0:1", "0:3"],
      ["invalid_encoding", "0:6", "0:7"],
      ["invalid_encoding", "0:16", "0:17"],
      ["invalid_encoding", "0:20", "0:21"],
      ["invalid_encoding", "0:24", "0:25"],
      ["invalid_encoding", "1:0", "1:1"],
      ["invalid_encoding", "1:2", "1:3"],
      ["invalid_encoding", "1:4", "1:5"],
      ["invalid_encoding", "1:6", "1:7"],
    ],
  );
  assert.deepEqual(
    nodes.filter(([type]) =>
      [
        "path_text",
        "algorithm",
        "digest",
        "unexpected_field",
        "extra_text",
        "entry",
      ].includes(type),
    ),
    [
      ["entry", "0:0", "0:26"],
      ["path_text", "0:0", "0:1"],
      ["path_text", "0:3", "0:4"],
      ["algorithm", "0:15", "0:16"],
      ["algorithm", "0:17", "0:18"],
      ["digest", "0:19", "0:20"],
      ["digest", "0:21", "0:22"],
      ["unexpected_field", "0:23", "0:26"],
      ["extra_text", "0:23", "0:24"],
      ["extra_text", "0:25", "0:26"],
      ["entry", "1:0", "1:7"],
      ["unexpected_field", "1:6", "1:7"],
      ["entry", "2:0", "2:5"],
    ],
  );
  assert.doesNotMatch(result, /missing_/);
});

test("Only unpaired surrogates produce encoding issues, each in its field", () => {
  const parser = createParser();
  const bad = "\ud800";
  for (const [index, owner] of [
    "module_path",
    "version",
    "hash",
    "unexpected_field",
  ].entries()) {
    for (const field of [bad, `${bad}a`, `a${bad}`, `a${bad}${bad}b`]) {
      const fields = ["p", "v", "h"];
      fields[index] = field;
      const source = `${fields.join(" ")}\n😀 v \ufffd`;
      const root = parser.parse(source).rootNode;
      assert.equal(root.hasError, false, source);
      const errors = root.descendantsOfType("invalid_encoding");
      assert.equal(errors.length, 1, source);
      const error = errors[0];
      const outcome = error.parent;
      const issue = outcome?.parent;
      assert.ok(issue && outcome);
      assert.equal(outcome.type, "invalid_syntax");
      assert.equal(issue.type, "syntax_issue");
      assert.equal(issue.parent?.type, owner);
      assert.equal(issue.parent?.text, field);
      assert.equal(issue.text, field.replaceAll(/[ab]/g, ""));
      assert.equal(
        root.descendantsOfType("syntax_issue").length,
        index === 3 ? 2 : 1,
      );
    }
  }
});
