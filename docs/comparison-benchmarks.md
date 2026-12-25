# Matched Office comparisons

The corpus provides identical synthetic inputs for Scold and other desktop agents. It contains up to 80 cases each for Word, Excel and PowerPoint. Tasks vary between replacing and appending text, setting text or numeric cells, and appending a slide. These are controlled Office tasks and do not represent arbitrary desktop work.

Create a corpus in a new directory from the project root.

~~~powershell
npm run benchmark:corpus -- create --dir=work/office-corpus --count=80
npm run benchmark:corpus -- init --dir=work/office-corpus --run=scold --product=Scold --version=0.3.0 --machine=pc1
npm run benchmark:corpus -- init --dir=work/office-corpus --run=other --product=OtherAgent --version=VERSION --machine=pc1
~~~

Each task in `manifest.json` references an input under `inputs/` using its ID and extension. Give each agent the same prompt and input, and ask it to save the result under that run's `outputs/` directory as `<id>.<extension>`. Keep the inputs unchanged. Use the same machine, Office version, starting state, permissions and time limits for each comparison.

In each run's `run.json`, record each task's `status` as `completed`, `failed`, `paused` or `not-run`. Record `firstActionMs` from request start to the first observable action, `elapsedMs` from request start to the reported finish, and `interventions` as the number of human interventions. Record failures and timeouts as failures. These timings are operator measurements and should be collected consistently.

Verify and compare the saved outputs.

~~~powershell
npm run benchmark:corpus -- verify --dir=work/office-corpus --run=scold
npm run benchmark:corpus -- verify --dir=work/office-corpus --run=other
npm run compare:corpus -- work/office-corpus/runs/scold/verification.json work/office-corpus/runs/other/verification.json
~~~

Verification reads the saved Office packages and checks the requested edit and selected original content. Comparison uses only cases attempted in every supplied report and reports the total corpus size. Latencies include verified completions with recorded timings. Examine completion and intervention counts alongside latency. Keep separate reports for each PC and product version. The protocol does not automatically operate competitors or measure their internal decisions.

The separate `benchmark:office` command exercises Scold's Office helper directly on disposable documents. It measures tool execution without model planning and cannot by itself establish a competitor win.

## Run Scold's Office helper on the matched corpus

With Word, Excel and PowerPoint closed, initialize a dedicated run and explicitly start the Windows helper runner from an STA PowerShell session.

~~~powershell
npm run benchmark:corpus -- init --dir=work/office-corpus --run=scold-helper '--product=Scold Office helper' --version=0.3.0 --machine=pc1
.\scripts\run-scold-office-corpus.ps1 -Live -Corpus work\office-corpus -Run scold-helper -Limit 6
npm run benchmark:corpus -- verify --dir=work/office-corpus --run=scold-helper
~~~

Run the script again to continue unattempted cases. It copies inputs into the run's output directory, checkpoints each task and stops on an error. Inspect paused or failed cases and existing outputs before manually resolving them. The runner never overwrites an existing output. Office may display windows. Avoid using Office during the run.

The runner records elapsed time from before copying and opening each document through the save acknowledgement, excluding application startup. Its first-action metric is the first edit acknowledgement, which excludes mouse movement. It invokes Scold's native helper with known changes, so these timings exclude natural-language planning and general desktop interaction. Compare these figures only with measurements using the same boundaries. The separate `--suite=office` option for `benchmark:decisions` evaluates 12 selected-document prompts without executing edits. Live planning requires a configured provider and sends synthetic prompts to it.
