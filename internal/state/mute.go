package state

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// muteIndefinite is the mute file's content when no end time was given.
const muteIndefinite = "on"

func (s Store) mutePath() string { return filepath.Join(s.Dir, "mute") }

// Mute silences scheduled sounds for every session until `until`, or until
// Unmute when until is zero. It replaces any earlier mute.
func (s Store) Mute(until time.Time) error {
	if err := os.MkdirAll(s.Dir, 0o755); err != nil {
		return err
	}
	data := muteIndefinite
	if !until.IsZero() {
		data = until.Format(time.RFC3339)
	}
	return WriteFileAtomic(s.mutePath(), []byte(data+"\n"))
}

// Unmute ends a mute. Unmuting when not muted is not an error.
func (s Store) Unmute() error {
	if err := os.Remove(s.mutePath()); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// Muted reports whether sounds are muted at now, and until when; a zero
// until means until Unmute. An expired or unreadable mute file counts as not
// muted, so a broken file can never silence cnw for good.
func (s Store) Muted(now time.Time) (muted bool, until time.Time) {
	data, err := readFileRetry(s.mutePath())
	if err != nil {
		return false, time.Time{}
	}
	text := strings.TrimSpace(string(data))
	if text == muteIndefinite {
		return true, time.Time{}
	}
	t, err := time.Parse(time.RFC3339, text)
	if err != nil || !now.Before(t) {
		return false, time.Time{}
	}
	return true, t
}
