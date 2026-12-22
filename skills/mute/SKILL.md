---
description: "Silence cnw's sounds (visual signals stay on): /cnw:mute [DURATION], e.g. 45 (minutes), 45m or 2h; no duration mutes until /cnw:unmute"
argument-hint: "[DURATION]"
disable-model-invocation: true
# omp skips skills marked disabled; its /cnw:* commands come from omp/cnw.ts instead, because omp
# neither runs !`…` nor expands ${CLAUDE_PLUGIN_ROOT}. Claude Code ignores this key.
enabled: false
allowed-tools:
  - Bash("${CLAUDE_PLUGIN_ROOT}/bin/cnw" mute)
  - Bash("${CLAUDE_PLUGIN_ROOT}/bin/cnw" mute *)
---

Output of `cnw mute $ARGUMENTS`:

```text
!`"${CLAUDE_PLUGIN_ROOT}/bin/cnw" mute $ARGUMENTS || true`
```

Show the user this output in one line. If it is a usage error, explain that DURATION is a whole
number of minutes such as `45`, or a number with a unit such as `45m`, `2h` or `1h30m`. Don't run anything else.
