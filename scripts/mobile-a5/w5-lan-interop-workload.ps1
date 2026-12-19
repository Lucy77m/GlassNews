# Dot-source only from verify-android-w5-session.ps1's live, owned phone runner.
# No entry-point code runs when loaded. The data worker starts each host only after our READY.
function Get-W5LanMethod([string]$Phase) {
    switch -CaseSensitive ($Phase) {
        'seed' { 'importsLanSeedThroughSettingsV4' }
        'sync-first' { 'syncsThroughForegroundLan' }
        'sync-repeat' { 'repeatsLanSyncWithoutDuplicatingItems' }
        default { throw 'Unsupported LAN test phase' }
    }
}

function Test-W5LanUnlinked([string]$Path) {
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if (!$item -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
        $current = [IO.Path]::GetDirectoryName($current)
    }
    return $true
}

function Get-W5LanPublicJson([string]$Path) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf) -or !(Test-W5LanUnlinked $Path)) { return $null }
    $info = Get-Item -LiteralPath $Path
    if ($info.Length -lt 2 -or $info.Length -gt 8192) { return $null }
    try { return [IO.File]::ReadAllText($Path) | ConvertFrom-Json -AsHashtable -ErrorAction Stop }
    catch { return $null }
}

function Test-W5LanHostAccepted($Accepted, $Receipt, [string]$ExpectedCommit) {
    return $Accepted -is [System.Collections.IDictionary] -and $Receipt -is [System.Collections.IDictionary] -and
        ($Accepted.completed -is [int] -or $Accepted.completed -is [long]) -and $Accepted.completed -eq 1 -and
        ($Accepted.rejectedNonTarget -is [int] -or $Accepted.rejectedNonTarget -is [long]) -and
        $Accepted.rejectedNonTarget -eq 0 -and
        $Accepted.closed -is [bool] -and $Accepted.closed -and
        $Accepted.bothBookmarks -is [bool] -and $Accepted.bothBookmarks -and
        $Accepted.trackingPreserved -is [bool] -and $Accepted.trackingPreserved -and
        $Accepted.desktopContextPreserved -is [bool] -and $Accepted.desktopContextPreserved -and
        $Accepted.dbIntegrity -ceq 'ok' -and
        $Receipt.commit -ceq $ExpectedCommit -and $Receipt.mode -ceq 'serve' -and
        $Receipt.verified -is [bool] -and $Receipt.verified -and
        ($Receipt.exitCode -is [int] -or $Receipt.exitCode -is [long]) -and $Receipt.exitCode -eq 0 -and
        $Receipt.blockedUnexpectedNetwork -is [bool] -and !$Receipt.blockedUnexpectedNetwork -and
        $Receipt.hostPermitsOutgoingNetwork -is [bool] -and !$Receipt.hostPermitsOutgoingNetwork -and
        $Receipt.temporaryPairingUriRetained -is [bool] -and !$Receipt.temporaryPairingUriRetained -and
        $Receipt.projectEnvFilesUsed -is [bool] -and !$Receipt.projectEnvFilesUsed -and
        $Receipt.privateArtifactsAclVerified -is [bool] -and $Receipt.privateArtifactsAclVerified
}

function Test-W5LanPrivateHandoff([string]$Path) {
    # Do not change an ACL here. The host must create this one-run directory privately.
    if (!(Test-W5LanUnlinked $Path)) { return $false }
    try {
        $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $privatePrincipals = @($currentSid.Value, 'S-1-5-18') # Owner and Windows Local System only.
        $parent = [IO.Path]::GetDirectoryName($Path)
        $folder = Get-Acl -LiteralPath $parent -ErrorAction Stop
        if (!$folder.AreAccessRulesProtected) { return $false }
        foreach ($acl in @($folder, (Get-Acl -LiteralPath $Path -ErrorAction Stop))) {
            if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $currentSid.Value) { return $false }
            $allow = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
                Where-Object AccessControlType -EQ Allow)
            if (!@($allow | Where-Object { $_.IdentityReference.Value -ceq $currentSid.Value }).Count -or
                @($allow | Where-Object { $_.IdentityReference.Value -cnotin $privatePrincipals }).Count) {
                return $false
            }
        }
        return $true
    } catch { return $false }
}

