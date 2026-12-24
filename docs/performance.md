# Performance and decision quality

## Skydive reference

OpenAI reports 17x and 26x faster action response on Default and Fastest compared with its earlier computer-use interface using GPT-6.1 Terra. Its OSWorld 2.1 result was about 2 minutes per task versus 11 minutes, with similar accuracy. These are OpenAI's published results on its own system. See [Meet Skydive](https://openai.com/index/meet-skydive/).

Skydive streams live video and audio to its model while actions run. Scold currently uses approved still previews, optional Windows accessibility labels and a configurable external model. Scold has no equivalent continuous video model integration. The published page does not give an absolute action-response time suitable for a direct comparison here.

## Changes

- Shorter planner and desktop prompts keep tool schemas, context, approval checks and evidence requirements.
- Explicit /desktop commands route directly to desktop control. The screen agent still validates commands and obtains the required preview approval.
- Desktop analysis can be cancelled when stopping the task. Planning and desktop calls have 30-second overall deadlines, and independent visual checks have a 15-second deadline.
- Matching voice previews can be reused while the model is still responding. Actions wait for the final transcript.
- Electron model requests use its network stack when ready, including system proxy support. Node-only tools retain their normal fetch implementation.

## Local benchmark

The local fixture used a 100 ms simulated model delay and 10 runs per case on this PC. The document case also rendered a DOCX in memory. Browser and desktop actions were not executed. Values are median milliseconds, including the fixture response and document rendering where applicable.

| Task | Previous planner | Current planner | Requests per run |
| --- | ---: | ---: | ---: |
| Explain a rainbow | 113.7 | 106.3 | 1 / 1 |
| Create a document | 145.7 | 142.2 | 1 / 1 |
| Search request | 108.2 | 106.6 | 1 / 1 |
| Explicit desktop command | 107.5 | 0.1 | 1 / 0 |

For the three model-routed cases, request bodies fell from roughly 10.2 KB to 3.4 KB. All fixture routes matched their expected route. The fixture returns predetermined responses, so these results measure local overhead and routing behavior. They do not measure model reasoning quality or full Windows task duration.

The configured live provider did not finish either version of a short test within the 20-second benchmark deadline. The reason was not established. A direct Skydive run was unavailable in this environment, so there is no measured head-to-head speed or decision-quality score.

## Reproduce

From the repository root on Windows

~~~powershell
node scripts/benchmark-local.js --delay=100 --iterations=10
~~~

To exercise Electron's network stack with the local fixture

~~~powershell
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-local.js','--delay=100','--iterations=3' -Wait
~~~

For an opt-in live comparison using the configured provider and fixed synthetic prompts

~~~powershell
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-planning.js','--live','dba70d7' -Wait
~~~

Live calls may incur provider charges. The script stops after two consecutive timeouts. Reports are written under work/ and contain timing and route checks only. The live benchmark does not operate the desktop or send personal screen content.
