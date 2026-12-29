import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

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
