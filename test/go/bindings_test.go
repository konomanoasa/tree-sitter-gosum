package tree_sitter_gosum_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-gosum/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestParsesGoChecksumEntry(t *testing.T) {
	source := []byte("example.com/m v1.0.0 h1:abc\n")
	language := sitter.NewLanguage(grammar.Language())
	parser := sitter.NewParser()
	defer parser.Close()
	if err := parser.SetLanguage(language); err != nil {
		t.Fatal(err)
	}
	tree := parser.Parse(source, nil)
	if tree == nil {
		t.Fatal("parser returned no tree")
	}
	defer tree.Close()
	root := tree.RootNode()
	if root.Kind() != "go_sum" || root.HasError() || root.Utf8Text(source) != string(source) {
		t.Fatalf("expected a complete go_sum, got %s", root.ToSexp())
	}
}
