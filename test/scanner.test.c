#include <assert.h>

#include "../src/tree_sitter/parser.h"

typedef struct {
  TSLexer lexer;
  const int32_t *input;
  size_t length, offset, end;
} MockLexer;

static void mock_advance(TSLexer *lexer, bool skip) {
  MockLexer *mock = (MockLexer *)lexer;
  assert(!skip && mock->offset < mock->length);
  ++mock->offset;
  lexer->lookahead =
    mock->offset < mock->length ? mock->input[mock->offset] : 0;
}

static void mock_mark_end(TSLexer *lexer) {
  MockLexer *mock = (MockLexer *)lexer;
  mock->end = mock->offset;
}

static bool mock_eof(const TSLexer *lexer) {
  const MockLexer *mock = (const MockLexer *)lexer;
  return mock->offset == mock->length;
}

static MockLexer source(const int32_t *input, size_t length) {
  return (
    MockLexer
  ){.lexer =
      {.lookahead = length ? input[0] : 0,
        .advance = mock_advance,
        .mark_end = mock_mark_end,
        .eof = mock_eof},
    .input = input,
    .length = length};
}

#include "../src/scanner.c"

static void version_lookahead_preserves_a_terminal_suffix(void) {
  const int32_t input[] = {'v', '/', 'g', 'o', '.', 'm', 'o', 'd', 'x'};
  const bool valid[TOKEN_COUNT] = {[VERSION_TEXT] = true, [GO_MOD] = true};
  MockLexer mock = source(input, 8);
  assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
  assert(
    mock.lexer.result_symbol == VERSION_TEXT &&
    mock.end == 1 &&
    mock.offset == 8
  );
  mock = source(input, 9);
  assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
  assert(mock.lexer.result_symbol == VERSION_TEXT && mock.end == 9);
}

static void nul_is_part_of_a_field_before_unicode_space(void) {
  const int32_t input[] = {'a', 0, 'b', 0x3000, 'c'};
  MockLexer mock = source(input, 5);
  const bool valid[TOKEN_COUNT] = {[WHOLE_FIELD] = true, [FIELD_TEXT] = true};
  assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
  assert(mock.lexer.result_symbol == WHOLE_FIELD && mock.end == 3);
}

static void split_pair_is_lookahead_only_after_a_decoding_error(void) {
  const int32_t inputs[][4] = {
    {0xdc00, 0xd800, 0xdc00, 'x'},
    {0xdfff, 0xdbff, 0xdfff, 'x'}
  };
  const bool valid[TOKEN_COUNT] = {
    [INVALID_ENCODING] = true,
    [FIELD_TEXT] = true
  };
  for (size_t i = 0; i < sizeof(inputs) / sizeof(inputs[0]); ++i) {
    MockLexer mock = source(inputs[i], 4);
    assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
    assert(
      mock.lexer.result_symbol == INVALID_ENCODING &&
      mock.end == 1 &&
      mock.offset == 3
    );
    mock = source(inputs[i] + 1, 3);
    assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
    assert(mock.lexer.result_symbol == FIELD_TEXT && mock.end == 3);
  }
}

static void
only_the_expected_missing_fields_are_emitted_at_a_line_boundary(void) {
  const int32_t input[] = {'\n'};
  bool valid[TOKEN_COUNT] = {
    [MISSING_VERSION] = true,
    [UNFINISHED_VERSION] = true
  };
  for (size_t n = 0; n <= 1; ++n) {
    MockLexer mock = source(input, n);
    assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
    assert(
      mock.lexer.result_symbol == (n ? MISSING_VERSION : UNFINISHED_VERSION)
    );
    assert(mock.offset == 0);
    assert(!tree_sitter_gosum_external_scanner_scan(
      NULL,
      &mock.lexer,
      (bool[TOKEN_COUNT]){false}
    ));
  }
  for (size_t i = 0; i < TOKEN_COUNT; ++i) valid[i] = true;
  MockLexer mock = source(NULL, 0);
  assert(!tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
}

static void
hash_lookahead_crosses_damage_without_extending_the_algorithm(void) {
  const int32_t input[] = {'h', -1, '1', ':', 'a'};
  const bool valid[TOKEN_COUNT] = {[ALGORITHM] = true, [HASH_TEXT] = true};
  MockLexer mock = source(input, 5);
  assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
  assert(
    mock.lexer.result_symbol == ALGORITHM && mock.end == 1 && mock.offset == 3
  );
  mock = source(input, 3);
  assert(tree_sitter_gosum_external_scanner_scan(NULL, &mock.lexer, valid));
  assert(
    mock.lexer.result_symbol == HASH_TEXT && mock.end == 1 && mock.offset == 3
  );
}

int main(void) {
  hash_lookahead_crosses_damage_without_extending_the_algorithm();
  only_the_expected_missing_fields_are_emitted_at_a_line_boundary();
  split_pair_is_lookahead_only_after_a_decoding_error();
  version_lookahead_preserves_a_terminal_suffix();
  nul_is_part_of_a_field_before_unicode_space();
  return 0;
}
