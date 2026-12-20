#include "tree_sitter/parser.h"
#include "tokens.h"

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_space(int32_t c) {
  return set_contains(
    white_space,
    sizeof(white_space) / sizeof(*white_space),
    c
  );
}

static bool line_end(const TSLexer *lexer) {
  return lexer->eof(lexer) || lexer->lookahead == '\n';
}

static bool field_end(const TSLexer *lexer) {
  return lexer->eof(lexer) || is_space(lexer->lookahead);
}

static bool consume_pair(TSLexer *lexer) {
  const int32_t first = lexer->lookahead;
  advance(lexer);
  if (
    first < 0xd800 ||
    first > 0xdbff ||
    lexer->lookahead < 0xdc00 ||
    lexer->lookahead > 0xdfff
  )
    return false;
  advance(lexer);
  return true;
}

static enum Token scan_part(TSLexer *lexer, const bool *valid) {
  const bool version = valid[VERSION_TEXT] || valid[GO_MOD];
  const bool head = valid[ALGORITHM] || valid[HASH_TEXT];
  bool first = true;
  bool damaged = false;
  for (;;) {
    const int32_t c = lexer->lookahead;
    if (field_end(lexer)) {
      lexer->mark_end(lexer);
      if (!damaged && valid[WHOLE_FIELD]) return WHOLE_FIELD;
      break;
    }
    if (c == -1 || (c >= 0xd800 && c <= 0xdfff)) {
      lexer->mark_end(lexer);
      const bool invalid = !consume_pair(lexer);
      if (!first && invalid != damaged) break;
      damaged = invalid;
    } else if (damaged || (!first && head && c == ':')) {
      lexer->mark_end(lexer);
      break;
    } else if (version && c == '/') {
      lexer->mark_end(lexer);
      const char *suffix = "/go.mod";
      while (*suffix && lexer->lookahead == *suffix) {
        advance(lexer);
        ++suffix;
      }
      if (!*suffix && field_end(lexer)) {
        if (first) lexer->mark_end(lexer);
        return first ? GO_MOD : VERSION_TEXT;
      }
    } else {
      advance(lexer);
    }
    first = false;
  }
  if (damaged) return INVALID_ENCODING;
  if (version) return VERSION_TEXT;
  if (head) {
    if (!valid[ALGORITHM]) return HASH_TEXT;
    if (!valid[HASH_TEXT]) return ALGORITHM;
    while (!field_end(lexer) && lexer->lookahead != ':') advance(lexer);
    return lexer->lookahead == ':' ? ALGORITHM : HASH_TEXT;
  }
  if (valid[FIELD_TEXT]) return FIELD_TEXT;
  if (valid[DIGEST]) return DIGEST;
  return TOKEN_COUNT;
}

static enum Token scan_token(TSLexer *lexer, const bool *valid) {
  if (line_end(lexer)) {
    if (valid[MISSING_VERSION])
      return lexer->eof(lexer) ? UNFINISHED_VERSION : MISSING_VERSION;
    if (valid[MISSING_HASH])
      return lexer->eof(lexer) ? UNFINISHED_HASH : MISSING_HASH;
    return TOKEN_COUNT;
  }
  if (is_space(lexer->lookahead)) {
    do {
      advance(lexer);
    } while (lexer->lookahead != '\n' && is_space(lexer->lookahead));
    lexer->mark_end(lexer);
    return valid[TRAILING] && line_end(lexer) ? TRAILING : SPACE;
  }
  if (valid[COLON] && lexer->lookahead == ':') {
    advance(lexer);
    lexer->mark_end(lexer);
    return COLON;
  }
  return scan_part(lexer, valid);
}

void *tree_sitter_gosum_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_gosum_external_scanner_destroy(void *payload) {
  (void)payload;
}

unsigned
tree_sitter_gosum_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_gosum_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_gosum_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  (void)payload;
  if (valid[ERROR_SENTINEL]) return false;
  const enum Token token = scan_token(lexer, valid);
  if (token == TOKEN_COUNT || !valid[token]) return false;
  if (lexer->lookahead >= 128) advance(lexer);
  lexer->result_symbol = token;
  return true;
}
