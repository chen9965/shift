# Shift local desktop protocol v1

The Electron main process loads the CommonJS backend bundle `dist/shift-service.cjs` (packaged as `resources/backend/shift-service.cjs`). Call `await startShift({ dataDir, webRoot, selectDirectory, selectTranscript, secrets })`. Both optional picker callbacks return an absolute path or null. The optional secrets object has synchronous `encrypt(text): Buffer` and `decrypt(bytes): string`, backed by Electron safeStorage. A successful start returns `{origin, launchUrl, close()}`. Load launchUrl in the window. Serve Vite's built `desktop/dist` from webRoot. Electron and the service require Node 24 or newer.

Renderer calls are same-origin. Exchange the URL fragment `#bootstrap=<token>` with `POST /api/bootstrap {token}` once, then remove the fragment. Responses are `{data: value}` or `{error:{code,message}}`. All POST bodies are JSON. Times are Unix milliseconds. IDs are strings. Unknown numbers are null or absent.

| Request | Data |
| --- | --- |
| GET /api/state | `{sessions:Session[], connections:Connection[], skills:Skill[]}` |
| GET or POST /api/view-state/:key | Read `{key,value,revision}`. Write `{value,expectedRevision}`. An absent record is revision zero with a null value. A conflicting edit returns HTTP 409, and resending the same stored value is idempotent. |
| POST /api/workspaces/pick | `{path:string|null}`; an approved location for selecting a workspace |
| POST /api/sessions | Send `{connectionId,model?,workspacePath?,skillId?,mode?}`. Returns Session. Modes are `ask` (default), `plan` (read only) and `isolated` (requires clean Git repo). Workspace can be absent. |
| GET /api/sessions/:id | `{session:Session,events:Event[]}` |
| POST /api/sessions/:id/workspace | Send `{path}` returned by picker to attach a directory between turns. Returns Session. |
| POST /api/sessions/:id/messages | Send `{text,requestId,interrupt?,connectionId?,model?}`. Retry with the same UUID and original selection. An accepted message binds the connection and model to this turn. An explicit adjustment with `interrupt:true` waits for the previous runner and tools to stop. Returns `{turnId}`. |
| POST /api/sessions/:id/cancel | `{cancelled:boolean}` |
| POST /api/sessions/:id/approvals/:approvalId | Send `{allow:boolean}`. Returns `{accepted:boolean}`. |
| GET /api/sessions/:id/artifacts/:seq | Resolve a native successful file-write receipt to `{path,relativePath,matchesReceipt}`. The sequence is the tool.result event. The path uses the approved directory at the time of the write. |
| GET /api/sessions/:id/diff | `{isGit,files:[{path,status,from?}],patch,truncated,baseline,comparisonRef}`. The baseline identifies the exact patch. comparisonRef is a pinned commit or null when following HEAD. |
| POST /api/sessions/:id/review-base | In a non-isolated Git session, including an imported one, send `{ref}` with a branch, tag, commit, or null to follow HEAD. Returns the resulting diff. A selected name resolves once to a commit. Choosing another directory resets the comparison. |
| POST /api/sessions/:id/apply | Isolated mode only. Send `{baseline}`. Returns `{applied:boolean}`. |
| POST /api/connections | Add API profile `{kind:"openai-compatible",label,baseUrl,model,apiKey?,envName?}`, or local official runner profile `{kind:"codex"|"claude"|"antigravity",label,model?}`. Returns Connection. |
| GET /api/connections/:id/models | Return `{connectionId,models:[{id,label}],defaultModel,allowCustomModel,source}`. This reads the selected connection's official directory or configured API endpoint without starting an inference turn. |
| POST /api/import | Native picker selects an existing original Codex/Claude JSONL transcript. Returns Session or null. |
| POST /api/sessions/:id/review | Send `{path,baseline}` for a listed Git file. Returns an event. |

Session fields are `id,title,connectionId,model,workspacePath,skillId,mode,status,updatedAt`. The selected model, workspace and skill can be null. On the same connection an omitted message model retains the session choice. On a new connection the configured model or client default applies. An explicit null requests that connection's default. Status values are `idle,running,awaiting_approval,completed,cancelled,failed,interrupted`. A returned Connection has `id,label,kind,model,billing,available,detail`. Runner availability describes discovery. Authentication and quota errors come from the runner when used. A Skill has `id,name,author,source,description`.

Connect `/ws?sessionId=<id>&after=<lastSeq>`. Server sends one Event per frame, first replay then live. Reconnect with the highest consumed seq and deduplicate by seq. An Event has `{seq,sessionId,turnId,kind,at,data}`. Events are append-only. A session snapshot includes historical events for initial rendering.

| kind | data |
| --- | --- |
| user.message | `{text,connectionId?,model?}`. New native turns record the requested model and connection. |
| model | `{model,provider,requestedModel?}`. The runner acknowledges the selection or the endpoint reports the effective model. |
| assistant.delta, assistant.message | `{text}`. Deltas stream until the canonical completed block arrives. |
| status | `{status,message?}` |
| tool.start | `{id,name,detail?}` |
| tool.result | `{id,name,output,ok}` |
| approval.request | `{id,name,detail}` |
| approval.resolved | `{id,allow}` |
| plan.updated | `{items:[{text,status:"pending"|"in_progress"|"completed"}]}` |
| usage | `{inputTokens?,outputTokens?,tokensPerSecond?,source}`; use only supplied values |
| review | `{path,baseline}` |