function Assert-W5LanOwned {
    if ($PSVersionTable.PSEdition -cne 'Core' -or !$IsWindows -or $Shape -cne 'phone' -or
        $root -ine 'D:\GlassNews-mobile' -or
        $package -cne 'com.glassnews.app.mobile' -or $testPackage -cne 'com.glassnews.app.mobile.test' -or
        $adb -ine 'D:\Android\Sdk\platform-tools\adb.exe' -or
        $BuildCommit -cnotmatch '^[a-f0-9]{40}$' -or $runId -cnotmatch '^[a-f0-9]{32}$' -or
        !$run -or [IO.Path]::GetFullPath($run) -ine (Join-Path $root "artifacts\mobile-a5\w5\device-phone-$runId") -or
        !(Test-W5LanUnlinked $run) -or
        $serial -cnotmatch '^emulator-(\d{4})$' -or $adbPort -cnotmatch '^\d{4,5}$' -or
        $steps -isnot [System.Collections.IDictionary]) {
        throw 'LAN workload needs the current fixed Android W5 private phone runner'
    }
    $console = [int]$serial.Substring('emulator-'.Length)
    if ($console -lt 5554 -or $console -gt 5682 -or $console % 2 -ne 0 -or
        [int]$adbPort -lt 1025 -or [int]$adbPort -gt 65535 -or
        [int]$adbPort -in @(5037, $console, ($console + 1)) -or
        $apkRows.Count -ne 2 -or $apkRows[0].id -cne $package -or $apkRows[1].id -cne $testPackage -or
        $apkRows[0].sha256 -cnotmatch '^[0-9a-fA-F]{64}$' -or $apkRows[1].sha256 -cnotmatch '^[0-9a-fA-F]{64}$' -or
        !(Get-Command Test-W5Owned -CommandType Function -ErrorAction SilentlyContinue) -or !(Test-W5Owned)) {
        throw 'Owned Android phone, private adb server, or frozen debug pair is unavailable'
    }
}

function New-W5LanTestStatus {
    return @{ bundleClass=$false; bundleTest=$false; started=0; finished=0; failed=$false;
        receipt=0; permission=0; junitOk=$false; finalCode=$false }
}

function Add-W5LanTestStatus($State, [string]$Line, [string]$Phase, [string]$Id, [string]$Method) {
    # Return at most a single fixed operational notice. Never echo an instrumentation line.
    if ($Line -ceq 'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileLanInteropTest') {
        $State.bundleClass = $true
    } elseif ($Line -ceq "INSTRUMENTATION_STATUS: test=$Method") {
        $State.bundleTest = $true
    } elseif ($Line -ceq "INSTRUMENTATION_STATUS: a5Lan=A5_LAN:$($Phase):$Id") {
        $State.receipt++
    } elseif ($Line -ceq "INSTRUMENTATION_STATUS: a5Lan=A5_LAN_WAIT_PERMISSION:$Id") {
        $State.permission++
        return $true
    } elseif ($Line -cmatch '^INSTRUMENTATION_STATUS_CODE: (-?\d+)$') {
        $code = [int]$Matches[1]
        if ($code -lt 0) { $State.failed = $true }
        if ($State.bundleTest -and $State.bundleClass) {
            if ($code -eq 1) { $State.started++ }
            if ($code -eq 0) { $State.finished++ }
        }
        $State.bundleClass = $false
        $State.bundleTest = $false
    } elseif ($Line -ceq 'OK (1 test)') {
        $State.junitOk = $true
    } elseif ($Line -ceq 'INSTRUMENTATION_CODE: -1') {
        $State.finalCode = $true
    }
    return $false
}

function Test-W5LanTestStatus($State, [int]$ExitCode) {
    return $ExitCode -eq 0 -and !$State.failed -and $State.receipt -eq 1 -and
        $State.started -eq 1 -and $State.finished -eq 1 -and $State.junitOk -and $State.finalCode
}

