param(
    [switch]$Live,
    [Parameter(Mandatory=$true)][string]$Corpus,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-zA-Z0-9_-]{1,48}$')][string]$Run,
    [ValidateRange(1,240)][int]$Limit = 3
)
$ErrorActionPreference = 'Stop'
if (-not $Live) { throw 'Pass -Live to run the Scold Office helper on synthetic files.' }
if (Get-Process -Name WINWORD,EXCEL,POWERPNT -ErrorAction SilentlyContinue) {
    throw 'Close existing Office applications before starting this isolated benchmark.'
}
$root = Split-Path -Parent $PSScriptRoot
$corpusPath = (Resolve-Path -LiteralPath $Corpus).Path
$runDir = Join-Path (Join-Path $corpusPath 'runs') $Run
$runFile = Join-Path $runDir 'run.json'
$manifest = Get-Content -LiteralPath (Join-Path $corpusPath 'manifest.json') -Raw | ConvertFrom-Json
$record = Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1 -or $manifest.corpusVersion -ne 'office-v1' -or $record.schemaVersion -ne 1) {
    throw 'Use a version 1 Office comparison corpus and initialized run.'
}
if ($record.product -ne 'Scold Office helper') { throw 'Initialize this run with product Scold Office helper.' }
$record | Add-Member -NotePropertyName timingSource -NotePropertyValue 'Scold Office helper instrumentation' -Force
$helper = Join-Path $root 'native\FluffyOffice.exe'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Save-RunRecord {
    $temporary = $runFile + '.tmp'
    [IO.File]::WriteAllText($temporary, ($record | ConvertTo-Json -Depth 12), $utf8)
    Move-Item -LiteralPath $temporary -Destination $runFile -Force
}
function Invoke-ScoldOffice($Job) {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $helper
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($start)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $process.StandardInput.Write(($Job | ConvertTo-Json -Depth 12 -Compress))
        $process.StandardInput.Close()
        if (-not $process.WaitForExit(45000)) { $process.Kill(); throw 'Office helper timed out.' }
        if ($process.ExitCode -ne 0) { throw $stderr.Result.Trim() }
        return ($stdout.Result | ConvertFrom-Json)
    } finally { $process.Dispose() }
}
$selected = @($manifest.cases | Where-Object {
    $id = $_.id
    @($record.tasks | Where-Object { $_.id -eq $id -and $_.status -eq 'not-run' }).Count -eq 1
} | Select-Object -First $Limit)
$finished = 0
foreach ($kind in @('word','excel','powerpoint')) {
    $items = @($selected | Where-Object { $_.kind -eq $kind })
    if (-not $items.Count) { continue }
    $app = $null
    try {
        $progId = @{ word='Word.Application'; excel='Excel.Application'; powerpoint='PowerPoint.Application' }[$kind]
        $app = New-Object -ComObject $progId
        foreach ($item in $items) {
            $doc = $null
            $task = $record.tasks | Where-Object { $_.id -eq $item.id } | Select-Object -First 1
            $watch = [Diagnostics.Stopwatch]::StartNew()
            try {
                $openCount = if ($kind -eq 'word') { $app.Documents.Count } elseif ($kind -eq 'excel') { $app.Workbooks.Count } else { $app.Presentations.Count }
                if ($openCount -ne 0) { throw 'Another Office document is open. Stop and inspect it before continuing.' }
                $extension = @{ word='docx'; excel='xlsx'; powerpoint='pptx' }[$kind]
                if ($item.id -notmatch ('^' + $kind + '-[0-9]{3}$') -or $item.ext -ne $extension) { throw 'Unexpected corpus case.' }
                $source = Join-Path (Join-Path $corpusPath 'inputs') ($item.id + '.' + $extension)
                $output = Join-Path (Join-Path $runDir 'outputs') ($item.id + '.' + $extension)
                if (Test-Path -LiteralPath $output) { throw 'An output already exists. Inspect it before resuming.' }
                $task.status = 'paused'; Save-RunRecord
                [IO.File]::Copy($source, $output, $false)
                if ($kind -eq 'word') { $doc = $app.Documents.Open($output) }
                elseif ($kind -eq 'excel') { $doc = $app.Workbooks.Open($output, 0, $false) }
                else { $doc = $app.Presentations.Open($output, 0, 0, 0) }
                $target = @{ kind=$kind; locator=[string]$doc.FullName }
                if ($kind -eq 'word') {
                    $change = if ($item.operation -eq 'append') { @{type='append_text';text=(' ' + $item.expected)} }
                        else { @{type='replace_text';find='Status: Pending';replacement=$item.expected} }
                } elseif ($kind -eq 'excel') {
                    $value = if ($item.cell -eq 'C2') { [int]$item.expected } else { [string]$item.expected }
                    $change = @{type='set_cells';sheet=[string]$doc.Worksheets.Item(1).Name;cells=@(@{address=$item.cell;value=$value})}
                } else { $change = @{type='append_slide';title=$item.expected;bullets=@($item.bullet)} }
                $prepared = Invoke-ScoldOffice ($target + @{operation='prepare';change=$change})
                $null = Invoke-ScoldOffice ($target + @{operation='apply';change=$change;expected=$prepared.expected})
                $task.firstActionMs = $watch.ElapsedMilliseconds
                $null = Invoke-ScoldOffice ($target + @{operation='save'})
                $task.elapsedMs = $watch.ElapsedMilliseconds
                $task.status = 'completed'; $task.interventions = 0
                $finished++; Save-RunRecord
                Write-Output ("Saved $($item.id) ($finished/$($selected.Count))")
            } catch {
                $task.status = 'failed'; $task.elapsedMs = $watch.ElapsedMilliseconds
                Save-RunRecord
                throw
            } finally {
                if ($doc) {
                    try {
                        if ($kind -eq 'word') { $doc.Close(0) }
                        elseif ($kind -eq 'excel') { $doc.Close($false) }
                        else { $doc.Saved = -1; $doc.Close() }
                    } catch {}
                    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($doc) } catch {}
                    $doc = $null
                }
            }
        }
    } finally {
        if ($app) {
            try {
                $count = if ($kind -eq 'word') { $app.Documents.Count } elseif ($kind -eq 'excel') { $app.Workbooks.Count } else { $app.Presentations.Count }
                if ($count -eq 0) { $app.Quit() }
            } catch {}
            try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($app) } catch {}
            $app = $null
        }
        [GC]::Collect(); [GC]::WaitForPendingFinalizers(); [GC]::Collect()
    }
}
Write-Output "Completed $finished cases. Run the corpus verifier for independent saved-output checks."
