# Opt-in host display transport for the exclusively owned W5 Android session.
# Dot-sourcing this file performs no operations and never selects a device or starts a server.

function Get-W5OperatorFrameReady {
    param([string]$Line,[string]$Id,[int]$ExpectedSequence,[string]$Stem)
    $re='\AINSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_READY:([0-9a-f]{32}):([1-9][0-9]?):([A-Za-z0-9-]{1,100}):([1-9][0-9]{0,3})x([1-9][0-9]{0,3}):([0-9]{1,4}),([0-9]{1,4}),([1-9][0-9]{0,3}),([1-9][0-9]{0,3}):([0-9a-f]{32})\z'
    $m=[regex]::Match($Line,$re,[Text.RegularExpressions.RegexOptions]::CultureInvariant)
    if (!$m.Success -or $m.Groups[1].Value -cne $Id -or [int]$m.Groups[2].Value -ne $ExpectedSequence -or
        $m.Groups[3].Value -cne $Stem) { throw 'Unexpected or stale Android visual frame READY' }
    $w=[int]$m.Groups[4].Value; $h=[int]$m.Groups[5].Value
    $x=[int]$m.Groups[6].Value; $y=[int]$m.Groups[7].Value
    $vw=[int]$m.Groups[8].Value; $vh=[int]$m.Groups[9].Value
    if ($w -gt 8192 -or $h -gt 8192 -or $x+$vw -gt $w -or $y+$vh -gt $h) {
        throw 'Operator PNG resize or invalid native app/display geometry'
    }
    return [ordered]@{sequence=$ExpectedSequence;stem=$Stem;displayWidthPx=$w;displayHeightPx=$h
        webViewLeftPx=$x;webViewTopPx=$y;webViewWidthPx=$vw;webViewHeightPx=$vh;frameNonce=$m.Groups[10].Value;ready=$Line}
}

function Get-W5OperatorFrameStem {
    param([string]$Role,[string]$Mode,[string]$Posture,[int]$Sequence)
    if ($Role -cnotin @('phone','tablet','fold')) { throw 'Invalid real AVD role' }
    if ($Mode -ceq 'matrix' -and $Role -cin @('phone','tablet') -and !$Posture -and $Sequence -in (1..40)) {
        $language=@('zh-CN','en-US','ja-JP','ko-KR')[[int][Math]::Floor(($Sequence-1)/10)]
        $paper=@('studio-white','ivory-carbon','newsprint-burgundy','stone-pine','charcoal-ink')[[int][Math]::Floor((($Sequence-1)%10)/2)]
        $surface=@('privacy','library')[($Sequence-1)%2]
        return "$Role--$language--$paper--$surface"
    }
    if ($Mode -ceq 'rotate' -and $Role -cin @('phone','tablet') -and !$Posture -and $Sequence -in (1..3)) {
        return "$Role--rotate--"+@('before','turned','restored')[$Sequence-1]
    }
    if ($Mode -ceq 'posture' -and $Role -ceq 'fold' -and $Posture -cin @('folded','unfolded') -and $Sequence -in (1..2)) {
        return "fold--$Posture--en-US--charcoal-ink--"+@('privacy','library')[$Sequence-1]
    }
    throw 'The Android frame exceeds the original closed matrix or posture/rotation sequence'
}

