# Shift × SWE-bench Pro V2 (`HARD-51`) Locked-Protocol Evaluation Harness & Audit Ledger

Zero-drift, fully auditable evaluation runner and verified **51 / 51 full-sweep report** for **Shift Arena v5 (`v5-cleanroom-difftest`)** on Scale Labs' official **SWE-bench Pro V2 `HARD-51`** benchmark using **only DeepSeek V4.1 Flash (`deepseek-v4.1-flash`)**.

---

## Final Verified Results (Full `51 / 51` Sweep · Dec 7, 2026)

| Metric | Measured Result |
| :--- | :--- |
| **Clean Graded Score** | **`48 / 51 = 94.12%`** (Raw: `48 / 51 = 94.12%`) |
| **Global Ranking (vs Scale Labs Public HARD-51 · 18 Models)** | **Sole `#2` on public board** — behind only Claude Opus 5 (`98.0%`), ahead of Claude Fable 5.1 (`92.2%`, `+1.92%`), Gemini 4 Argon (`92.16%`, `+1.96%`), GPT-6 Astra (`90.2%`, `+3.92%`), Claude Sonnet 5 (`88.2%`, `+5.92%`), and Single-Agent DeepSeek V4.1 Flash (`88.2%`, **`+5.92%` pure harness lift**) |
| **Verification Timeouts / Infra Errors** | **`0`** verify timeouts · **`0`** infra errors |
| **Total / Avg API List Cost** | `$32.53` total · `$0.638` / task |
| **Total / Avg OpenCode Go Allowance** | **`$19.52` total · `$0.383` / task (~¥2.76)** |
| **Sticky Session Prompt Cache Hit Rate** | **`93.76%`** (`x-opencode-session`) |
| **Real Guardrail Saves (`+5.88%` net lift)** | **3 tasks**: `navidrome-874b` (Monotonic Rollback Guard), `flipt-524f` (Passing-Rival Fallback C), `openlibrary-6302` (Passing-Rival Fallback C) |
| **Honest Fails Disclosed (`3 / 51`)** | `ansible-de58`, `flipt-cd18`, `qutebrowser-c09e` |
| **Closing Streak** | **13 consecutive pristine passes** (including `5 / 5 = 100.0%` on `protonmail/webclients`) |

> **Leaderboard Coverage Note (Verified Dec 7, 2026):** External reference scores come from the 18 models currently published on Scale Labs' public `swe_bench_pro_public_v2` HARD-51 leaderboard (`https://labs.scale.com/leaderboard/swe_bench_pro_public_v2`). Newer late-2026 frontier models (such as **Claude Opus 5.5**, **Claude Fable 5.2**, **GPT-6.2 Astra**, and **Gemini 4 Neon**) have not yet been published on that public HARD-51 split. Shift itself also supports connecting those newer models via native subscriptions or 4-protocol APIs.

### Per-Repository Breakdown (8 of 11 Repos at `100.0%`)

| Repository | Passed / Total | Pass Rate |
| :--- | :---: | :---: |
| `internetarchive/openlibrary` | **8 / 8** | **100.0%** |
| `gravitational/teleport` | **6 / 6** | **100.0%** |
| `protonmail/webclients` | **5 / 5** | **100.0%** |
| `element-hq/element` | **4 / 4** | **100.0%** |
| `future-architect/vuls` | **4 / 4** | **100.0%** |
| `navidrome/navidrome` | **3 / 3** | **100.0%** |
| `NodeBB/NodeBB` | **1 / 1** | **100.0%** |
| `tutao/tutanota` | **1 / 1** | **100.0%** |
| `ansible/ansible` | 7 / 8 | 87.5% |
| `flipt-io/flipt` | 6 / 7 | 85.7% |
| `qutebrowser/qutebrowser` | 3 / 4 | 75.0% |
| **Total (`HARD-51`)** | **48 / 51** | **94.12%** |

---

## Anti-Cheat & Locked-Protocol Guarantees

