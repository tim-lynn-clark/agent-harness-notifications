# agent-harness-notifications

`cnw` plays a distinct sound for each kind of coding-agent attention request (question, plan
approval, permission, MCP input, done, error, usage limit, idle reminder). It ships as a Claude Code
plugin and an omp extension around one Go binary. On macOS it can also show waiting sessions on
screen (edge glow, pointer halo, desk critter, menu bar orb; opt-in with `cnw visual install`).
User-facing behaviour is in `README.md`.

## Where things are

| Path | What |
|---|---|
| `cmd/cnw/` | CLI entry points: `hook`, `notify`, `resolve`, `turn-end`, `play`, `mute`, `unmute`, `init`, `voices`, `kokoro`, `visual`, `doctor` (usage in `main.go`) |
| `internal/` | `event` (hook payload), `classify` (event → category, no I/O), `category` (categories and defaults), `app` (applies events to state; `Claim` decides whether a scheduled sound plays), `state` (session state, event log), `config` (TOML), `audio` (players), `label` + `announce` (spoken project names, chimes), `kokoro` (opt-in Kokoro engine install, name synthesis, loudness levelling), `wav` (16-bit mono WAV), `jump` (finds and focuses a session's terminal), `visual` (snapshot, embedded JXA host: `host.js` (windows, glow, halo, orb, critter dispatcher) and `critters.js` (the six critters), joined into one script; LaunchAgent) |
| `hooks/hooks.json` | Claude Code hooks; every handler runs `bin/cnw hook` async |
| `skills/<command>/SKILL.md` | `/cnw:doctor`, `play`, `mute`, `unmute`, `init`, `voices`, `kokoro`, `visual` in Claude Code; omp's are registered in `omp/cnw.ts` (spec §8.5) |
| `omp/cnw.ts` | omp extension; drives `cnw notify/resolve/turn-end` and registers the `/cnw:*` commands (declared in `package.json`) |
| `bin/cnw` | POSIX sh launcher that picks `bin/<os>-<arch>/cnw` |
| `sounds/<voice>/*.wav` | Bundled default clips, one directory per Kokoro voice (`kokoro_voice` picks one), one clip per category |
| `docs/specs/` | Design specs: the source of truth for behaviour; update them with behaviour changes |
| `docs/plans/` | Historical implementation plans; they predate the rename and still use the old name, so don't edit them |
| `.github/workflows/` | `release.yml` publishes a version tag to `release`; `smoke.yml` runs the Linux and Windows end-to-end check plus the macOS visual host check (`visual-macos`), and `gitleaks.yml` scans the full history for secrets, both on every push and pull request |
| `.githooks/pre-commit` | Runs `gitleaks` on staged changes; enable with `git config core.hooksPath .githooks` |
| `scripts/checkwav/` | Asserts a recorded clip is audible and levelled; the smoke workflow runs it on a spoken name |
| `scripts/hostscript/` | Prints the joined visual host script (`host.js` + `critters.js`) for CI's `osacompile` |
| `scripts/toolpins/` | Test that fails when `mise.toml` disagrees with the Go and gitleaks versions CI installs |

## Build and test

```bash
mise install            # Go, gitleaks and uv at the versions pinned in mise.toml
go test ./...
./scripts/build.sh      # cross-compiles all 5 targets into bin/<os>-<arch>/ (CGO_ENABLED=0)
claude plugin validate .
```

- The build is pure Go with no cgo; keep it that way. Kokoro runs as a downloaded external program
  for this reason.
- `bin/*/` is gitignored on `main`; never commit binaries there.
- `cnw doctor` is the end-to-end check for a local setup.
- `mise.toml` pins local tools only. CI installs Go from the `toolchain` line in `go.mod` (`go 1.25.0`
  stays the minimum language version) and gitleaks from the SHA-256 pin in `gitleaks.yml`. To bump
  either, change `mise.toml` too; `scripts/toolpins` fails `go test ./...` when they disagree.
  ffmpeg (for `scripts/make-sounds.sh`) isn't in `mise.toml`; install it from the system package
  manager.
- Secrets: `.githooks/pre-commit` and `.github/workflows/gitleaks.yml` both run gitleaks (pinned to
  8.30.1 by SHA-256 in the workflow). Never bypass the hook with `--no-verify` for a real finding;
  for a false positive, add a `.gitleaks.toml` allowlist rather than disabling the check.

## Releases and installs

- `.claude-plugin/marketplace.json` lists two plugins: `cnw` installs from the `release` branch on
  GitHub; `cnw-dev` installs from the local checkout and needs `./scripts/build.sh`. Installing
  both plays every sound twice.
- To release:
  1. Bump `version` in **both** `.claude-plugin/plugin.json` and `package.json`.
  2. Merge.
  3. Push an annotated tag, `git tag -m vX.Y.Z vX.Y.Z && git push origin vX.Y.Z`; the maintainer's
     git config rejects tags without a message.

  `.github/workflows/release.yml` then tests, builds, and runs `scripts/publish-release.sh`, which
  refuses a tag that doesn't match both manifests and adds one commit to `release`. Never push to
  `release` by hand.
- The repository is public (since 2026-10-31). `main` is protected, admins included: changes land
  through a pull request whose `scan`, `smoke (ubuntu-24.04)` and `smoke (windows-2022)` checks
  pass. GitHub secret scanning, push protection and private vulnerability reporting are on.

## Default clips: licence rule

- `sounds/<voice>/*.wav` are generated by `scripts/make-sounds.sh`, which needs `uv` and `ffmpeg`:
  - It runs Kokoro-82M (Apache-2.0 weights) for each voice in `VOICES` in `scripts/make-sounds.py`
    and writes `sounds/<voice>/`; a full run deletes every
    non-hidden entry in `sounds/` it didn't produce, files included.
  - It trims silence, limits peaks, and levels every clip to −18 LUFS, true peak ≤ −1 dBFS, 16-bit
    mono 22.05 kHz.
  - Phrases are in `scripts/make-sounds.py`; dependencies are pinned in `scripts/make-sounds.py.lock`.
- **Never commit audio recorded with macOS `say` or any other Apple voice.** Apple's licence forbids
  redistributing it. Matilda clips shipped in v0.2.0–v0.3.0, so on 2026-10-31 the GitHub repository
  was deleted and recreated with a single root commit (v0.4.3); older commits and tags are gone.
- Spoken project names are different: they're recorded at runtime on the user's machine, so nothing
  is redistributed. `say` records them by default (macOS, voice Matilda (Premium)). After the opt-in
  `cnw kokoro install`, the sherpa-onnx engine records them in the configured `kokoro_voice`. Its
  pinned versions and SHA-256s are in `internal/kokoro/assets.go`.
  - Keep the engine on sherpa-onnx 1.x: 2.x dropped espeak-ng and silently skips words missing from
    the lexicon, which is most project names.
  - The engine binary includes espeak-ng (GPL-3.0). It is downloaded from upstream, never bundled
    or committed here.
  - Design: `docs/specs/2026-10-29-kokoro-names-design.md`,
    `docs/specs/2026-10-29-voice-selection-design.md`.

## Open questions (as of 2026-11-02)

- **Platforms.** `.github/workflows/smoke.yml` covers Linux and Windows on every push and pull
  request: build, Kokoro install, a recorded name checked by `scripts/checkwav`, and on Linux
  playback through a null ALSA device. Confirmed by ear: WSL 2 (Ubuntu 24.04, WSLg, `paplay`),
  clips plus Kokoro names. Still unproven: audible sound on bare-metal Linux, Linux arm64 and
  native Windows, the `powershell.exe` WSL interop fallback, and the install on locked-down
  Windows (AppLocker, WDAC).
- **Visual signal.** macOS only. Verified end to end by hand on 2026-11-02 on Apple silicon with
  one display (hooks, omp signals, every rung, orb, jump, quit, upgrade heal); `visual-macos` in
  `smoke.yml` runs the host headlessly on every push. Unknown: Intel Macs, several displays,
  legibility of the critter's sign on Retina displays. Not implemented: Windows and Linux visuals
  (`cnw visual` prints `only macOS is supported so far`); a Windows version is planned in
  `docs/plans/2026-11-02-windows-visual-handoff.md`.
