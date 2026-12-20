(module_path
  !issue) @module

(path_text) @module

(version_text) @string.special

"/go.mod" @string.special.path

(algorithm) @string.special

":" @punctuation.delimiter

[
  (digest)
  (hash_text)
] @string