function Get-W5OperatorPngProof {
    param([byte[]]$Png,[System.Collections.IDictionary]$Frame)
    if ($Png.Length -lt 45 -or $Png.Length -gt 20000000 -or
        [Convert]::ToHexString($Png,0,16) -cne '89504E470D0A1A0A0000000D49484452' -or
        [Convert]::ToHexString($Png,$Png.Length-12,12) -cne '0000000049454E44AE426082') {
        throw 'The emulator console did not produce a bounded intact original PNG'
    }
    $width=([int64]$Png[16] -shl 24) + ([int64]$Png[17] -shl 16) + ([int64]$Png[18] -shl 8) + [int64]$Png[19]
    $height=([int64]$Png[20] -shl 24) + ([int64]$Png[21] -shl 16) + ([int64]$Png[22] -shl 8) + [int64]$Png[23]
    if ($width -ne $Frame.displayWidthPx -or $height -ne $Frame.displayHeightPx) {
        throw 'The unmodified console PNG does not match the Android READY display size'
    }
    $stream=[IO.MemoryStream]::new($Png,$false)
    $bitmap=$null
    $colors=[Collections.Generic.HashSet[int]]::new()
    try {
        # Decode only for the same crop and sampling floor as the guest capture. Do not save or re-encode it.
        $bitmap=[Drawing.Bitmap]::new($stream)
        if ($bitmap.Width -ne $width -or $bitmap.Height -ne $height) { throw 'Decoded PNG size changed' }
        $x=[int]$Frame.webViewLeftPx; $y=[int]$Frame.webViewTopPx
        $vw=[int]$Frame.webViewWidthPx; $vh=[int]$Frame.webViewHeightPx
        if ($x -lt 0 -or $y -lt 0 -or $vw -lt 1 -or $vh -lt 1 -or $x+$vw -gt $width -or $y+$vh -gt $height) {
            throw 'Native WebView crop escapes the unmodified frame'
        }
        $stepX=[Math]::Max(4,[int][Math]::Floor($vw/90))
        $stepY=[Math]::Max(4,[int][Math]::Floor($vh/90))
        for ($row=$y+3;$row -lt $y+$vh -and $colors.Count -lt 32;$row+=$stepY) {
            for ($col=$x+3;$col -lt $x+$vw -and $colors.Count -lt 32;$col+=$stepX) {
                [void]$colors.Add($bitmap.GetPixel($col,$row).ToArgb())
            }
        }
        if ($colors.Count -lt 5) { throw 'The actual app region is blank or uniform (operator PNG)' }
    } finally {
        if ($bitmap) { $bitmap.Dispose() }
        $stream.Dispose()
    }
    return @{bytes=$Png.Length;sha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Png)).ToLowerInvariant()
        sampledColorsInApp=$colors.Count}
}

function Assert-W5VisualOperatorPath([string]$Exact,[bool]$MayNotExist=$false) {
    $current=[IO.Path]::GetFullPath($Exact)
    $first=$true
    while ($current) {
        $item=Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if ($null -eq $item) {
            if (!$first -or !$MayNotExist) { throw 'Missing isolated visual evidence path' }
        } elseif ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Linked visual evidence path refused'
        }
        $first=$false
        $current=[IO.Path]::GetDirectoryName($current)
    }
}

