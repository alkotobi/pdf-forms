package aichat

import "testing"

func TestChatTitleTrimsAndLimits(t *testing.T) {
	got := chatTitle("  hello   world  ")
	if got != "hello world" {
		t.Fatalf("title = %q", got)
	}
	long := make([]rune, 80)
	for i := range long {
		long[i] = 'a'
	}
	got = chatTitle(string(long))
	if len([]rune(got)) != 61 { // 60 + ellipsis
		t.Fatalf("long title len = %d, want 61", len([]rune(got)))
	}
}