function Invoke-W5LanGuestAction {
    param(
        [Parameter(Mandatory)][ValidateSet('stage','instrument','cleanup')][string]$Action,
        [Parameter(Mandatory)][ValidateSet('seed','sync-first','sync-repeat')][string]$Phase,
        [Parameter(Mandatory)][string]$Id,
        [IO.FileStream]$InputBytes,
        [ValidateRange(1,180)][int]$TimeoutSeconds = 10
    )
    if ($Id -cnotmatch '^[a-f0-9]{32}$') { throw 'Invalid disposable LAN fixture id' }
    Assert-W5LanOwned
    $extension = if ($Phase -ceq 'seed') { '.json' } else { '.uri' }
    $leaf = "cache/a5-lan-$Id$extension"
    $method = Get-W5LanMethod $Phase
    $arguments = @('-P', "$adbPort", '-s', "$serial")
    if ($Action -ceq 'stage') {
        if (!$InputBytes) { throw 'A private stdin stream is necessary' }
        # noclobber: do not overwrite any existing leaf. The remote command contains only its known nonce.
        $arguments += @('exec-in', "run-as com.glassnews.app.mobile sh -c 'umask 077; set -C; cat > $leaf'")
    } elseif ($Action -ceq 'cleanup') {
        # This is one known disposable app-private leaf. Never delete recursively.
        $arguments += @('shell', 'run-as', 'com.glassnews.app.mobile', 'rm', '-f', '--', $leaf)
    } else {
        $arguments += @('shell','am','instrument','-w','-r','-e','a5Fixture','owned-avd','-e','a5RunId',$Id,
            '-e','a5LanPhase',$Phase,'-e','class',"com.glassnews.app.mobile.GlassNewsMobileLanInteropTest#$method",
            'com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner')
    }

    $launch = [Diagnostics.ProcessStartInfo]::new($adb)
    $launch.UseShellExecute = $false
    $launch.CreateNoWindow = $true
    $launch.RedirectStandardInput = $true
    $launch.RedirectStandardOutput = $true
    $launch.RedirectStandardError = $true
    $launch.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
    foreach ($arg in $arguments) { $launch.ArgumentList.Add($arg) }
    $child = [Diagnostics.Process]::new()
    $child.StartInfo = $launch
    $started = $false
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $state = New-W5LanTestStatus
    try {
        $started = $child.Start()
        if (!$started) { throw 'Scoped Android client did not start' }
        $discardErr = $child.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
        if ($Action -cne 'instrument') {
            $discardOut = $child.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
            if ($InputBytes) {
                $copy = $InputBytes.CopyToAsync($child.StandardInput.BaseStream)
                if (!$copy.Wait(7000)) { throw 'Private fixture staging timed out' }
                $copy.GetAwaiter().GetResult()
            }
            $child.StandardInput.Close()
            if (!$child.WaitForExit([Math]::Max(1, ($TimeoutSeconds * 1000 - [int]$watch.ElapsedMilliseconds)))) {
                throw 'Scoped Android private handoff action timed out'
            }
            return ($child.ExitCode -eq 0)
        }
        $child.StandardInput.Close()
        while ($watch.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
            $lineTask = $child.StandardOutput.ReadLineAsync()
            $remaining = [Math]::Max(1, ($TimeoutSeconds * 1000 - [int]$watch.ElapsedMilliseconds))
            if (!$lineTask.Wait([int]$remaining)) { break }
            $line = $lineTask.GetAwaiter().GetResult()
            if ($null -eq $line) {
                if (!$child.WaitForExit(1000)) { break }
                return @{ pass=(Test-W5LanTestStatus $state $child.ExitCode); exitCode=$child.ExitCode;
                    observedStarted=$state.started -gt 0;
                    permissionSeen=$state.permission -gt 0; timedOut=$false }
            }
            if (Add-W5LanTestStatus $state $line $Phase $Id $method) {
                Write-Host "A5_LAN_WAIT_PERMISSION:$Id"
            }
        }
        return @{ pass=$false; exitCode=$null; observedStarted=$state.started -gt 0;
            permissionSeen=$state.permission -gt 0; timedOut=$true }
    } finally {
        # If necessary only close this client process, never the parent's ADB server or emulator.
        if ($started -and !$child.HasExited) { $child.Kill(); [void]$child.WaitForExit(2000) }
        $child.Dispose()
    }
}

