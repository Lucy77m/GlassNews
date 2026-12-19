# W5 native file workload. Dot-source only; the verified emulator operator calls this.
# No device selection, server launch, app reset, credentials input option or public write occurs here.

function ConvertTo-W5FileInteropJsonBytes([System.Collections.IDictionary]$Value) {
    $json=ConvertTo-Json -InputObject $Value -Depth 5
    return ,[Text.Encoding]::UTF8.GetBytes($json+[Environment]::NewLine)
}

function Get-W5FileInteropFixtureLayout {
    param([string]$ExactCommit,[string]$FixtureRunId)
    if ($ExactCommit -cnotmatch '\A[0-9a-f]{40}\z' -or
        $FixtureRunId -cnotmatch '\A[0-9a-f]{32}\z') { return $null }
    $snapshot='artifacts/mobile-a5/w5/avd-files-build-'+$ExactCommit
    return [pscustomobject]@{
        snapshot=$snapshot
        fixture=$snapshot+'/artifacts/mobile-a5/w5/avd-files-'+$FixtureRunId
    }
}

function Get-W5FileInteropProgress {
    param([string]$Stream,[string]$Nonce)
    $expected=@('preflight','fixture-validation','fresh-native-library','desktop-direct-first',
        'desktop-direct-repeat','desktop-gnxfer-first','desktop-gnxfer-repeat',
        'native-activity-reopen','foreground-native-export','native-export-file','receipt-seal')
    $markers=@($Stream -split '\r?\n' | ForEach-Object { $_.TrimEnd() })
    $start="INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_START:$Nonce"
    $prefix="INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_STAGE:$($Nonce):"
    $valid=$Nonce -cmatch '\A[0-9a-f]{32}\z'
    $started=$false
    $n=0
    $lastLine=-1
    for ($i=0;$i -lt $markers.Count;$i++) {
        $line=$markers[$i]
        if ($line.StartsWith('INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_START:',[StringComparison]::Ordinal)) {
            if ($started -or $line -cne $start) { $valid=$false; break }
            $started=$true
        } elseif ($line.StartsWith('INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_STAGE:',[StringComparison]::Ordinal)) {
            if (!$started -or $n -ge $expected.Count -or
                !$line.StartsWith($prefix,[StringComparison]::Ordinal) -or
                $line.Substring($prefix.Length) -cne $expected[$n]) { $valid=$false; break }
            $n++
            $lastLine=$i
        }
    }
    return [pscustomobject]@{
        androidTestEntered=$started
        phaseOrderVerified=$valid
        phasesObserved=$n
        lastPhase=if($n){$expected[$n-1]}else{'no-instrumentation-stage'}
        phaseSequenceComplete=$valid -and $n -eq $expected.Count
        lastStageLine=$lastLine
    }
}

function Get-W5FileInteropSafeTrace {
    param([string]$Stream,[string]$Nonce,[int]$ExitCode,[bool]$DeadlineReached,[bool]$HasStderr)
    $progress=Get-W5FileInteropProgress $Stream $Nonce
    $digest=Get-W5FileInteropReceiptHash $Stream $Nonce $ExitCode
    return [ordered]@{
        schema=1;androidTestEntered=$progress.androidTestEntered;phaseOrderVerified=$progress.phaseOrderVerified
        phasesObserved=$progress.phasesObserved;lastPhase=$progress.lastPhase
        phaseSequenceComplete=$progress.phaseSequenceComplete
        terminal=if($DeadlineReached){'client-deadline'}elseif($digest -and !$HasStderr){'junit-completed'}else{'junit-not-proven'}
    }
}