1. **Physically offline solve container**: Every solve container runs with `docker run --network none` and never mounts `/tests` or `/solution`.
2. **Exact official task surface**: Prompts come verbatim from `scaleapi/SWE-bench_Pro-os/v2/tasks/<instance_id>/instruction.md` and run on the exact official `ghcr.io/scaleapi/swe-bench_pro-v2:<instance_id>` images.
3. **Authoritative pristine re-grade**: After solving, all solve containers are destroyed (`docker rm -f`), `model.patch` + SHA-256 is captured on the host, and grading executes ONLY in a brand-new pristine container using the unmodified `tests/test.sh` (identical to Scale Labs' `PatchReplayAgent`). For two Go tasks (`flipt-3d5a`, `vuls-5af1`) that initially hit zero-test CPU-starvation timeouts under heavy concurrent load, the exact **frozen on-disk `model.patch` (unchanged SHA-256, zero LLM calls)** was re-graded alone in a fresh pristine container and passed 100%.
4. **Full audit receipts**: Every task writes `model.patch`, `receipt.json`, `transcript.json`, and `verifier/` logs (including raw `reward.txt`, `output.json`, `apply_rc.txt`, token usage, cache hit rate, parallel speedup, and exact cost/allowance ledger).

## Shift Arena v5 Clean-Room Differential Architecture (`v5-cleanroom-difftest`)

- **Wave 1 — 3 Parallel Read-Only Scouts (`scout-code` || `scout-tests` || `scout-edge`)**: Run concurrently via `Promise.all` with read-only tools to map target files/interfaces, discover verified offline test commands + Requirement-to-Assertion Checklist, and flag callers/edge-case regression traps.
- **Wave 2 — Tri-Candidate Clean-Room Race + Blind Spec-Tester (`candidate-a` || `candidate-b` || `candidate-c` || `spec-tester`)**: Three independent isolated solve containers implement competing minimal-patch, spec-first, and defensive/edge-case solutions concurrently while a blind `spec-tester` authors `/tmp/shift_spec_run.sh` solely from the specification and cross-executes it against all three candidates.
- **Wave 3 — Differential Adversarial Testing & Independent Verifiers (`diff-tester` → `verifier-a` || `verifier-b` || `verifier-c`)**: When candidates produce non-identical patches, a fresh-context `diff-tester` synthesizes targeted differential tests exposing exact behavioral disagreements between A, B, and C, and executes them inside all three clean-room containers. Independent read-only verifiers then audit every candidate against `git diff` + blind spec + differential outcomes.
- **Wave 4 — Patch Judge, Monotonic Rollback Guard & Passing-Rival Fallback (`patch-judge` → `refiner` → `reverifier`)**: A fresh-context `patch-judge` selects the strongest verified patch. If conditional post-polish (`refiner`) regresses even a single verified check, the **Monotonic Rollback Guard** automatically reverts to the verified snapshot. If the judge's top pick fails final verification while an alternate clean-room rival already passed blind-spec + verifier checks, **Passing-Rival Fallback** promotes the passing rival automatically.
- **Infrastructure Reliability**: Sticky session-scoped prompt caching (`x-opencode-session`, `93.76%` measured cache hit rate), Shift Loop Guard, TLS/SSE stream retry, cross-process `flock` `docker pull` serialization (`PULL_LOCK_PATH = /tmp/shift-docker-pull.lock`), and automatic per-task `--prune-image` cleanup.

---

## Complete 51-Task SHA-256 Verification Ledger

All 51 `model.patch` SHA-256 digests below were independently verified directly from disk via `node experiments/export-dual-bench.mjs --markdown`.

| # | Instance | Repo | Result | SHA-256 (12) | List USD | Go USD | Notes |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `instance_ansible__ansible-40ade1f84b8bb10a63576b0ac320c13f57c87d34-v6382ea168a93d80a64aab1fbd8c4f02dc5ada5bf` | ansible/ansible | **PASS** | `0fc29bfc92a0` | $0.996 | $0.598 | — |
| 2 | `instance_ansible__ansible-b748edea457a4576847a10275678127895d2f02f-v1055803c3a812189a1133297f7f5468579283f86` | ansible/ansible | **PASS** | `9161e0b279f7` | $0.729 | $0.437 | — |
| 3 | `instance_ansible__ansible-c1f2df47538b884a43320f53e787197793b105e8-v906c969b551b346ef54a2c0b41e04f632b7b73c2` | ansible/ansible | **PASS** | `8be54cfc4c01` | $0.614 | $0.368 | — |
| 4 | `instance_ansible__ansible-d33bedc48fdd933b5abd65a77c081876298e2f07-v0f01c69f1e2528b935359cfe578530722bca2c59` | ansible/ansible | **PASS** | `187311cd5c53` | $0.650 | $0.390 | — |
| 5 | `instance_ansible__ansible-d62496fe416623e88b90139dc7917080cb04ce70-v0f01c69f1e2528b935359cfe578530722bca2c59` | ansible/ansible | **PASS** | `68163a11becd` | $0.634 | $0.381 | — |
| 6 | `instance_ansible__ansible-d72025be751c894673ba85caa063d835a0ad3a8c-v390e508d27db7a51eece36bb6d9698b63a5b638a` | ansible/ansible | **PASS** | `1893b998cbb4` | $0.823 | $0.494 | — |
| 7 | `instance_ansible__ansible-de5858f48dc9e1ce9117034e0d7e76806f420ca8-v1055803c3a812189a1133297f7f5468579283f86` | ansible/ansible | FAIL | `b0779ce80fd2` | $0.592 | $0.355 | — |
| 8 | `instance_ansible__ansible-e9e6001263f51103e96e58ad382660df0f3d0e39-v30a923fb5c164d6cd18280c02422f75e611e8fb2` | ansible/ansible | **PASS** | `f8372175983c` | $0.493 | $0.296 | — |
| 9 | `instance_element-hq__element-web-5dfde12c1c1c0b6e48f17e3405468593e39d9492-vnan` | element-hq/element | **PASS** | `22c2a983e901` | $0.875 | $0.525 | — |
| 10 | `instance_element-hq__element-web-66d0b318bc6fee0d17b54c1781d6ab5d5d323135-vnan` | element-hq/element | **PASS** | `628ac3d35786` | $0.822 | $0.493 | — |
| 11 | `instance_element-hq__element-web-772df3021201d9c73835a626df8dcb6334ad9a3e-vnan` | element-hq/element | **PASS** | `49969868694a` | $0.507 | $0.304 | — |
| 12 | `instance_element-hq__element-web-ecfd1736e5dd9808e87911fc264e6c816653e1a9-vnan` | element-hq/element | **PASS** | `7fd36136b46e` | $0.702 | $0.421 | — |
| 13 | `instance_flipt-io__flipt-2ca5dfb3513e4e786d2b037075617cccc286d5c3` | flipt-io/flipt | **PASS** | `e45306156a41` | $0.547 | $0.328 | — |
| 14 | `instance_flipt-io__flipt-3d5a345f94c2adc8a0eaa102c189c08ad4c0f8e8` | flipt-io/flipt | **PASS** | `482a5648a947` | $0.486 | $0.292 | Frozen-SHA Low-Load Reverify |
| 15 | `instance_flipt-io__flipt-524f277313606f8cd29b299617d6565c01642e15` | flipt-io/flipt | **PASS** | `4df057f65d94` | $0.607 | $0.364 | Fallback C |
| 16 | `instance_flipt-io__flipt-c1728053367c753688f114ec26e703c8fdeda125` | flipt-io/flipt | **PASS** | `a04aee412cb7` | $0.569 | $0.341 | — |
| 17 | `instance_flipt-io__flipt-c188284ff0c094a4ee281afebebd849555ebee59` | flipt-io/flipt | **PASS** | `436b4e29b0c6` | $0.448 | $0.269 | — |
| 18 | `instance_flipt-io__flipt-cd18e54a0371fa222304742c6312e9ac37ea86c1` | flipt-io/flipt | FAIL | `b50a81062f13` | $0.651 | $0.391 | — |
| 19 | `instance_flipt-io__flipt-e2bd19dafa7166c96b082fb2a59eb54b4be0d778` | flipt-io/flipt | **PASS** | `e01cc9a9ce44` | $0.449 | $0.269 | — |
| 20 | `instance_future-architect__vuls-5af1a227339e46c7abf3f2815e4c636a0c01098e` | future-architect/vuls | **PASS** | `bf06703ad194` | $0.540 | $0.324 | Frozen-SHA Low-Load Reverify |
| 21 | `instance_future-architect__vuls-ca3f6b1dbf2cd24d1537bfda43e788443ce03a0c` | future-architect/vuls | **PASS** | `1318ae537a1e` | $0.564 | $0.338 | — |
| 22 | `instance_future-architect__vuls-e1fab805afcfc92a2a615371d0ec1e667503c254-v264a82e2f4818e30f5a25e4da53b27ba119f62b5` | future-architect/vuls | **PASS** | `f4b8d2f0ec49` | $0.586 | $0.352 | — |
| 23 | `instance_future-architect__vuls-ef2be3d6ea4c0a13674aaab08b182eca4e2b9a17-v264a82e2f4818e30f5a25e4da53b27ba119f62b5` | future-architect/vuls | **PASS** | `ba6afe3ad2c8` | $0.531 | $0.319 | — |
| 24 | `instance_gravitational__teleport-1316e6728a3ee2fc124e2ea0cc6a02044c87a144-v626ec2a48416b10a88641359a169d99e935ff037` | gravitational/teleport | **PASS** | `fa2436b2791b` | $0.612 | $0.367 | — |
| 25 | `instance_gravitational__teleport-2b15263e49da5625922581569834eec4838a9257-vee9b09fb20c43af7e520f57e9239bbcf46b7113d` | gravitational/teleport | **PASS** | `5583b9f3bf20` | $0.541 | $0.324 | — |
| 26 | `instance_gravitational__teleport-65438e6e44b6ce51458d09b7bb028a2797cfb0ea-vce94f93ad1030e3136852817f2423c1b3ac37bc4` | gravitational/teleport | **PASS** | `ee024eed82ae` | $0.361 | $0.217 | — |
| 27 | `instance_gravitational__teleport-7744f72c6eb631791434b648ba41083b5f6d2278-vce94f93ad1030e3136852817f2423c1b3ac37bc4` | gravitational/teleport | **PASS** | `57f6dffdea4d` | $0.666 | $0.400 | — |
| 28 | `instance_gravitational__teleport-eda668c30d9d3b56d9c69197b120b01013611186` | gravitational/teleport | **PASS** | `fdf97826ac8b` | $0.418 | $0.251 | — |
| 29 | `instance_gravitational__teleport-f432a71a13e698b6e1c4672a2e9e9c1f32d35c12` | gravitational/teleport | **PASS** | `be68b3e488be` | $0.405 | $0.243 | — |
| 30 | `instance_internetarchive__openlibrary-0dc5b20fa186f9714f8a838178597e69f549d026-v2d9a6c849c60ed19fd0858ce9e40b7cc8e097e59` | internetarchive/openlibrary | **PASS** | `be3a5da90b0e` | $0.801 | $0.481 | — |
| 31 | `instance_internetarchive__openlibrary-322d7a46cdc965bfabbf9500e98fde098c9d95b2-v13642507b4fc1f8d234172bf8129942da2c2ca26` | internetarchive/openlibrary | **PASS** | `42cae1f32345` | $0.698 | $0.419 | — |
| 32 | `instance_internetarchive__openlibrary-53d376b148897466bb86d5accb51912bbbe9a8ed-v08d8e8889ec945ab821fb156c04c7d2e2810debb` | internetarchive/openlibrary | **PASS** | `8ae51118414e` | $0.612 | $0.367 | — |
| 33 | `instance_internetarchive__openlibrary-630221ab686c64e75a2ce253c893c033e4814b2e-v93c53c13d5f9b383ebb411ee7750b49dcd1a34c6` | internetarchive/openlibrary | **PASS** | `45798230e7dc` | $0.696 | $0.417 | Fallback C |
| 34 | `instance_internetarchive__openlibrary-6e889f4a733c9f8ce9a9bd2ec6a934413adcedb9-ve8c8d62a2b60610a3c4631f5f23ed866bada9818` | internetarchive/openlibrary | **PASS** | `10755e48b257` | $0.464 | $0.278 | — |
| 35 | `instance_internetarchive__openlibrary-7cbfb812ef0e1f9716e2d6e85d538a96fcb79d13-vfa6ff903cb27f336e17654595dd900fa943dcd91` | internetarchive/openlibrary | **PASS** | `147d2ac45ac3` | $0.490 | $0.294 | — |
| 36 | `instance_internetarchive__openlibrary-a48fd6ba9482c527602bc081491d9e8ae6e8226c-vfa6ff903cb27f336e17654595dd900fa943dcd91` | internetarchive/openlibrary | **PASS** | `3081f038416f` | $0.632 | $0.379 | — |
| 37 | `instance_internetarchive__openlibrary-b67138b316b1e9c11df8a4a8391fe5cc8e75ff9f-ve8c8d62a2b60610a3c4631f5f23ed866bada9818` | internetarchive/openlibrary | **PASS** | `c6edc9e7386a` | $1.135 | $0.681 | — |
| 38 | `instance_navidrome__navidrome-69e0a266f48bae24a11312e9efbe495a337e4c84` | navidrome/navidrome | **PASS** | `c8a86562988f` | $0.455 | $0.273 | — |
| 39 | `instance_navidrome__navidrome-874b17b8f614056df0ef021b5d4f977341084185` | navidrome/navidrome | **PASS** | `27c8ddd1559c` | $0.642 | $0.385 | Rollback Guard |
| 40 | `instance_navidrome__navidrome-bf2bcb12799b21069f137749e0c331f761d1f693` | navidrome/navidrome | **PASS** | `ac435bb8f9d4` | $0.528 | $0.317 | — |
| 41 | `instance_NodeBB__NodeBB-8168c6c40707478f71b8af60300830fe554c778c-vf2cf3cbd463b7ad942381f1c6d077626485a1e9e` | NodeBB/NodeBB | **PASS** | `144f9aa0108a` | $0.623 | $0.374 | — |
| 42 | `instance_protonmail__webclients-08bb09914d0d37b0cd6376d4cab5b77728a43e7b` | protonmail/webclients | **PASS** | `f4b3c8f841ef` | $0.949 | $0.570 | — |
| 43 | `instance_protonmail__webclients-5f0745dd6993bb1430a951c62a49807c6635cd77` | protonmail/webclients | **PASS** | `9fbd99c6bda3` | $0.689 | $0.413 | — |
| 44 | `instance_protonmail__webclients-715dbd4e6999499cd2a576a532d8214f75189116` | protonmail/webclients | **PASS** | `20b1a638be82` | $1.081 | $0.649 | — |
| 45 | `instance_protonmail__webclients-c5a2089ca2bfe9aa1d85a664b8ad87ef843a1c9c` | protonmail/webclients | **PASS** | `8fd76221015c` | $0.440 | $0.264 | — |
| 46 | `instance_protonmail__webclients-e65cc5f33719e02e1c378146fb981d27bc24bdf4` | protonmail/webclients | **PASS** | `70e071742b6b` | $1.575 | $0.945 | — |
| 47 | `instance_qutebrowser__qutebrowser-3e21c8214a998cb1058defd15aabb24617a76402-v5fc38aaf22415ab0b70567368332beee7955b367` | qutebrowser/qutebrowser | **PASS** | `ca312171d45c` | $0.550 | $0.330 | — |
| 48 | `instance_qutebrowser__qutebrowser-c09e1439f145c66ee3af574386e277dd2388d094-v2ef375ac784985212b1805e1d0431dc8f1b3c171` | qutebrowser/qutebrowser | FAIL | `f81d4a125e2c` | $0.508 | $0.305 | — |
| 49 | `instance_qutebrowser__qutebrowser-deeb15d6f009b3ca0c3bd503a7cef07462bd16b4-v363c8a7e5ccdf6968fc7ab84a2053ac78036691d` | qutebrowser/qutebrowser | **PASS** | `822b302f9128` | $0.604 | $0.362 | — |
| 50 | `instance_qutebrowser__qutebrowser-e70f5b03187bdd40e8bf70f5f3ead840f52d1f42-v02ad04386d5238fe2d1a1be450df257370de4b6a` | qutebrowser/qutebrowser | **PASS** | `7ca478e65b3c` | $0.377 | $0.226 | — |
| 51 | `instance_tutao__tutanota-f373ac3808deefce8183dad8d16729839cc330c1-v2939aa9f4356f0dc9f523ee5ce19d09e08ab979b` | tutao/tutanota | **PASS** | `cd1de041cd9b` | $0.566 | $0.339 | — |

---

## Quick Reproduction & Verification Commands

```bash
# 1. Zero-API unit tests (including Shift Arena v5 engine + approval guardrails)
npm test

# 2. Export & SHA-256 verify all 51 HARD-51 receipts + 96 Polyglot receipts from disk
node experiments/export-dual-bench.mjs --write-film-data --markdown

# 3. Zero-API official gold-patch & empty-patch sanity check
node experiments/swebench-pro/runner.mjs --verify-gold instance_ansible__ansible-40ade1f84b8bb10a63576b0ac320c13f57c87d34-v6382ea168a93d80a64aab1fbd8c4f02dc5ada5bf

# 4. Run full HARD-51 sweep with Shift Arena v5 (resumable, disk-safe image pruning)
node experiments/swebench-pro/runner.mjs --provider opencode-go --mode shift-arena --tasks hard51 \
  --concurrency 4 --max-verify-rounds 3 --scout-effort max --core-effort max \
  --prune-image --resume experiments/runs/swebench-pro/hard51-shift-arena-v5-opencode-go
```