function Invoke-W5VisualOperatorInstrumentation {
    param([string]$Id,[string]$Mode,[string]$Posture,[string]$Folder)
    if (!$IsWindows -or $VisualCaptureMode -cne 'operator-png' -or
        $Id -cnotmatch '\A[0-9a-f]{32}\z' -or $BuildCommit -cnotmatch '\A[0-9a-f]{40}\z' -or
        $Shape -cnotin @('phone','tablet','fold') -or $record.api -ne 37 -or
        $record.installed -ne $true -or $record.guestOffline -ne $true -or $record.freshGuestNoGlassNews -ne $true -or
        $record.source -cne $BuildCommit -or $record.avd -cne "A5W5_$Shape" -or
        $record.serial -cne $serial -or $record.adbServerPort -ne [int]$adbPort -or
        $serial -cnotmatch '\Aemulator-[0-9]{4}\z' -or [int]$adbPort -in @(5037,[int]$serial.Substring(9),([int]$serial.Substring(9)+1)) -or
        $adb -ine 'D:\Android\Sdk\platform-tools\adb.exe' -or $package -cne 'com.glassnews.app.mobile' -or
        $testPackage -cne 'com.glassnews.app.mobile.test' -or
        $apkRows[0].sha256 -cnotmatch '\A[0-9a-f]{64}\z' -or $apkRows[1].sha256 -cnotmatch '\A[0-9a-f]{64}\z') {
        throw 'Operator PNG is not enabled for a verified new native W5 session'
    }
    $self=(Get-Command -Name Invoke-W5VisualOperatorInstrumentation -CommandType Function).ScriptBlock.File
    $actualRoot=[IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $self) '../..'))
    $expected=[IO.Path]::GetFullPath((Join-Path $actualRoot "artifacts/mobile-a5/screens/$Shape-$Mode-$Id"))
    if ($root -ine $actualRoot -or [IO.Path]::GetFullPath($Folder) -ine $expected -or
        ($Mode -ceq 'posture' -and $Posture -cnotin @('folded','unfolded')) -or
        ($Mode -cne 'posture' -and $Posture)) { throw 'Visual capture folder or mode does not match the owned session' }
    foreach ($guardName in @('Test-W5Owned','Confirm-W5LiveOffline')) {
        $guard=Get-Command -Name $guardName -CommandType Function -ErrorAction SilentlyContinue
        if (!$guard -or $guard.ScriptBlock.File -ine (Join-Path $actualRoot 'scripts/verify-android-w5-session.ps1')) {
            throw 'Operator PNG requires the verified Android owner runner guards'
        }
    }
    [void](Get-W5OperatorFrameStem $Shape $Mode $Posture 1)
    $count=@{matrix=40;rotate=3;posture=2}[$Mode]
    Assert-W5VisualOperatorPath $expected
    $initial=@(Get-ChildItem -LiteralPath $expected -Force)
    if ($initial.Count -ne 1 -or $initial[0].Name -cne 'device.json' -or $initial[0].Length -gt 16384 -or
        ($initial[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Operator capture bundle is not fresh' }
    $device=Get-Content -LiteralPath $initial[0].FullName -Raw | ConvertFrom-Json
    if ($device.captureMode -cne 'operator-png' -or $device.runId -cne $Id -or $device.sourceCommit -cne $BuildCommit -or
        $device.shape -cne $Shape -or $device.mode -cne $Mode -or $device.avdName -cne $record.avd -or
        $device.serial -cne $serial -or $device.adbServerPort -ne [int]$adbPort -or $device.api -ne 37 -or
        $device.ownedEmulator -ne $true -or $device.privateProfile -ne $true -or $device.guestOffline -ne $true -or
        $device.appApkSha256 -cne $apkRows[0].sha256 -or $device.testApkSha256 -cne $apkRows[1].sha256 -or
        ($Mode -ceq 'posture' -and ($device.posture -cne $Posture -or !$device.observedAndroidDeviceState))) {
        throw 'The operator frame stream does not match device/APK provenance'
    }

    # No arbitrary ADB command helpers exist outside this verified owner invocation.
    function Start-W5VisualOperatorClient([string[]]$Tail,[bool]$WithInput=$false) {
        if (!(Test-W5Owned)) { throw 'Owner AVD identity lost before frame transport' }
        Confirm-W5LiveOffline
        $si=[Diagnostics.ProcessStartInfo]::new()
        $si.FileName=$adb
        $si.UseShellExecute=$false
        $si.CreateNoWindow=$true
        $si.RedirectStandardOutput=$true
        $si.RedirectStandardError=$true
        $si.RedirectStandardInput=$WithInput
        foreach ($arg in (@('-P',[string]$adbPort,'-s',$serial)+$Tail)) { $si.ArgumentList.Add($arg) }
        return [Diagnostics.Process]::Start($si)
    }

    function Invoke-W5VisualOperatorShortClient([string[]]$Tail,[byte[]]$Payload=[byte[]]@()) {
        $client=Start-W5VisualOperatorClient $Tail ($Payload.Length -gt 0)
        try {
            $stdout=$client.StandardOutput.ReadToEndAsync()
            $stderr=$client.StandardError.ReadToEndAsync()
            if ($Payload.Length) {
                $inStream=$client.StandardInput.BaseStream
                try {
                    $writing=$inStream.WriteAsync($Payload,0,$Payload.Length)
                    if (!$writing.Wait(3000)) { throw 'Operator frame ACK input deadline' }
                    $inStream.Flush()
                } finally { $inStream.Dispose() }
            }
            if (!$client.WaitForExit(9000) -or !$stdout.Wait(1000) -or !$stderr.Wait(1000) -or
                $client.ExitCode -ne 0 -or !$stderr.Result.Trim().Equals('')) {
                throw 'Owned offline AVD console screenshot/ACK client failed or exceeded its deadline'
            }
            return $stdout.Result
        } finally {
            if (!$client.HasExited) { $client.Kill() }
            $client.Dispose()
        }
    }

    function Invoke-W5VisualOperatorFrameCapture {
        param([string]$Id,[System.Collections.IDictionary]$Frame,[string]$Bundle)
        # These values were freshly parsed against the closed matrix in the owning stream.
        # Repeat the lexical guards before deriving paths consumed by the guest shell.
        if ($Id -cnotmatch '\A[0-9a-f]{32}\z' -or $Frame.frameNonce -cnotmatch '\A[0-9a-f]{32}\z' -or
            $Frame.stem -cnotmatch '\A[A-Za-z0-9-]{1,100}\z' -or $Frame.sequence -notin (1..40)) {
            throw 'Unsafe visual frame path material'
        }
        $captureDir=Join-Path $Bundle ('operator-frame-'+$Frame.sequence+'-'+$Frame.frameNonce)
        $destination=Join-Path $Bundle ($Frame.stem+'.png')
        Assert-W5VisualOperatorPath $Bundle
        foreach ($newPath in @($captureDir,$destination)) {
            Assert-W5VisualOperatorPath $newPath $true
            if (Test-Path -LiteralPath $newPath) { throw 'A previous PNG/capture folder cannot be used' }
        }
        [void][IO.Directory]::CreateDirectory($captureDir)
        if (@(Get-ChildItem -LiteralPath $captureDir -Force).Count) { throw 'Console requires a new empty capture directory' }
        $before=[DateTime]::UtcNow
        $reply=Invoke-W5VisualOperatorShortClient @('emu','screenrecord','screenshot',$captureDir)
        if ($reply.Trim() -cne 'OK') { throw 'The verified emulator console did not acknowledge this frame' }
        $result=@(Get-ChildItem -LiteralPath $captureDir -Force)
        if ($result.Count -ne 1 -or $result[0].PSIsContainer -or
            $result[0].Name -cnotmatch '\AScreenshot_[0-9]{6,18}\.png\z' -or
            ($result[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $result[0].LastWriteTimeUtc -lt $before.AddSeconds(-2) -or $result[0].LastWriteTimeUtc -gt [DateTime]::UtcNow.AddSeconds(2) -or
            $result[0].Length -lt 45 -or $result[0].Length -gt 20000000) {
            throw 'Fresh console call did not yield exactly one bounded original PNG'
        }
        $proof=Get-W5OperatorPngProof ([IO.File]::ReadAllBytes($result[0].FullName)) $Frame
        if ($result[0].Length -ne $proof.bytes) { throw 'Original frame byte count changed before handoff' }
        # Preserve the exact fresh console bytes. No scaling, crops, browser images or re-encoding.
        if (![string]::Equals([IO.Path]::GetDirectoryName($result[0].FullName),$captureDir,[StringComparison]::OrdinalIgnoreCase)) {
            throw 'New console file unexpectedly left the isolated directory'
        }
        [IO.File]::Move($result[0].FullName,$destination)
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ine $proof.sha256 -or
            (Get-Item -LiteralPath $destination).Length -ne $proof.bytes) { throw 'Captured original bytes changed' }

        $Frame.file=$Frame.stem+'.png'
        $Frame.consoleFilename=$result[0].Name
        $Frame.consoleResponse='OK'
        $Frame.bytes=$proof.bytes
        $Frame.sha256=$proof.sha256
        $Frame.sampledColorsInApp=$proof.sampledColorsInApp
        $Frame.freshConsoleDirectory=$true
        $guest="files/a5/$Id"
        $ack="$guest/operator-$($Frame.sequence).ack"
        $temp="$guest/operator-$($Frame.sequence)-$($Frame.frameNonce).part"
        $receipt=(@($Id,$Frame.sequence,$Frame.frameNonce,$Frame.displayWidthPx,$Frame.displayHeightPx,
            $Frame.bytes,$Frame.sha256,$Frame.sampledColorsInApp)-join ':')
        # Atomic flag: publish only the completed, nonce-locked bytes to the Android instrumentation.
        $cmd="umask 077; set -C; test -d $guest && test ! -L $guest && test ! -e $ack && test ! -L $ack && cat > $temp && mv -n $temp $ack && test ! -e $temp"
        $ok=Invoke-W5VisualOperatorShortClient @('shell','-T','run-as',$package,'sh','-c',("'"+$cmd+"'")) ([Text.Encoding]::ASCII.GetBytes($receipt))
        if ($ok.Length) { throw 'Unexpected output from app-private visual ACK transport' }
        return $Frame
    }

    $lines=[Collections.Generic.List[string]]::new()
    $frames=[Collections.Generic.List[object]]::new()
    $tokens=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $startMarker="INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_START:$($Id):$($Shape):$($Mode)"
    $finishPrefix="INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_PASS:$($Id):$($count):"
    $begun=$false; $pending=$null
    $logFile=Join-Path $expected 'instrumentation.log'
    $hostFile=Join-Path $expected 'host-capture.json'
    $proc=$null
    $log=[IO.StreamWriter]::new([IO.File]::Open($logFile,[IO.FileMode]::CreateNew),[Text.UTF8Encoding]::new($false))
    try {
        $log.AutoFlush=$true
        $command=@('shell','-T','am','instrument','-w','-r','-e','class',
            'com.glassnews.app.mobile.GlassNewsMobileVisualMatrixTest',
            '-e','a5RunId',$Id,'-e','a5SourceCommit',$BuildCommit,'-e','a5Shape',$Shape,
            '-e','a5VisualMode',$Mode,'-e','a5CaptureMode','operator-png')
        if ($Posture) { $command+=@('-e','a5Posture',$Posture) }
        $command+=@('com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner')
        $proc=Start-W5VisualOperatorClient $command
        $stderr=$proc.StandardError.ReadToEndAsync()
        $deadline=[Diagnostics.Stopwatch]::StartNew()
        $next=$proc.StandardOutput.ReadLineAsync()
        $lastReady=[long]0
        while ($true) {
            if ($deadline.ElapsedMilliseconds -ge 480000 -or
                ($pending -and $deadline.ElapsedMilliseconds-$lastReady -ge 28000)) {
                throw 'No matching Android visual acknowledgement before its isolated deadline'
            }
            if (!$next.IsCompleted) { Start-Sleep -Milliseconds 50; continue }
            $line=$next.GetAwaiter().GetResult()
            if ($null -eq $line) { break }
            $log.WriteLine($line)
            $lines.Add($line)
            if ($line -cmatch '\AINSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_START:') {
                if ($begun -or $line -cne $startMarker) { throw 'Missing matching operator PNG test start' }
                $begun=$true
            } elseif ($line -cmatch '\AINSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_READY:') {
                if (!$begun -or $pending -or $frames.Count -ge $count) { throw 'Out-of-order or extra Android frame READY' }
                $lastReady=$deadline.ElapsedMilliseconds
                $i=$frames.Count+1
                $stem=Get-W5OperatorFrameStem $Shape $Mode $Posture $i
                $frame=Get-W5OperatorFrameReady $line $Id $i $stem
                if (!$tokens.Add($frame.frameNonce)) { throw 'The Android frame token was reused' }
                $pending=Invoke-W5VisualOperatorFrameCapture $Id $frame $expected
            } elseif ($line -cmatch '\AINSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_ACK:') {
                if (!$pending -or $line -cne "INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_ACK:$($Id):$($pending.sequence):$($pending.frameNonce):$($pending.sha256)") {
                    throw 'Android did not attest this same compositor frame and unchanged state'
                }
                $pending.acknowledged=$line
                $frames.Add($pending)
                $pending=$null
            }
            $next=$proc.StandardOutput.ReadLineAsync()
        }
        $text=$lines -join [Environment]::NewLine
        $marks=@($lines | Where-Object { $_.StartsWith($finishPrefix,[StringComparison]::Ordinal) })
        if (!$proc.WaitForExit(4000) -or !$stderr.Wait(2000) -or $proc.ExitCode -ne 0 -or !$stderr.Result.Trim().Equals('') -or
            !$begun -or $pending -or $frames.Count -ne $count -or $marks.Count -ne 1 -or
            $marks[0].Substring($finishPrefix.Length) -cnotmatch '\A[0-9a-f]{64}\z' -or
            @($lines | Where-Object { $_ -ceq 'OK (1 test)' }).Count -ne 1 -or
            @($lines | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS_CODE: 1' }).Count -ne 1 -or
            @($lines | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS_CODE: 0' }).Count -ne 1 -or
            $text -cnotmatch '(?m)^INSTRUMENTATION_CODE: -1\r?$' -or
            $text -cnotmatch '(?m)^INSTRUMENTATION_STATUS: class=com\.glassnews\.app\.mobile\.GlassNewsMobileVisualMatrixTest\r?$' -or
            $text -cnotmatch '(?m)^INSTRUMENTATION_STATUS: test=capturesActualAndroidScreensFromSettings\r?$' -or
            $text -cmatch '(?m)^\s*(?:INSTRUMENTATION_(?:FAILED|ABORTED)|FAILURES!!!|INSTRUMENTATION_STATUS_CODE: -)') {
            throw 'Actual operator PNG Android instrumentation did not prove all non-skipped cases'
        }
        Confirm-W5LiveOffline
        $proof=[ordered]@{schema=1;result='CAPTURED';backend='emulator-console-screenrecord-screenshot'
            runId=$Id;sourceCommit=$BuildCommit;shape=$Shape;mode=$Mode;posture=$Posture;androidApi=37
            avdName=$device.avdName;serial=$serial;adbServerPort=[int]$adbPort;guestOffline=$true;ownedEmulator=$true;privateProfile=$true
            appApkSha256=$device.appApkSha256;testApkSha256=$device.testApkSha256
            deviceReceiptSha256=$marks[0].Substring($finishPrefix.Length)
            uiAutomationScreenshot='NOT_RUN';originalFullDisplay=$true;frames=$frames.ToArray()}
        $writer=[IO.StreamWriter]::new([IO.File]::Open($hostFile,[IO.FileMode]::CreateNew),[Text.UTF8Encoding]::new($false))
        try { $writer.WriteLine(($proof | ConvertTo-Json -Depth 8)) } finally { $writer.Dispose() }
        return ,$lines.ToArray()
    } finally {
        if ($proc) {
            if (!$proc.HasExited) { $proc.Kill() }
            $proc.Dispose()
        }
        $log.Dispose()
    }
}
