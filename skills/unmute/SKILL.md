---
description: Turn cnw's sounds back on after /cnw:mute
disable-model-invocation: true
# omp skips skills marked disabled; its /cnw:* commands come from omp/cnw.ts instead, because omp
# neither runs !`…` nor expands ${CLAUDE_PLUGIN_ROOT}. Claude Code ignores this key.
enabled: false
allowed-tools:
  - Bash("${CLAUDE_PLUGIN_ROOT}/bin/cnw" unmute)
---

Output of `cnw unmute`:

```text
!`"${CLAUDE_PLUGIN_ROOT}/bin/cnw" unmute || true`
```

Show the user this output in one line. Don't run anything else.
