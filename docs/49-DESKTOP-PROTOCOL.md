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
