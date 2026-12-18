package controlapi

import "testing"

func TestNameScore(t *testing.T) {
	if nameScore("Email", "email") != 1 {
		t.Fatal("exact casefold should score 1")
	}
	if nameScore("First Name", "first_name") < 0.95 {
		t.Fatal("normalized match should be high")
	}
	if nameScore("phone", "email") > 0.3 {
		t.Fatal("unrelated should be low")
	}
}

func TestNormalizeName(t *testing.T) {
	if normalizeName("  First-Name  ") != "first_name" {
		t.Fatalf("got %q", normalizeName("  First-Name  "))
	}
}
