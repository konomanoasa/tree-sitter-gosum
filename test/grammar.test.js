import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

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
