package main

import (
	"fmt"
	"os"
	"strconv"
	"time"

	"github.com/tim-lynn-clark/agent-harness-notifications/internal/state"
)

// runMute silences every scheduled sound, for DURATION (a Go duration such as
// 30m or 1h30m, or a whole number of minutes) or until `cnw unmute`. Visual
// signals and `cnw play` are unaffected.
func runMute(args []string) int {
	until, err := parseMuteArgs(args, time.Now())
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		fmt.Fprintln(os.Stderr, "usage: cnw mute [DURATION]   e.g. cnw mute 45 (minutes), cnw mute 45m, cnw mute 2h")
		return 2
	}
	st, err := openStore()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	if err := st.Mute(until); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	fmt.Println(muteStatus(st, time.Now()))
	return 0
}

func runUnmute(args []string) int {
	if len(args) != 0 {
		fmt.Fprintln(os.Stderr, "usage: cnw unmute")
		return 2
	}
	st, err := openStore()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	if err := st.Unmute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	fmt.Println(muteStatus(st, time.Now()))
	return 0
}

// parseMuteArgs returns the mute's end time: zero for no argument (until
// unmuted), else now plus a positive duration. A bare whole number is minutes.
func parseMuteArgs(args []string, now time.Time) (time.Time, error) {
	switch len(args) {
	case 0:
		return time.Time{}, nil
	case 1:
		if n, err := strconv.Atoi(args[0]); err == nil {
			if n <= 0 {
				return time.Time{}, fmt.Errorf("invalid duration %q", args[0])
			}
			return now.Add(time.Duration(n) * time.Minute), nil
		}
		d, err := time.ParseDuration(args[0])
		if err != nil || d <= 0 {
			return time.Time{}, fmt.Errorf("invalid duration %q", args[0])
		}
		return now.Add(d), nil
	default:
		return time.Time{}, fmt.Errorf("too many arguments")
	}
}

// muteStatus describes the mute state in one line.
func muteStatus(st state.Store, now time.Time) string {
	muted, until := st.Muted(now)
	switch {
	case !muted:
		return "sounds on"
	case until.IsZero():
		return "sounds muted until `cnw unmute`"
	default:
		return fmt.Sprintf("sounds muted until %s (%s left; `cnw unmute` ends it now)",
			until.Format("15:04"), until.Sub(now).Round(time.Minute))
	}
}
