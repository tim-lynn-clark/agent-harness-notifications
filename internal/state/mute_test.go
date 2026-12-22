package state

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestMute(t *testing.T) {
	s := Store{Dir: filepath.Join(t.TempDir(), "state")} // Mute creates Dir
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)

	if muted, _ := s.Muted(now); muted {
		t.Fatal("muted before any Mute")
	}
	if err := s.Unmute(); err != nil {
		t.Fatalf("Unmute when not muted: %v", err)
	}

	if err := s.Mute(time.Time{}); err != nil {
		t.Fatal(err)
	}
	if muted, until := s.Muted(now.Add(1000 * time.Hour)); !muted || !until.IsZero() {
		t.Fatalf("indefinite mute: muted=%v until=%v", muted, until)
	}

	end := now.Add(45 * time.Minute)
	if err := s.Mute(end); err != nil {
		t.Fatal(err)
	}
	if muted, until := s.Muted(now); !muted || !until.Equal(end) {
		t.Fatalf("timed mute: muted=%v until=%v, want until %v", muted, until, end)
	}
	if muted, _ := s.Muted(end); muted {
		t.Fatal("still muted at the end time")
	}

	if err := s.Mute(time.Time{}); err != nil {
		t.Fatal(err)
	}
	if err := s.Unmute(); err != nil {
		t.Fatal(err)
	}
	if muted, _ := s.Muted(now); muted {
		t.Fatal("muted after Unmute")
	}
}

func TestMuteCorruptFileIsNotMuted(t *testing.T) {
	s := Store{Dir: t.TempDir()}
	if err := os.WriteFile(s.mutePath(), []byte("garbage"), 0o644); err != nil {
		t.Fatal(err)
	}
	if muted, _ := s.Muted(time.Now()); muted {
		t.Fatal("a corrupt mute file must not mute")
	}
}