External transcripts have connectionId `external` and use the same event shapes. They are read-only. For sources without a rate or plan, leave that metric empty. Conversation history, exact errors and recovered interruptions remain readable when providers are offline.

Desktop navigation, drafts and reading positions live in the service data directory, independent of the random listening port. The `view` value contains `activeSessionId,stageMode,theme,sidebarCollapsed`. A `draft:new` or `draft:<sessionId>` value is unsent text. A `position:<sessionId>` value is a scroll offset in pixels. Null clears a value. Opening saved state never submits a message to a provider.

The keys `selection:new` and `selection:<sessionId>` store the unsent choice as `{connectionId,model}`. Saving this preference does not change any running turn. The catalogue exposes Google's full model and effort variants. A custom API that omits a model-list endpoint and has a configured model returns that model with source `连接配置`. A connection or authentication error remains an error.

## Parallel activity and connection details

`GET /api/activity` returns `{revision,sessionCount,nodes,edges}`. Each node has `id,sessionId,title,provider,model,status,tool,plan,tokensPerSecond,speedSource,updatedAt,workspacePath,skillId`. Plan is null or `{completed,total}`. An edge is `{from,to,kind,at}` from an observed runner event. Independent sessions can be active simultaneously. Subscribe to `/ws?scope=activity&after=<revision>`; a frame `{kind:"activity.changed",seq}` invalidates the snapshot. Refetch with a short debounce. Clicking an actor opens its session. Imported Codex and Claude logs follow new records while their file is available.

For Codex subagents, a successful dispatch records the relationship. A child with no reported lifecycle has `status: "unknown"`. Child plan updates, native tool activity and measured output rates belong to that child's thread. Only the root turn completion ends the Shift task.

`GET /api/connections/:id/status` inspects the official client without model inference. It returns `account,plan,authenticated,windows,source,observedAt`; unknown values are null. Each quota window contains `name,usedPercent,resetsAt,durationMinutes`. Optional `profileDir` when creating Codex/Claude profiles selects an existing config directory returned by the picker. `openai-responses` is also accepted as an API connection kind. A user-configured Gemini OpenAI-compatible endpoint uses the model name and API key chosen by the user.

For Google Antigravity, `agy usage --json` reports grouped subscription windows. Shift converts the reported remaining fraction to percent used and keeps reset times in Unix milliseconds. Windows with undisclosed balances are omitted. On a quota lookup failure, `quotaError` accompanies the live ACP connection details.

## GitHub skill market

All routes below use the same local authentication and response envelope. Discovery never assigns a skill or starts a model turn. Cached results have an observation time. `refresh=1` refreshes the public upstream view.

| Request | Result |
| --- | --- |
| GET /api/market/sources?page=1 | Public GitHub repositories with the `agent-skills` topic ordered by upstream stars. Returns `{sources:[{repository,description,stars,source}],page,hasNext,observedAt,source}`. |
| GET /api/market/search?q=... | Searches the public skills.sh catalogue via its official SDK. Returns `{skills:[{repository,name,installs,source}],observedAt,source}`. Install counts belong to skills.sh. |
| POST /api/market/pick-local | Opens the native directory picker for a local CLI skill or collection. Cancel returns null. A selection returns `{origin:"local",repository,label,source,revision:null,skills,observedAt}`. This never attaches a workspace to a chat. |
| GET /api/market/local-sources | Lists previously selected local collections as `{repository,label,source}` records. The opaque repository ID is accepted by the same repository/detail/install routes as GitHub. |
| GET /api/market/repository?repository=owner/repo | Resolves a live Git revision and returns `{repository,revision,skills:[{name,description,path,ambiguous}],source,observedAt}`. Also accepts an explicit full `revision`. |
| GET /api/market/detail?repository=owner/repo&name=... | Returns the manifest's name, description, author, instructions, resource names, upstream source, license and licenseSource when available, pinned revision, ID and local state. Pass a received revision to preserve that exact view. |
| POST /api/market/install | Send `{repository,name,revision}` from the detail view. The selected upstream directory is copied locally. Returns a versioned skill descriptor. Repeating an installation is idempotent. |
| GET /api/market/installed | Installed descriptors containing `id,name,description,author,source,license,version,repository,state,installedAt`. |
| POST /api/market/state | Set `{id,state:"enabled"\|"disabled"\|"removed"}`. Only enabled skills appear in `/api/state.skills` for new assignments. Existing sessions retain their immutable local copies. |
| GET /api/market/report?id=... | Returns the employee, taskCount, completed, failed, acceptedPatches, tasksWithAcceptedPatches and owned tasks. A task enters the record on its first submitted turn. Patch counts come from recorded user adoption, and each task opens by session ID. |

New sessions assign installed skills using the same `skillId` as the bundled methods. The selected manifest reaches the runner. Codex and API connections can read packaged UTF-8 references via `read_skill_resource` without mounting a user workspace. Claude Code and Antigravity receive the text references linked by the manifest within a 48 KiB reference budget. The prompt identifies linked references that exceed the available space.

For a local source, detail snapshots the selected skill and returns a SHA-256 content revision. Install always refers to that revision even if the author edits the original files in between. The GitHub detail's `authorSource` distinguishes a manifest author from the repository owner. A local skill without author metadata leaves the author empty. Local source paths stay on the device.