function Get-W5FileInteropReceiptHash {
    param([string]$Stream,[string]$Nonce,[int]$ExitCode)
    if ($Nonce -cnotmatch '\A[0-9a-f]{32}\z' -or $ExitCode -ne 0) { return $null }
    $frames=@($Stream -split '\r?\n' | ForEach-Object { $_.TrimEnd() })
    $begin="INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_START:$Nonce"
    $prefix="INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_PASS:$($Nonce):"
    $starts=@($frames | Where-Object { $_ -ceq $begin })
    $reports=@($frames | Where-Object { $_.StartsWith($prefix,[StringComparison]::Ordinal) })
    if ($starts.Count -ne 1 -or $reports.Count -ne 1 -or
        [Array]::IndexOf($frames,$starts[0]) -ge [Array]::IndexOf($frames,$reports[0])) { return $null }
    if (@($frames | Where-Object { $_ -cmatch '^INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_START:' }).Count -ne 1 -or
        @($frames | Where-Object { $_ -cmatch '^INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_PASS:' }).Count -ne 1 -or
        [Array]::IndexOf($frames,$reports[0]) -ge [Array]::IndexOf($frames,'OK (1 test)')) { return $null }
    if (@($frames | Where-Object { $_ -ceq 'OK (1 test)' }).Count -ne 1 -or
        @($frames | Where-Object { $_ -ceq 'INSTRUMENTATION_CODE: -1' }).Count -ne 1 -or
        @($frames | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS_CODE: 1' }).Count -ne 1 -or
        @($frames | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS_CODE: 0' }).Count -ne 1 -or
        @($frames | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileFileInteropTest' }).Count -lt 1 -or
        @($frames | Where-Object { $_ -ceq 'INSTRUMENTATION_STATUS: test=isolatedDesktopMobileBackupRoundTripThroughSettings' }).Count -lt 1 -or
        $Stream -cmatch '(?m)^\s*(?:INSTRUMENTATION_(?:FAILED|ABORTED)|FAILURES!!!|INSTRUMENTATION_STATUS_CODE: -)') { return $null }
    $progress=Get-W5FileInteropProgress $Stream $Nonce
    if (!$progress.phaseSequenceComplete -or $progress.lastStageLine -ge [Array]::IndexOf($frames,$reports[0])) { return $null }
    $hash=$reports[0].Substring($prefix.Length)
    if ($hash -cmatch '\A[0-9a-f]{64}\z') { return $hash }
    return $null
}

function Complete-W5FileInteropAndroidPhase {
    param([System.Collections.IDictionary]$State,[string]$MobileSha256,[string]$AndroidReceiptSha256)
    if (!$State -or $State.result -cne 'FAIL' -or $State.desktopReturn -cne 'NOT_RUN' -or
        $State.hostOneShotLeaf -cne 'REMOVED' -or $State.guestOneShotLeaf -cne 'REMOVED' -or
        $MobileSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or $AndroidReceiptSha256 -cnotmatch '\A[0-9a-f]{64}\z') {
        throw 'Only the Android phase may finish here; the exact separate desktop return receipt is still required'
    }
    # This writer owns the Android half only. It must never promote the batch to overall PASS.
    $State.androidResult='PASS'
    $State.result='ANDROID_PASS_DESKTOP_RETURN_NOT_RUN'
    $State.reason='verified Android handoff; independent same-SHA desktop import and replay have not run'
    $State.mobileBackupSha256=$MobileSha256
    $State.androidReceiptSha256=$AndroidReceiptSha256
    $State.handoff='file-interop-handoff.json'
}

function Invoke-W5FileInterop {
    [CmdletBinding(PositionalBinding=$false)]
    param()
    # Missing or guessed scope never starts a process. The owner script supplies these facts.
    if ($steps -isnot [System.Collections.IDictionary] -or $steps.Contains('file-interop')) { return }
    $steps['file-interop']=[ordered]@{result='NOT_RUN';reason='operator-context-not-ready';desktopReturn='NOT_RUN'}
    if ($Plan -cne 'file-interop' -or $Shape -cne 'phone' -or
        $record.freshGuestNoGlassNews -ne $true -or $record.installed -ne $true -or $record.guestOffline -ne $true -or
        $record.api -ne 37 -or $record.avd -cne 'A5W5_phone' -or $record.source -cne $BuildCommit -or
        $package -cne 'com.glassnews.app.mobile' -or $testPackage -cne 'com.glassnews.app.mobile.test' -or
        $serial -cnotmatch '\Aemulator-[0-9]{4,5}\z' -or ([string]$adbPort) -cnotmatch '\A[0-9]{4,5}\z' -or
        [int]$adbPort -in @(5037,[int]$serial.Substring(9),([int]$serial.Substring(9)+1)) -or
        $record.serial -cne $serial -or $record.adbServerPort -ne [int]$adbPort -or
        $BuildCommit -cnotmatch '\A[0-9a-f]{40}\z' -or $FileInteropFixtureIndexSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or
        $FileFixtureRunId -cnotmatch '\A[0-9a-f]{32}\z' -or
        $record.runId -cnotmatch '\A[0-9a-f]{32}\z' -or $FileFixtureRunId -ceq $record.runId -or $proof.base -cne $BuildCommit -or
        $proof.clean -ne $true -or $proof.GradleOffline -ne $true -or $proof.releaseSigningAccessed -ne $false -or
        @($apkRows).Count -ne 2 -or $apkRows[0].id -cne $package -or $apkRows[1].id -cne $testPackage -or
        $apkRows[0].sha256 -cnotmatch '\A[0-9a-f]{64}\z' -or $apkRows[1].sha256 -cnotmatch '\A[0-9a-f]{64}\z') { return }
    $appPathInProof='android/app/build/outputs/apk/debug/app-debug.apk'
    $testPathInProof='android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'
    $javaInProof='android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileFileInteropTest.java'
    $classProof=$proof.classes.GlassNewsMobileFileInteropTest
    if ($apkRows[0].path -cne $appPathInProof -or $apkRows[1].path -cne $testPathInProof -or
        $apkRows[0].sha256 -cne $proof.packages.'0'.sha256 -or $apkRows[1].sha256 -cne $proof.packages.'1'.sha256 -or
        $classProof.path -cne $javaInProof -or $classProof.sha256 -cnotmatch '\A[0-9a-f]{64}\z') { return }

    # Pin guard implementation, SDK client, and exact caller-owned local output root.
    $self=(Get-Command -Name Invoke-W5FileInterop -CommandType Function).ScriptBlock.File
    if ([string]::IsNullOrEmpty($self)) { return }
    $actualRoot=[IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $self) '../..'))
    if ($root -ine $actualRoot -or $adb -ine 'D:\Android\Sdk\platform-tools\adb.exe') { return }
    $ownerScript=Join-Path $actualRoot 'scripts/verify-android-w5-session.ps1'
    foreach ($guardName in @('Test-W5Owned','Confirm-W5LiveOffline','Wait-W5StableServices')) {
        $guard=Get-Command -Name $guardName -CommandType Function -ErrorAction SilentlyContinue
        if ($null -eq $guard -or $guard.ScriptBlock.File -ine $ownerScript) { return }
    }
    $resultHome=Join-Path $actualRoot ('artifacts/mobile-a5/w5/device-phone-'+$record.runId)
    if ($run -ine $resultHome) { return }

    function Resolve-W5FileLocal([string]$Expected,[string]$Boundary,[bool]$Exists) {
        $resolved=[IO.Path]::GetFullPath($Expected)
        $base=[IO.Path]::GetFullPath($Boundary)
        if (!$resolved.StartsWith($base+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
            throw 'Local file workload path escaped its authorized directory'
        }
        $walk=$resolved
        while ($true) {
            $item=Get-Item -LiteralPath $walk -Force -ErrorAction SilentlyContinue
            if ($null -eq $item) {
                if ($Exists -or $walk -ine $resolved) { throw 'Required local file workload path does not exist' }
            } elseif ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'Linked paths are not permitted for the file workload'
            }
            if ($walk -ieq $base) { break }
            $walk=Split-Path -Parent $walk
        }
        return $resolved
    }
    function Get-W5FileBytes([string]$Leaf,[int]$Limit) {
        $item=Get-Item -LiteralPath $Leaf -Force
        if ($item.PSIsContainer -or $item.Length -lt 1 -or $item.Length -gt $Limit) {
            throw 'File workload payload exceeds the expected bound or is missing'
        }
        $contents=[IO.File]::ReadAllBytes($Leaf)
        if ($contents.Length -lt 1 -or $contents.Length -gt $Limit) {
            throw 'File workload payload length changed unexpectedly'
        }
        return ,$contents
    }
    function Write-W5FileBytes([string]$Leaf,[byte[]]$Contents) {
        $sink=[IO.File]::Open($Leaf,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try { $sink.Write($Contents,0,$Contents.Length);$sink.Flush($true) } finally { $sink.Dispose() }
    }
    function Get-W5FileHash([byte[]]$Contents) {
        return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Contents)).ToLowerInvariant()
    }

    # All commands below are constructed here from pinned app/owner data and known leaves.
    # Use -T (no PTY) so stdin is never echoed, with no shell or plaintext process argument on Windows.
    function Invoke-W5FileProcess([string[]]$Tail,[byte[]]$InputBytes,[int]$DeadlineMs,[switch]$AllowPartialInstrumentation) {
        Confirm-W5LiveOffline
        $start=[Diagnostics.ProcessStartInfo]::new()
        $start.FileName=$adb
        $start.UseShellExecute=$false
        $start.CreateNoWindow=$true
        $start.RedirectStandardInput=$true
        $start.RedirectStandardOutput=$true
        $start.RedirectStandardError=$true
        foreach ($token in (@('-P',[string]$adbPort,'-s',$serial)+$Tail)) { $start.ArgumentList.Add($token) }
        $proc=[Diagnostics.Process]::Start($start)
        $stdout=[IO.MemoryStream]::new()
        $stderr=[IO.MemoryStream]::new()
        try {
            $copyOut=$proc.StandardOutput.BaseStream.CopyToAsync($stdout)
            $copyErr=$proc.StandardError.BaseStream.CopyToAsync($stderr)
            $inStream=$proc.StandardInput.BaseStream
            try {
                if ($InputBytes.Length) {
                    $write=$inStream.WriteAsync($InputBytes,0,$InputBytes.Length)
                    if (!$write.Wait(18000)) { throw 'Isolated fixture stdin deadline' }
                    $inStream.Flush()
                }
            } finally { $inStream.Dispose() }
            $timedOut=!$proc.WaitForExit($DeadlineMs)
            if ($timedOut) {
                if (!$AllowPartialInstrumentation) { throw 'Isolated ADB operation did not complete by its deadline' }
                if (!$proc.HasExited) { $proc.Kill() }
                if (!$proc.WaitForExit(2000)) { throw 'Temporary instrumentation client did not stop' }
            }
            if (!$copyOut.Wait(2000) -or !$copyErr.Wait(2000)) { throw 'Isolated ADB streams did not close in time' }
            if ($stdout.Length -gt (2*1024*1024) -or $stderr.Length -gt (2*1024*1024)) {
                throw 'Unexpected isolated ADB result size'
            }
            return [pscustomobject]@{code=if($timedOut){-1}else{$proc.ExitCode};timedOut=$timedOut;bytes=$stdout.ToArray();errors=$stderr.ToArray()}
        } finally {
            # Stop only the exact transient client we created, never a server or emulator.
            if (!$proc.HasExited) { $proc.Kill() }
            $proc.Dispose()
            $stdout.Dispose()
            $stderr.Dispose()
        }
    }
    function Invoke-W5FilePrivateMutation([string]$Body,[byte[]]$InputBytes=[byte[]]@()) {
        $result=Invoke-W5FileProcess @('shell','-T','run-as',$package,'sh','-c',("'"+$Body+"'")) $InputBytes 20000
        # Even if an unexpected shell echoes input, no stream is persisted or printed on this path.
        if ($result.code -ne 0 -or $result.bytes.Length -ne 0 -or $result.errors.Length -ne 0) {
            throw 'App-private file staging/cleanup failed on the owned offline emulator'
        }
    }
    function Get-W5FileProof([string]$Leaf,[int]$Limit) {
        if ($Leaf -cnotin @('interop-receipt.json','mobile-backup.json')) {
            throw 'Only the two named guest proof leaves may be copied back'
        }
        $answer=Invoke-W5FileProcess @('exec-out','run-as',$package,'cat',("$guestRoot/$Leaf")) ([byte[]]@()) 22000
        if ($answer.code -ne 0 -or $answer.errors.Length -ne 0 -or
            $answer.bytes.Length -lt 1 -or $answer.bytes.Length -gt $Limit) { throw 'Invalid guest proof file stream' }
        return ,$answer.bytes
    }
    function Assert-W5FileOutputContainsNoPhrase([byte[]]$Buffer) {
        if ($Buffer.Length -and [Text.Encoding]::UTF8.GetString($Buffer).Contains($ephemeralAscii,[StringComparison]::Ordinal)) {
            throw 'Isolated result contained the temporary fixture input; refusing to retain it'
        }
    }

    if (@($steps.Keys | Where-Object { $_ -cnotin @('file-interop-binder-before','file-interop') }).Count) { return }
    $stage='fixture-not-ready'
    try {
        # Created separately by the desktop fixture factory. No caller-supplied pipeline paths.
        $steps['file-interop'].reason=$stage
        $layout=Get-W5FileInteropFixtureLayout $BuildCommit $FileFixtureRunId
        if (!$layout -or $actualRoot -ine 'D:\GlassNews-mobile') { return }
        $approvedW5=Resolve-W5FileLocal (Join-Path $actualRoot 'artifacts/mobile-a5/w5') $actualRoot $true
        $snapshot=Resolve-W5FileLocal (Join-Path $actualRoot $layout.snapshot) $approvedW5 $true
        $fixtureFolder=Resolve-W5FileLocal (Join-Path $actualRoot $layout.fixture) $snapshot $true
        $snapshotRoot=(& git -C $snapshot rev-parse --show-toplevel 2>$null) -join ''
        if ($LASTEXITCODE -ne 0 -or !$snapshotRoot -or [IO.Path]::GetFullPath($snapshotRoot) -ine $snapshot) { return }
        $snapshotCommit=(& git -C $snapshot rev-parse --verify HEAD 2>$null) -join ''
        if ($LASTEXITCODE -ne 0 -or $snapshotCommit -cne $BuildCommit) { return }
        $null=& git -C $snapshot symbolic-ref -q HEAD 2>$null
        if ($LASTEXITCODE -ne 1) { return }
        $helper=Resolve-W5FileLocal (Join-Path $actualRoot 'scripts/mobile-a5-w5-private-artifacts.ps1') $actualRoot $true
        . $helper
        Assert-W5PrivateArtifactDirectory -Path $fixtureFolder
        $readyPath=Resolve-W5FileLocal (Join-Path $fixtureFolder 'prepare-runner.json') $actualRoot $true
        $ready=[Text.Encoding]::UTF8.GetString((Get-W5FileBytes $readyPath 8192)).TrimStart([char]0xfeff) | ConvertFrom-Json
        if ($ready.mode -cne 'prepare' -or $ready.verified -ne $true -or $ready.unexpectedNetworkBlocked -ne $false -or
            $ready.projectEnvFilesUsed -ne $false -or $ready.privateArtifactsAclVerified -ne $true -or
            $ready.oneTimeSyntheticPhrasePending -ne $true -or $ready.exitCode -ne 0 -or $ready.commit -cne $BuildCommit) { return }

        $fixture=[ordered]@{}
        foreach ($name in @('desktop-fixtures.json','desktop-backup.json','desktop-mobile.gnxfer','desktop-mobile-passphrase.txt')) {
            $fixture[$name]=Resolve-W5FileLocal (Join-Path $fixtureFolder $name) $actualRoot $true
        }
        $readyFiles=[ordered]@{}
        $readyFiles['desktop-fixtures.json']=Get-W5FileBytes $fixture['desktop-fixtures.json'] 8192
        if ((Get-W5FileHash $readyFiles['desktop-fixtures.json']) -cne $FileInteropFixtureIndexSha256) { return }
        $index=[Text.Encoding]::UTF8.GetString($readyFiles['desktop-fixtures.json']) | ConvertFrom-Json
        if ($index.schema -ne 1 -or $index.desktopSchemaVersion -ne 23 -or $index.credentialsIncluded -ne $false -or
            $index.desktopBackupSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or
            $index.desktopGnxferSha256 -cnotmatch '\A[0-9a-f]{64}\z') { return }
        $readyFiles['desktop-backup.json']=Get-W5FileBytes $fixture['desktop-backup.json'] (1024*1024)
        $readyFiles['desktop-mobile.gnxfer']=Get-W5FileBytes $fixture['desktop-mobile.gnxfer'] (96*1024)
        if ((Get-W5FileHash $readyFiles['desktop-backup.json']) -cne $index.desktopBackupSha256 -or
            (Get-W5FileHash $readyFiles['desktop-mobile.gnxfer']) -cne $index.desktopGnxferSha256) { return }

        Resolve-W5FileLocal $resultHome $actualRoot $true | Out-Null
        $hostOut=Resolve-W5FileLocal (Join-Path $fixtureFolder 'mobile-backup.json') $actualRoot $false
        $runLog=Resolve-W5FileLocal (Join-Path $resultHome 'file-interop.instrumentation.log') $actualRoot $false
        $guestReceiptPath=Resolve-W5FileLocal (Join-Path $resultHome 'file-interop-android-receipt.json') $actualRoot $false
        $hostReceiptPath=Resolve-W5FileLocal (Join-Path $resultHome 'file-interop-handoff.json') $actualRoot $false
        $claim=Resolve-W5FileLocal (Join-Path $fixtureFolder 'device-file-claimed.json') $fixtureFolder $false
        foreach ($targetLeaf in @($claim,$hostOut,$runLog,$guestReceiptPath,$hostReceiptPath)) {
            if (Test-Path -LiteralPath $targetLeaf) { throw 'An interop output already exists; do not replace it' }
        }
        $stage='owned-offline-guest-not-ready'
        $steps['file-interop'].reason=$stage
        if (!(Test-W5Owned)) { return }
        Confirm-W5LiveOffline
    } catch {
        $steps['file-interop'].reason=$stage
        return
    }

    $nonce=[Guid]::NewGuid().ToString('N')
    $guestRoot="files/a5/$nonce"
    $phraseName='desktop-mobile-passphrase.txt'
    $phase='private-synthetic-input'
    $success=$false
    $hostUseStarted=$false
    $guestMutationStarted=$false
    $guestPhraseTouched=$false
    $systemLog=$null
    $safeTrace=$null
    $ephemeral=[byte[]]@()
    $ephemeralAscii=''
    $hostCleanup='NOT_USED'
    $guestCleanup='NOT_STAGED'
    $failure=''

    try {
        # The producer wrote this one-shot leaf beneath a protected directory. Also check the
        # actual leaf's effective ACEs; a replaced file with a broadly readable ACL is refused.
        $pair=@(Get-W5PrivateArtifactSids)
        $leafAcl=Get-Acl -LiteralPath $fixture[$phraseName]
        $expectedSids=@($pair | ForEach-Object { $_.Value })
        if ($leafAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $expectedSids[0]) {
            throw 'Temporary synthetic fixture owner did not match'
        }
        $rules=@($leafAcl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
        if ($rules.Count -ne 2 -or @($rules | Where-Object {
            $_.IdentityReference.Value -cnotin $expectedSids -or $_.AccessControlType -ne 'Allow' -or
            $_.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl
        }).Count -or @($rules | ForEach-Object {$_.IdentityReference.Value} | Select-Object -Unique).Count -ne 2) {
            throw 'Temporary synthetic fixture ACL did not match'
        }
        # Claim this fresh single-use input atomically before any short-lived phrase read.
        $claimed=[ordered]@{schema=1;sourceCommit=$BuildCommit;fixtureRunId=$FileFixtureRunId;androidRunId=$nonce}
        Write-W5FileBytes $claim (ConvertTo-W5FileInteropJsonBytes $claimed)
        $hostUseStarted=$true
        $ephemeral=Get-W5FileBytes $fixture[$phraseName] 64
        $ephemeralAscii=[Text.Encoding]::ASCII.GetString($ephemeral)
        if ($ephemeralAscii -cnotmatch '\A[0-9a-f]{24}\z') { throw 'Unexpected format for the one-shot synthetic input' }

        $phase='guest-fixture-staging'
        $guestMutationStarted=$true
        Invoke-W5FilePrivateMutation "umask 077; test ! -L files && mkdir -p files && test ! -L files/a5 && mkdir -p files/a5 && mkdir $guestRoot"
        foreach ($name in @('desktop-fixtures.json','desktop-backup.json','desktop-mobile.gnxfer')) {
            Invoke-W5FilePrivateMutation "umask 077; set -C; cat > $guestRoot/$name" $readyFiles[$name]
        }
        $guestPhraseTouched=$true
        Invoke-W5FilePrivateMutation "umask 077; set -C; cat > $guestRoot/$phraseName" $ephemeral

        $phase='android-file-interop-instrumentation'
        $systemLog=Invoke-W5FileProcess @('shell','-T','am','instrument','-w','-r','-e','class',
            'com.glassnews.app.mobile.GlassNewsMobileFileInteropTest','-e','a5FileInterop','1',
            '-e','a5RunId',$nonce,'-e','a5SourceCommit',$BuildCommit,
            '-e','a5DesktopManifestSha256',$FileInteropFixtureIndexSha256,'-e','a5FileFixtureRunId',$FileFixtureRunId,
            'com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner') ([byte[]]@()) 180000 -AllowPartialInstrumentation
        Assert-W5FileOutputContainsNoPhrase $systemLog.bytes
        Assert-W5FileOutputContainsNoPhrase $systemLog.errors
        $rawFrames=[Text.Encoding]::UTF8.GetString($systemLog.bytes)
        $safeTrace=Get-W5FileInteropSafeTrace $rawFrames $nonce $systemLog.code $systemLog.timedOut ($systemLog.errors.Length -gt 0)
        Write-W5FileBytes $runLog (ConvertTo-W5FileInteropJsonBytes $safeTrace)
        $digest=Get-W5FileInteropReceiptHash $rawFrames $nonce $systemLog.code
        if ($safeTrace.terminal -cne 'junit-completed' -or !$digest) { throw 'No complete passing Android file interop event for this exact nonce' }

        $phase='android-post-junit-owned-readiness'
        # Never recover an artifact without a complete same-nonce successful JUnit result.
        # Verify the operator's same owned process and stable offline services again before reading.
        Wait-W5StableServices 3
        $phase='android-proof-readback'
        $guestReceiptBytes=Get-W5FileProof 'interop-receipt.json' 16384
        Assert-W5FileOutputContainsNoPhrase $guestReceiptBytes
        if ((Get-W5FileHash $guestReceiptBytes) -cne $digest) { throw 'Android receipt SHA does not match its live JUnit result' }
        $guestReceipt=[Text.Encoding]::UTF8.GetString($guestReceiptBytes) | ConvertFrom-Json
        if ($guestReceipt.schema -ne 1 -or $guestReceipt.outcome -cne 'PASS' -or $guestReceipt.runId -cne $nonce -or
            $guestReceipt.sourceCommit -cne $BuildCommit -or $guestReceipt.fixtureRunId -cne $FileFixtureRunId -or
            $guestReceipt.appId -cne $package -or $guestReceipt.androidApi -ne 37 -or
            $guestReceipt.hardware -cnotin @('ranchu','goldfish') -or $guestReceipt.activeNetwork -cne 'ABSENT' -or
            $guestReceipt.driver -cne 'capacitor-sqlite' -or $guestReceipt.desktopSchemaVersion -ne 23 -or
            $guestReceipt.fixtureIndexSha256 -cne $FileInteropFixtureIndexSha256 -or
            $guestReceipt.desktopBackupSha256 -cne $index.desktopBackupSha256 -or
            $guestReceipt.desktopGnxferSha256 -cne $index.desktopGnxferSha256 -or
            $guestReceipt.desktopCredentialsIncluded -ne $false -or $guestReceipt.exportedFilename -cne 'mobile-backup.json' -or
            $guestReceipt.exportedSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or
            $guestReceipt.exportedBytes -lt 1 -or $guestReceipt.exportedBytes -gt (512*1024)) {
            throw 'Android receipt does not match the source, isolated runtime and real export contract'
        }
        $expectedPhases=@('fresh-native-library','desktop-direct-first','desktop-direct-repeat','desktop-gnxfer-first',
            'desktop-gnxfer-repeat','native-activity-reopen','native-export')
        $expectedCounts=@(0,2,2,3,3,3,3)
        if (@($guestReceipt.events).Count -ne $expectedPhases.Count) { throw 'Android acceptance events are incomplete' }
        for ($i=0;$i -lt $expectedPhases.Count;$i++) {
            if ($guestReceipt.events[$i].phase -cne $expectedPhases[$i] -or
                $guestReceipt.events[$i].renderedBookmarks -ne $expectedCounts[$i]) {
                throw 'Android acceptance events did not preserve the expected sequence and exact deduplication'
            }
        }
        $mobileBackup=Get-W5FileProof 'mobile-backup.json' (512*1024)
        Assert-W5FileOutputContainsNoPhrase $mobileBackup
        $mobileDigest=Get-W5FileHash $mobileBackup
        if ($mobileBackup.Length -ne $guestReceipt.exportedBytes -or $mobileDigest -cne $guestReceipt.exportedSha256) {
            throw 'The returned Android backup differs from the real Settings export'
        }
        $backup=[Text.Encoding]::UTF8.GetString($mobileBackup) | ConvertFrom-Json
        if ($backup.schemaVersion -ne 4 -or $backup.format -cne 'glassnews-backup' -or
            $backup.source -cne 'glassnews-mobile' -or $backup.secretFree -ne $true -or @($backup.data.bookmarks).Count -ne 3) {
            throw 'Returned payload is not the approved sanitized mobile Backup v4'
        }
        $expect=[ordered]@{
            'https://example.org/w5-v23-backup'='W5 desktop v23 direct backup'
            'https://example.org/w5-v23-migration'='W5 desktop v23 encrypted migration'
            'https://example.org/w5-v23-shared'='W5 shared desktop record'
        }
        $actual=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($item in $backup.data.bookmarks) {
            if ([string]$item.url -cnotin @($expect.Keys) -or $expect[[string]$item.url] -cne $item.title -or
                !$actual.Add([string]$item.url)) { throw 'Returned payload contains unexpected synthetic rows' }
        }
        $success=$true
    } catch {
        # Do not report thrown payload fragments, command lines or raw input.
        $failure=$phase
    } finally {
        if ($guestPhraseTouched) {
            try {
                # Re-establish both proofs before touching even this exact fixture leaf.
                Invoke-W5FilePrivateMutation "rm -f $guestRoot/$phraseName"
                $guestCleanup='REMOVED'
            } catch { $guestCleanup='DEFERRED_NO_SAFE_GUEST_TOUCH' }
        }
        if ($hostUseStarted) {
            try {
                Assert-W5PrivateArtifactDirectory -Path $fixtureFolder
                $onlyLeaf=Resolve-W5FileLocal (Join-Path $fixtureFolder $phraseName) $actualRoot $true
                if ($onlyLeaf -ine $fixture[$phraseName]) { throw 'Temporary fixture path changed' }
                Remove-Item -LiteralPath $onlyLeaf -ErrorAction Stop
                if (Test-Path -LiteralPath $onlyLeaf) { throw 'Temporary synthetic fixture remains' }
                $hostCleanup='REMOVED'
            } catch { $hostCleanup='DEFERRED_HOST_SCOPE_NOT_PROVEN' }
        }
        [Array]::Clear($ephemeral,0,$ephemeral.Length)
        $ephemeralAscii=''
    }

    $state=[ordered]@{
        result=if($guestMutationStarted){'FAIL'}else{'NOT_RUN'};reason=$failure;runId=$nonce;desktopReturn='NOT_RUN'
        hostOneShotLeaf=$hostCleanup;guestOneShotLeaf=$guestCleanup;fixtureRunId=$FileFixtureRunId;androidProgress=$safeTrace
    }
    $steps['file-interop']=$state
    if (!$success) { return }
    if ($hostCleanup -cne 'REMOVED' -or $guestCleanup -cne 'REMOVED') {
        $state.reason='temporary-fixture-cleanup-not-proven'
        return
    }
    try {
        Assert-W5PrivateArtifactDirectory -Path $fixtureFolder
        Write-W5FileBytes $guestReceiptPath $guestReceiptBytes
        Write-W5FileBytes $hostOut $mobileBackup
        if ((Get-FileHash -LiteralPath $hostOut -Algorithm SHA256).Hash -ine $mobileDigest -or
            (Get-Item -LiteralPath $hostOut).Length -ne $mobileBackup.Length) {
            throw 'Host readback of the proven Android return changed its bytes'
        }
        $handoff=[ordered]@{
            schema=1;result='ANDROID_PASS_DESKTOP_RETURN_NOT_RUN';androidResult='PASS';desktopReturn='NOT_RUN';androidRunId=$nonce;ownerSessionRunId=$record.runId
            sourceCommit=$BuildCommit;desktopFixtureCommit=$ready.commit;fixtureRunId=$FileFixtureRunId
            fixtureIndexSha256=$FileInteropFixtureIndexSha256;postJunitStableOwnedOffline=$true
            appApkSha256=$apkRows[0].sha256;testApkSha256=$apkRows[1].sha256;androidApi=37
            avdName=$record.avd;serial=$serial;adbServerPort=[int]$adbPort;guestOffline=$true
            androidReceiptSha256=$digest;mobileBackupBytes=$mobileBackup.Length
            mobileBackupSha256InGuest=$guestReceipt.exportedSha256;mobileBackupSha256OnHost=$mobileDigest
            hostOneShotLeaf=$hostCleanup;guestOneShotLeaf=$guestCleanup;exportMethod='Installed Settings app native FileProvider'
            limits='System picker/chooser response substituted; external sharing and physical devices not used.'
        }
        Write-W5FileBytes $hostReceiptPath (ConvertTo-W5FileInteropJsonBytes $handoff)
        Complete-W5FileInteropAndroidPhase $state $mobileDigest $digest
    } catch { $state.reason='host-evidence-persistence-failed' }
}
