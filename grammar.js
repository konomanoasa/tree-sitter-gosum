const problems = [
  ["missing_version", "invalid_syntax", "missing_version"],
  ["unfinished_version", "incomplete_syntax", "missing_version"],
  ["missing_hash", "invalid_syntax", "missing_hash"],
  ["unfinished_hash", "incomplete_syntax", "missing_hash"],
  ["invalid_encoding", "invalid_syntax", "invalid_encoding"],
];

function issue($, token) {
  return field("issue", alias($[`_${token}_issue`], $.syntax_issue));
}

function missing($, name) {
  return choice(issue($, `missing_${name}`), issue($, `unfinished_${name}`));
}

function plainField($, text) {
  const part = alias($._field_text, text);
  const invalid = issue($, "invalid_encoding");
  return choice(
    $._whole_field,
    seq(optional(part), invalid, repeat(choice(part, invalid))),
  );
}

export default grammar({
  name: "gosum",
  extras: () => [],
  externals: ($) => [
    $._space,
    $._trailing,
    $._whole_field,
    $._field_text,
    $.version_text,
    $._go_mod,
    $.algorithm,
    $._colon,
    $.digest,
    $.hash_text,
    ...problems.map(([token]) => $[`_${token}`]),
    $._error_sentinel,
  ],
  rules: {
    go_sum: ($) =>
      seq(repeat(seq(optional($._line), $._newline)), optional($._line)),
    _newline: () => /\n/,
    _line: ($) =>
      choice($._space, seq(optional($._space), $.entry, optional($._trailing))),
    entry: ($) =>
      seq(
        field("path", $.module_path),
        choice(
          seq(optional($._space), missing($, "version"), missing($, "hash")),
          seq($._space, field("version", $.version), $._checksum),
        ),
      ),
    _checksum: ($) =>
      choice(
        seq(optional($._space), missing($, "hash")),
        seq(
          $._space,
          field("hash", $.hash),
          repeat(seq($._space, issue($, "unexpected_field"))),
        ),
      ),
    module_path: ($) => plainField($, $.path_text),
    version: ($) => {
      const suffix = alias($._go_mod, "/go.mod");
      const text = repeat1(
        choice($.version_text, issue($, "invalid_encoding")),
      );
      return choice(seq(text, optional(suffix)), suffix);
    },
    hash: ($) =>
      choice(
        $._hash_body,
        seq(issue($, "invalid_encoding"), optional($._hash_body)),
      ),
    _hash_body: ($) => {
      const invalid = issue($, "invalid_encoding");
      const head = (leaf) => seq(leaf, repeat(choice(leaf, invalid)));
      return choice(
        head($.hash_text),
        seq(
          optional(head($.algorithm)),
          alias($._colon, ":"),
          repeat(choice($.digest, invalid)),
        ),
      );
    },
    _unexpected_field_issue: ($) =>
      alias($._unexpected_field_outcome, $.invalid_syntax),
    _unexpected_field_outcome: ($) => $.unexpected_field,
    unexpected_field: ($) => plainField($, $.extra_text),
    ...Object.fromEntries(
      problems.flatMap(([token, outcome, reason]) => [
        [`_${token}_outcome`, ($) => alias($[`_${token}`], $[reason])],
        [`_${token}_issue`, ($) => alias($[`_${token}_outcome`], $[outcome])],
      ]),
    ),
  },
});
