param([switch]$Live)
$ErrorActionPreference = 'Stop'
if (-not $Live) { throw 'Pass -Live to create disposable Office documents on Windows.' }
if (Get-Process -Name WINWORD,EXCEL,POWERPNT -ErrorAction SilentlyContinue) {
    throw 'Close existing Office applications before this isolated smoke test.'
}
$root = Split-Path -Parent $PSScriptRoot
$folder = Join-Path $root ('work\office-smoke-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
$helper = Join-Path $root 'native\FluffyOffice.exe'

function Invoke-OfficeHelper($Job, [switch]$ExpectFailure) {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $helper
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = [System.Diagnostics.Process]::Start($start)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $process.StandardInput.Write(($Job | ConvertTo-Json -Depth 15 -Compress))
        $process.StandardInput.Close()
        if (-not $process.WaitForExit(45000)) { $process.Kill(); throw 'Office helper timed out.' }
        $output = $stdout.Result
        $errorOutput = $stderr.Result
        if ($ExpectFailure) {
            if ($process.ExitCode -eq 0) { throw 'A stale edit was accepted.' }
            return
        }
        if ($process.ExitCode -ne 0) { throw $errorOutput.Trim() }
        return ($output | ConvertFrom-Json)
    } finally { $process.Dispose() }
}

$results = @()
foreach ($kind in @('word','excel','powerpoint')) {
    $app = $null; $doc = $null
    $watch = [Diagnostics.Stopwatch]::StartNew()
    try {
        $progId = @{ word='Word.Application'; excel='Excel.Application'; powerpoint='PowerPoint.Application' }[$kind]
        $extension = @{ word='docx'; excel='xlsx'; powerpoint='pptx' }[$kind]
        $file = Join-Path $folder ("Synthetic-$kind.$extension")
        $app = New-Object -ComObject $progId
        if ($kind -eq 'word') {
            $app.DisplayAlerts = 0
            $doc = $app.Documents.Add()
            $doc.Content.Text = 'Synthetic seed text'
            $doc.SaveAs2($file, 16)
            $change = @{ type='append_text'; text=' Added text' }
        } elseif ($kind -eq 'excel') {
            $app.DisplayAlerts = $false
            $doc = $app.Workbooks.Add()
            $doc.Worksheets.Item(1).Range('A1').Value2 = 'Synthetic seed text'
            $doc.SaveAs($file, 51)
            $change = @{ type='set_cells'; sheet=[string]$doc.Worksheets.Item(1).Name; cells=@(@{ address='B1'; value='Added text' }) }
        } else {
            $doc = $app.Presentations.Add()
            $slide = $doc.Slides.Add(1, 1)
            $slide.Shapes.Title.TextFrame.TextRange.Text = 'Synthetic seed text'
            $doc.SaveAs($file, 24)
            $change = @{ type='append_slide'; title='Added text'; bullets=@('Synthetic bullet') }
        }
        $locator = [string]$doc.FullName
        $listed = $null
        for ($attempt = 0; $attempt -lt 8 -and -not $listed; $attempt++) {
            $items = @(Invoke-OfficeHelper @{ operation='list' })
            $listed = $items | Where-Object { $_.kind -eq $kind -and $_.locator -eq $locator } | Select-Object -First 1
            if (-not $listed) { Start-Sleep -Milliseconds 750 }
        }
        if (-not $listed) { throw 'The helper could not find the disposable document in the running Office instance.' }
        $target = @{ kind=$kind; locator=$locator }
        $read = Invoke-OfficeHelper ($target + @{ operation='read' })
        if ($read.text -notmatch 'Synthetic seed text') { throw 'Initial read did not match the fixture.' }
        $prepared = Invoke-OfficeHelper ($target + @{ operation='prepare'; change=$change })
        $apply = $target + @{ operation='apply'; change=$change; expected=$prepared.expected }
        $null = Invoke-OfficeHelper $apply
        Invoke-OfficeHelper $apply -ExpectFailure
        $null = Invoke-OfficeHelper ($target + @{ operation='save' })
        $read = Invoke-OfficeHelper ($target + @{ operation='read' })
        if ($read.text -notmatch 'Added text') { throw 'Edited text was not present after save.' }
        $results += [pscustomobject]@{ kind=$kind; passed=$true; ms=$watch.ElapsedMilliseconds }
    } catch {
        $results += [pscustomobject]@{ kind=$kind; passed=$false; ms=$watch.ElapsedMilliseconds; error=$_.Exception.Message }
    } finally {
        if ($doc) {
            try {
                if ($kind -eq 'word') { $doc.Close(0) }
                elseif ($kind -eq 'excel') { $doc.Close($false) }
                else { $doc.Saved = -1; $doc.Close() }
            } catch {}
        }
        if ($app) {
            try {
                $count = if ($kind -eq 'word') { $app.Documents.Count } elseif ($kind -eq 'excel') { $app.Workbooks.Count } else { $app.Presentations.Count }
                if ($count -eq 0) { $app.Quit() }
            } catch {}
        }
        $doc = $null; $app = $null
    }
}
$results | ConvertTo-Json -Depth 5
if ($results.passed -contains $false) { exit 1 }
