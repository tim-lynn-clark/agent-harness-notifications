package main

import (
	"testing"
	"time"

	"github.com/tim-lynn-clark/agent-harness-notifications/internal/state"
)

func TestParseMuteArgs(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	if until, err := parseMuteArgs(nil, now); err != nil || !until.IsZero() {
		t.Fatalf("no args = %v, %v; want zero (until unmuted)", until, err)
	}
	if until, err := parseMuteArgs([]string{"1h30m"}, now); err != nil || !until.Equal(now.Add(90*time.Minute)) {
		t.Fatalf("1h30m = %v, %v", until, err)
	}
	if until, err := parseMuteArgs([]string{"60"}, now); err != nil || !until.Equal(now.Add(time.Hour)) {
		t.Fatalf("bare 60 = %v, %v; want 60 minutes", until, err)
	}
	for _, bad := range [][]string{{"soon"}, {"0s"}, {"-5m"}, {"0"}, {"-5"}, {"1.5"}, {"5m", "extra"}} {
		if _, err := parseMuteArgs(bad, now); err == nil {
			t.Errorf("%q: want an error", bad)
		}
	}
}

func TestMuteCommands(t *testing.T) {
	st := signalEnv(t)
	if code := runMute([]string{"30m"}); code != 0 {
		t.Fatalf("mute exit %d", code)
	}
	if muted, until := st.Muted(time.Now()); !muted || until.IsZero() {
		t.Fatalf("after mute 30m: muted=%v until=%v", muted, until)
	}
	if code := runUnmute(nil); code != 0 {
		t.Fatalf("unmute exit %d", code)
	}
	if muted, _ := st.Muted(time.Now()); muted {
		t.Fatal("still muted after unmute")
	}
	if code := runMute([]string{"later"}); code != 2 {
		t.Fatalf("bad duration exit %d, want 2", code)
	}
	if code := runUnmute([]string{"x"}); code != 2 {
		t.Fatalf("unmute with args exit %d, want 2", code)
	}
}

// A muted fire still claims the prompt and marks the session waiting, so the
// visual signal shows it and unmuting doesn't replay it.
func TestFireWhileMutedPlaysNothingButClaims(t *testing.T) {
	st := signalEnv(t)
	if _, err := st.Update("s", func(s *state.Session) { s.Pending = &state.Pending{Seq: 1, Category: "question"} }); err != nil {
		t.Fatal(err)
	}
	if err := st.Mute(time.Time{}); err != nil {
		t.Fatal(err)
	}
	runFire([]string{"--session", "s", "--seq", "1", "--category", "question", "--delay", "0"})
	recs := readLog(t, st.Dir)
	if len(recs) != 1 || recs[0].Event != "fire" || recs[0].Outcome != "muted" {
		t.Fatalf("log = %+v, want one fire/muted", recs)
	}
	if p := pendingOf(t, st, "s"); p != nil {
		t.Fatalf("muted fire must still claim the prompt, got %+v", p)
	}
	s, err := st.Load("s")
	if err != nil || s.Attention == nil || s.Attention.Category != "question" {
		t.Fatalf("muted fire must mark the session waiting: %+v, %v", s.Attention, err)
	}
}
