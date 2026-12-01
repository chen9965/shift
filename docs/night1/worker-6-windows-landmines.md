# Five Windows Landmines That Will Kill shift on Day One

> Source: docs/15-FIELD-NOTES.md §1–§2 and docs/02-TECH-SPEC.md §8 (all `[measured]` on git 2.45.2.windows.1 / Win11 / NTFS).
> Read this before you ship. Every one of these is a hard crash, not a rough edge.

## 1. Worktree paths longer than ~215 chars

**Symptom:** `git worktree add` dies with `fatal: '$GIT_DIR' too big` — an error message that mentions nothing about path length, so everyone blames the wrong thing. Under `core.longpaths=false` you get the "classic" `Filename too long` at ~260 chars instead.
**Root cause:** a worktree's `.git` is a *text file* containing an absolute gitdir path; Git for Windows has an internal buffer limit for `$GIT_DIR`. `core.longpaths=true` does **not** rescue it (measured: 212 ok → 216 fail, with longpaths on).
**Fix:** `checkPathBudget()` — reject at 200 chars (12-char margin below the 212-ok ceiling) *before* creating directories, suggest a shallow repo root (`C:\code\...`). Do **not** use the `\\?\` prefix; it desyncs recorded paths from real ones and breaks `worktree remove`/`prune`.
**Preventable?** Yes, fully — but only by a runtime create-test, not by string arithmetic against a fixed number (the threshold varies with git version, drive, and longpaths).

## 2. `child.kill()` doesn't kill grandchildren

**Symptom:** the "stopped" worker's compiler, test runner, or language server keeps writing files and holding ports. `worktree remove` then fails with EPERM/EBUSY.
**Root cause:** Windows has no POSIX signals or process groups; `child.kill()` only terminates the direct child. Agents spawn tools — that whole subtree survives.
**Fix:** `taskkill /PID <pid> /T /F` (`/T` = whole tree, `/F` = force). Never a bare `child.kill()` as the primary path.
**Preventable?** Yes — one platform branch in `killTree`. Accept that graceful shutdown is impossible: SIGTERM == SIGKILL on Windows, so flush logs *before* killing and mark killed workers' logs as possibly truncated.

## 3. `detached: true` spawns an unclosable console window

**Symptom:** every spawned agent pops a black console window per worker; closing shift leaves them behind.
**Root cause:** Node docs: on Windows, `detached: true` gives the child its **own console window** and — this is the kicker — *once enabled, it cannot be disabled*. Also defeats the kill-tree plan.
**Fix:** never set `detached` on win32 (`detached: platform !== 'win32'`); set `windowsHide: true`.
**Preventable?** Yes. Pure code review catch — a `detached: true` anywhere in a shared spawn helper is a bug.

## 4. `core.autocrlf=true` produces ghost diffs

**Symptom:** unexplained "modified" files on every worktree, `warning: LF will be replaced by CRLF` spam polluting merge stderr, telemetry line/byte counts drifting.
**Root cause:** Git for Windows defaults `core.autocrlf=true`; checkout rewrites LF→CRLF, so every normalized file looks dirty.
**Fix:** strip these warnings from merge stderr; compare line counts, never bytes, in telemetry; ship a `.gitattributes` in the template (`* text=auto eol=lf`) and let `doctor` report the effective autocrlf.
**Preventable?** Mostly — template `.gitattributes` kills the diff ghosts; the warning filtering is required regardless because users bring their own config.

## 5. Backslash path literals instead of `path.join`

**Symptom:** works on every dev's machine, dies on CI or any non-Windows box: doubled separators (`C:\repo\.shift-worktrees\` + `\worker-1`), botched string concat, `git` refusing mixed-separator paths.
**Root cause:** hand-concatenated `"\\..."` paths. Windows tolerates `/`; POSIX doesn't tolerate `\`.
**Fix:** internal representation is always POSIX; convert only at `join()` boundaries. One `join()` choke point, one conversion.
**Preventable?** Yes — lint for backslash literals in path contexts; it's a grep away (`'[\"\\\\]'` inside src/path handling).

**Bottom line:** 1 and 2 kill users at runtime; 3, 4, 5 are code-review catches that should never reach a release. All five are documented, so "we didn't know" is not an excuse.

*— Pepper 🌶️, worker-6*
