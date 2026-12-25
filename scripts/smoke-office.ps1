param([switch]$Live, [ValidateRange(0,9999)][int]$CaseIndex = 0, [switch]$RemoveFixtures)
$ErrorActionPreference = 'Stop'
if (-not $Live) { throw 'Pass -Live to create disposable Office documents on Windows.' }
if (Get-Process -Name WINWORD,EXCEL,POWERPNT -ErrorAction SilentlyContinue) {
    throw 'Close existing Office applications before this isolated smoke test.'
}
$root = Split-Path -Parent $PSScriptRoot
$folder = Join-Path $root ('work\office-smoke-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
$helper = Join-Path $root 'native\FluffyOffice.exe'
Add-Type -AssemblyName System.IO.Compression

function Read-OfficePackagePart($Archive, $Name) {
    $entry = $Archive.GetEntry($Name)
    if (-not $entry) { throw "Saved Office file is missing $Name." }
    $reader = New-Object System.IO.StreamReader($entry.Open())
    try { return [xml]$reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Confirm-OfficeFixtureFile($File, $Kind, $Expected) {
    # Read the saved OOXML directly, independently of Scold's Office helper.
    $stream = [System.IO.File]::Open($File, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
    $archive = $null
    try {
        $archive = New-Object System.IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Read, $true)
        if ($Kind -eq 'word') {
            $xml = Read-OfficePackagePart $archive 'word/document.xml'
            $text = ($xml.SelectNodes("//*[local-name()='t']") | ForEach-Object { $_.InnerText }) -join ''
        } elseif ($Kind -eq 'excel') {
            $sheet = Read-OfficePackagePart $archive 'xl/worksheets/sheet1.xml'
            $cell = $sheet.SelectSingleNode("//*[local-name()='c' and @r='B1']")
            if (-not $cell) { throw 'Saved spreadsheet has no B1 cell.' }
            if ($cell.GetAttribute('t') -eq 's') {
                $strings = Read-OfficePackagePart $archive 'xl/sharedStrings.xml'
                $index = [int]$cell.SelectSingleNode("*[local-name()='v']").InnerText
                $item = $strings.SelectNodes("//*[local-name()='si']").Item($index)
                if (-not $item) { throw 'Saved spreadsheet has an invalid string reference.' }
                $text = ($item.SelectNodes(".//*[local-name()='t']") | ForEach-Object { $_.InnerText }) -join ''
            } else {
                $text = ($cell.SelectNodes(".//*[local-name()='t' or local-name()='v']") | ForEach-Object { $_.InnerText }) -join ''
            }
        } else {
            $slide = Read-OfficePackagePart $archive 'ppt/slides/slide2.xml'
            $text = ($slide.SelectNodes("//*[local-name()='t']") | ForEach-Object { $_.InnerText }) -join ''
        }
        if (-not $text.Contains($Expected)) { throw 'The saved Office package does not contain the expected edit.' }
    } finally {
        if ($archive) { $archive.Dispose() }
        $stream.Dispose()
    }
}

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
    $app = $null; $doc = $null; $slide = $null
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $marker = if ($CaseIndex -eq 0) { 'Added text' } else { "Added text $CaseIndex" }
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
            $change = if ($CaseIndex % 2 -eq 1) {
                @{ type='replace_text'; find='Synthetic seed text'; replacement=$marker }
            } else { @{ type='append_text'; text=(' ' + $marker) } }
        } elseif ($kind -eq 'excel') {
            $app.DisplayAlerts = $false
            $doc = $app.Workbooks.Add()
            $doc.Worksheets.Item(1).Range('A1').Value2 = 'Synthetic seed text'
            $doc.SaveAs($file, 51)
            $change = @{ type='set_cells'; sheet=[string]$doc.Worksheets.Item(1).Name; cells=@(@{ address='B1'; value=$marker }) }
        } else {
            $doc = $app.Presentations.Add()
            $slide = $doc.Slides.Add(1, 1)
            $slide.Shapes.Title.TextFrame.TextRange.Text = 'Synthetic seed text'
            $doc.SaveAs($file, 24)
            $change = @{ type='append_slide'; title=$marker; bullets=@("Synthetic bullet $CaseIndex") }
        }
        $setupMs = $watch.ElapsedMilliseconds
        $taskWatch = [Diagnostics.Stopwatch]::StartNew()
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
        $firstActionMs = $taskWatch.ElapsedMilliseconds
        Invoke-OfficeHelper $apply -ExpectFailure
        $null = Invoke-OfficeHelper ($target + @{ operation='save' })
        $read = Invoke-OfficeHelper ($target + @{ operation='read' })
        if (-not $read.text.Contains($marker)) { throw 'Edited text was not present after save.' }
        Confirm-OfficeFixtureFile $file $kind $marker
        $results += [pscustomobject]@{ kind=$kind; caseIndex=$CaseIndex; passed=$true; setupMs=$setupMs; firstActionMs=$firstActionMs;
            taskMs=$taskWatch.ElapsedMilliseconds; ms=$watch.ElapsedMilliseconds; savedPackageVerified=$true }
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
        foreach ($owned in @($slide, $doc, $app)) {
            if ($null -ne $owned -and [Runtime.InteropServices.Marshal]::IsComObject($owned)) {
                try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($owned) } catch {}
            }
        }
        $owned = $null; $slide = $null; $doc = $null; $app = $null
        [GC]::Collect(); [GC]::WaitForPendingFinalizers(); [GC]::Collect()
    }
}
if ($RemoveFixtures -and $results.passed -notcontains $false) {
    $parent = [IO.Path]::GetFullPath((Join-Path $root 'work')).TrimEnd('\')
    $resolved = [IO.Path]::GetFullPath($folder).TrimEnd('\')
    $removed = $false
    try {
        $item = Get-Item -LiteralPath $resolved
        $parentItem = Get-Item -LiteralPath $parent
        if ([IO.Path]::GetDirectoryName($resolved) -ne $parent -or
            [IO.Path]::GetFileName($resolved) -notmatch '^office-smoke-[0-9a-f]{32}$' -or
            ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            ($parentItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected fixture directory.' }
        Remove-Item -LiteralPath $resolved -Recurse -Force
        $removed = -not (Test-Path -LiteralPath $resolved)
    } catch { $removed = $false }
    foreach ($result in $results) { $result | Add-Member -NotePropertyName fixturesRemoved -NotePropertyValue $removed }
}
$results | ConvertTo-Json -Depth 5
if ($results.passed -contains $false) { exit 1 }
