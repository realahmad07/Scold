# Product quality and automatic decisions

## Decision and verification flow

1. The planner interprets the request with conversation, workspace context and recent observations.
2. A bounded action ledger records a fingerprint and outcome for each attempted tool action. Arguments are not stored in the ledger.
3. The planner validates the proposed plan and checks it against the ledger. Duplicate writes, repeated completed writes, uncertain writes and identical failed attempts are rejected. Low-confidence plans are asked to gather evidence before taking action. One repair request can produce a different plan.
4. The runner checkpoints before and after each action. Errors on a potentially mutating action remain uncertain until the current state is inspected.
5. A separate model checks the original goal against the recorded tool results. Satisfied tool checks must cite an exact excerpt and observation index. Desktop completion uses a separate visual check against a fresh preview and accessibility labels.
6. When evidence is insufficient, the runner can replan within bounded recovery limits. It pauses when it cannot establish a reliable outcome.

The ledger detects repeated equivalent arguments. It cannot establish that two differently worded actions have the same external effect. Visual and language judgments can still be wrong, and a cited excerpt must still be interpreted correctly by the verifier.

## Task measurements

Open the agent tools panel to see task completion rate, median and p95 elapsed time, retries and reported cost. Model measurements also show median and p95 request latency. Completed and failed tasks determine the success rate. Paused, planned and delegated entries are excluded from that rate. Desktop tasks have their own measurements.

The task benchmarks section plots up to 50 recent finished tasks in chronological order. Each point shows its duration and outcome when hovered. The chart uses recorded task times and does not compare Scold with another product.

Measurements are bounded to 500 task records and 500 model requests. Model metrics are buffered for up to one second to reduce disk writes and are flushed on normal exit. Cost is shown only when a provider returns a numeric cost. Streaming responses and providers that omit cost may leave it unavailable. A partial reported total is not a billing statement. Elapsed time for resumed tasks includes time since the original checkpoint.

Cost per success includes the reported spend on failed tasks and is shown only when all completed and failed tasks have complete cost data. Requests with retries or missing cost data are treated as incomplete. Model call counts include parallel workers. Older records and requests outside the retained measurement window may lack cost coverage.

## Regression checks

Run the offline checks with

~~~powershell
npm test
npm run regression:tasks
npm run benchmark:tasks
~~~

The offline corpus exercises the planner with scripted model responses and checks plan schemas and decision policy against fixed held-out examples. The benchmark reports local median and p95 time over 30 iterations. It does not measure model reasoning quality or execute desktop actions. The regular CI workflow runs the test suite and the held-out check on pushes and pull requests.

For an explicitly requested live planning evaluation, provide a provider key through the environment and run

~~~powershell
$env:SCOLD_BENCH_PROVIDER = "groq"
$env:SCOLD_BENCH_LIMIT = "4"
npm run benchmark:tasks -- --live
~~~

Set SCOLD_BENCH_KEY privately in the environment before running. SCOLD_BENCH_MODEL and SCOLD_BENCH_BASE are optional. The live run is capped at 12 synthetic prompts and evaluates route and tool selection without executing actions. It can incur provider charges. Results are written to work/task-benchmark.json. Keys are never included in the report. Clear the environment variable when finished.

## Fallback and resource use

Select a fallback provider in Settings and save its key before use. Temporary quota, capacity and network failures can switch to that provider immediately. After two consecutive transient failures, the primary is skipped for 20 seconds before another attempt. Authentication failures and cancellation do not trigger fallback. The fallback receives the same request context and any attached image.

Screenshot observation uses small samples and backs off when the selected window stays stable. It confirms a potential change with a second sample and cancels stale analysis. When the model reports that an app is still processing, Scold watches the selected target locally and captures a fresh preview after a confirmed change instead of waiting out the entire delay. Stop and redirect cancel that wait. The screen samples stay on the PC; sharing the refreshed image follows the usual task permission. Screenshot capture and model inference still require resources. The exact savings depend on the device and workload.

## Restoring work

Checkpoints are written before tool execution and after results. On restart, Act-mode tasks with only completed read-only actions can resume automatically. Other tasks are offered for inspection and resumption in the task manager. A task interrupted during a write must inspect the current state before repeating it. Desktop resumption requires a fresh selected-window preview and sharing approval. Local checkpoints do not run while the PC is off.