function Invoke-W5LanInterop {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][ValidateSet('seed','sync-first','sync-repeat')][string]$Phase,
        [switch]$ConfirmForegroundReady
    )
    $ErrorActionPreference = 'Stop'
    Assert-W5LanOwned
    $all = $steps['lan-interop']
    if (!$all) { $all = [ordered]@{}; $steps['lan-interop'] = $all }
    if ($all.Contains($Phase)) { throw 'The phase already ran in this owned device session; no silent retry' }
    $prior = if ($Phase -ceq 'sync-first') { 'seed' } elseif ($Phase -ceq 'sync-repeat') { 'sync-first' }
    if ($prior -and (!$all.Contains($prior) -or $all[$prior].status -cne 'PASS' -or $all[$prior].ownerRun -cne $runId)) {
        throw 'The preceding phase did not pass on this exact running owned phone'
    }
    if ($Phase -cne 'seed' -and !$ConfirmForegroundReady) {
        throw 'Operator must confirm the explicitly authorized local-only foreground phase; no networking is changed here'
    }

    $nonce = [Guid]::NewGuid().ToString('N')
    $report = [ordered]@{ phase=$Phase; nonce=$nonce; ownerRun=$runId; build=$BuildCommit; status='NOT_RUN';
        reason='preconditions'; guestAttempted=$false; guestExecuted=$false; guestPassed=$false; hostAccepted=$false;
        scopedCleanup='not_needed'; hostHandoffCleanup='not_needed'; permissionPromptMarker=$false;
        desktopCrossRoundIdempotence=$false }
    $all[$Phase] = $report
    $anchor = Join-Path $root 'artifacts\mobile-a5\w5\avd-private-host-r3'
    $fixtureBase = Join-Path $anchor 'artifacts\mobile-a5\w5'
    $hostFolder = Join-Path $fixtureBase "avd-lan-$nonce"
    $guestStage = $false
    $ownedHandoff = $false
    $source = $null
    $expiry = [DateTimeOffset]::MaxValue
    try {
        if (!(Test-W5LanUnlinked $fixtureBase)) { throw 'host_fixture_root_unavailable' }
        if ($Phase -ceq 'seed') {
            $report.reason = 'seed_offline_precondition'
            Confirm-W5LiveOffline
            $source = Join-Path $root ('artifacts\mobile-a5\w5\avd-lan-snapshot\artifacts\mobile-a5\w5\' +
                'avd-lan-w5-isolated-seed\mobile-seed-v4.json')
            if (!(Test-W5LanUnlinked $source) -or
                (Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash -ine
                    '39770081a94943c5fba24506c5ff3d9bb281116e3355e19ec13b4cd6dbed3951') {
                throw 'seed_not_verified'
            }
        } else {
            $report.reason = 'bounded_host_handoff_not_ready'
            if (Test-Path -LiteralPath $hostFolder) { throw 'host_run_already_exists' }
            $hostReady = Join-Path $hostFolder 'ready.json'
            $source = Join-Path $hostFolder 'pairing.once'
            $start = [DateTimeOffset]::UtcNow
            Write-Host "A5_LAN_WORKLOAD_READY:$($Phase):$nonce"
            $readiness = $null
            while ([DateTimeOffset]::UtcNow -lt $start.AddSeconds(70) -and !$readiness) {
                $readiness = Get-W5LanPublicJson $hostReady
                if (!$readiness) { Start-Sleep -Milliseconds 250 }
            }
            if (!$readiness -or $readiness.bound -cne '127.0.0.1' -or $readiness.emulatorAlias -cne '10.0.2.2' -or
                ($readiness.port -isnot [int] -and $readiness.port -isnot [long]) -or
                $readiness.port -lt 1024 -or $readiness.port -gt 65535 -or
                ![DateTimeOffset]::TryParse([string]$readiness.expiresAt, [ref]$expiry) -or
                $expiry -lt [DateTimeOffset]::UtcNow.AddSeconds(30) -or $expiry -gt $start.AddSeconds(252)) {
                throw 'host_ready_metadata_unverified'
            }
            $report.reason = 'private_handoff_not_verified'
            if (!(Test-W5LanPrivateHandoff $source)) { throw 'Only owner ACL may read the one-use handoff' }
            $ownedHandoff = $true
            $report.hostHandoffCleanup = 'unverified'
        }

        $report.reason = 'package_private_stdin_stage_failed'
        $cap = if ($Phase -ceq 'seed') { 65536 } else { 2048 }
        $handoffStream = [IO.File]::Open($source, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try {
            if ($handoffStream.Length -lt 1 -or $handoffStream.Length -gt $cap) { throw 'Invalid private fixture size' }
            $guestStage = $true
            if (!(Invoke-W5LanGuestAction -Action stage -Phase $Phase -Id $nonce -InputBytes $handoffStream)) {
                throw 'The scoped private app handoff did not complete'
            }
        } finally { $handoffStream.Dispose() }
        if ($ownedHandoff) {
            Remove-Item -LiteralPath $source -ErrorAction Stop
            $ownedHandoff = $false
            $report.hostHandoffCleanup = 'complete'
        }

        $report.status = 'FAIL'
        $report.reason = 'ordinary_guest_test_did_not_pass'
        $limit = if ($Phase -ceq 'seed') { 120 } else {
            [Math]::Min(145, [Math]::Max(1, [int]($expiry - [DateTimeOffset]::UtcNow).TotalSeconds))
        }
        $report.guestAttempted = $true
        $guest = Invoke-W5LanGuestAction -Action instrument -Phase $Phase -Id $nonce -TimeoutSeconds $limit
        $report.guestExecuted = $guest.observedStarted
        $report.permissionPromptMarker = $guest.permissionSeen
        $report.guestPassed = $guest.pass
        $report.instrumentationExitCode = $guest.exitCode
        $report.timedOut = $guest.timedOut
        if (!$guest.pass) { throw 'No completed, nonce-matched Android result' }
        if ($Phase -cne 'seed') {
            $report.reason = 'desktop_outcome_not_verified'
            $expectedHostCommit = ((& git -C $anchor --no-optional-locks rev-parse HEAD 2>$null) -join '').Trim()
            if ($LASTEXITCODE -ne 0 -or $expectedHostCommit -cnotmatch '^[a-f0-9]{40}$') { throw 'Host source missing' }
            $until = [DateTimeOffset]::UtcNow.AddSeconds(20)
            while ([DateTimeOffset]::UtcNow -lt $until -and !$report.hostAccepted) {
                $accepted = Get-W5LanPublicJson (Join-Path $hostFolder 'accepted.json')
                $hostReceipt = Get-W5LanPublicJson (Join-Path $hostFolder 'receipt.json')
                $report.hostAccepted = Test-W5LanHostAccepted $accepted $hostReceipt $expectedHostCommit
                if (!$report.hostAccepted) { Start-Sleep -Milliseconds 250 }
            }
            if (!$report.hostAccepted) { throw 'The independent desktop close and SQLite outcome were not both verified' }
        }
        $report.status = 'PASS'
        $report.reason = if ($Phase -ceq 'sync-repeat') { 'same_phone_dedup_independent_desktop_fixtures' } else { 'verified' }
    } catch {
        # All failure detail is the explicitly assigned stage, not a child exception or input file.
    } finally {
        try {
            if ($ownedHandoff) {
                if (!(Test-Path -LiteralPath $source)) {
                    $report.hostHandoffCleanup = 'complete'
                } elseif (Test-W5LanPrivateHandoff $source) {
                    Remove-Item -LiteralPath $source -ErrorAction Stop
                    $report.hostHandoffCleanup = 'complete'
                }
            }
        } catch { $report.hostHandoffCleanup = 'unverified' }
        try {
            if ($guestStage) {
                $report.scopedCleanup = 'unverified'
                if (Invoke-W5LanGuestAction -Action cleanup -Phase $Phase -Id $nonce) {
                    $report.scopedCleanup = 'complete'
                }
            }
        } catch { $report.scopedCleanup = 'unverified' }
        if ($report.scopedCleanup -ceq 'unverified' -or $report.hostHandoffCleanup -ceq 'unverified') {
            $report.status = 'FAIL'
            $report.reason = 'scoped_cleanup_unverified'
        }
        $report.receipt = "lan-interop-$Phase-$nonce.json"
        [IO.File]::WriteAllText((Join-Path $run $report.receipt), ($report | ConvertTo-Json -Depth 5),
            [Text.UTF8Encoding]::new($false))
    }
    return $report
}
