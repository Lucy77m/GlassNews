[CmdletBinding(DefaultParameterSetName='Run')]
param(
    [Parameter(ParameterSetName='Run')][switch]$Interactive,
    [Parameter(ParameterSetName='Metrics', Mandatory)][switch]$Metrics,
    [Parameter(ParameterSetName='Metrics', Mandatory)][ValidatePattern('^[0-9]+(,[0-9]+){0,31}$')][string]$ProcessIdsCsv,
    [Parameter(ParameterSetName='Native', Mandatory)][ValidateSet('Cancel', 'Restore', 'Confirm', 'Close')][string]$DialogAction,
    [Parameter(ParameterSetName='Native', Mandatory)][ValidateRange(1,2147483647)][int]$LauncherId,
    [Parameter(ParameterSetName='Native', Mandatory)][string]$IsolatedProfile
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$env:ELECTRON_RUN_AS_NODE = $null
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

if ($Metrics) {
    $ids = $ProcessIdsCsv.Split(',') | ForEach-Object { [int]$_ } | Sort-Object -Unique
    $filter = ($ids | ForEach-Object { "ProcessId=$_" }) -join ' OR '
    $measurements = @(Get-CimInstance Win32_Process -Filter $filter -Property ProcessId,WorkingSetSize |
        ForEach-Object { @{ pid=[int]$_.ProcessId; rssBytes=[uint64]$_.WorkingSetSize } })
    ConvertTo-Json -InputObject $measurements -Compress
    return
}

if ($PSCmdlet.ParameterSetName -eq 'Native') {
    $profile = (Resolve-Path -LiteralPath $IsolatedProfile).ProviderPath
    $tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath.TrimEnd('\')
    if ([IO.Path]::GetDirectoryName($profile) -ne $tempRoot -or
        [IO.Path]::GetFileName($profile) -notmatch '^gn-r25-drill-[a-zA-Z0-9]+$' -or
        ((Get-Item -LiteralPath $profile).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Recovery gate only controls a direct isolated temporary profile.'
    }
    $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$LauncherId"
    if (!$candidate -or $candidate.Name -ne 'electron.exe' -or
        !$candidate.CommandLine.Contains($root, [StringComparison]::OrdinalIgnoreCase) -or
        !$candidate.CommandLine.Contains('--user-data-dir=' + $profile, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Refusing to control a process that is not the launched isolated dev app.'
    }

    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class R25NativeRecovery {
    private delegate bool Callback(IntPtr hwnd, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Callback callback, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, Callback callback, IntPtr unused);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hwnd, StringBuilder value, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint msg, UIntPtr size, StringBuilder value, uint flags, uint wait, out UIntPtr result);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern bool PostMessage(IntPtr hwnd, uint msg, UIntPtr wparam, IntPtr lparam);

    private static bool Owned(IntPtr hwnd, uint pid) {
        uint current;
        return GetWindowThreadProcessId(hwnd, out current) != 0 && current == pid;
    }

    private static string ClassName(IntPtr hwnd) {
        var text = new StringBuilder(256);
        GetClassName(hwnd, text, text.Capacity);
        return text.ToString();
    }

    private static string Text(IntPtr hwnd, bool topLevel) {
        var text = new StringBuilder(4096);
        UIntPtr result;
        if (topLevel) GetWindowText(hwnd, text, text.Capacity);
        else SendMessageTimeout(hwnd, 0x000D, (UIntPtr)text.Capacity, text, 0x23, 300, out result);
        return text.ToString().Replace("&", "").Trim();
    }

    public static string Describe(uint pid) {
        var text = new StringBuilder();
        EnumWindows((hwnd, _) => {
            if (!Owned(hwnd, pid) || !IsWindowVisible(hwnd) || text.Length > 1500) return true;
            text.Append(" [" + ClassName(hwnd) + " " + Text(hwnd, true) + ":");
            EnumChildWindows(hwnd, (child, _) => {
                if (Owned(child, pid) && IsWindowVisible(child) && ClassName(child) == "Button" && text.Length < 1200) {
                    text.Append(" button " + GetDlgCtrlID(child) + " '" + Text(child, false) + "'");
                }
                return true;
            }, IntPtr.Zero);
            text.Append("]");
            return true;
        }, IntPtr.Zero);
        return text.ToString();
    }

    public static bool Act(uint pid, string action) {
        var outer = new List<IntPtr>();
        EnumWindows((hwnd, _) => {
            if (Owned(hwnd, pid) && IsWindowVisible(hwnd)) outer.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        const string restore = "Restore and keep a copy of the current database";
        if (action == "Close") {
            // Do not close a test window with an unexpected native recovery error.
            if (outer.Exists(hwnd => ClassName(hwnd) == "#32770")) return false;
            var main = outer.FindAll(hwnd => ClassName(hwnd) == "Chrome_WidgetWin_1" && Text(hwnd, true) == "GlassNews");
            return main.Count == 1 && Owned(main[0], pid) && PostMessage(main[0], 0x0010, UIntPtr.Zero, IntPtr.Zero);
        }
        foreach (var dialog in outer) {
            if (ClassName(dialog) != "#32770" || !Text(dialog, true).Equals("glassnews", StringComparison.OrdinalIgnoreCase)) continue;
            // Electron uses a native Windows TaskDialog. Its DirectUI message body is not a
            // Win32 text control, but its visible buttons have exact app-provided captions.
            // Check the complete button set: offering Restore here also proves an actual backup
            // was found by the application's corrupt-database startup flow.
            var captions = new List<string>();
            var buttons = new List<IntPtr>();
            EnumChildWindows(dialog, (hwnd, _) => {
                if (!Owned(hwnd, pid) || !IsWindowVisible(hwnd) || ClassName(hwnd) != "Button") return true;
                string value = Text(hwnd, false);
                // TaskDialog maps the stock Cancel button to the Windows UI language, independently of app locale.
                if (GetDlgCtrlID(hwnd) == 2 || value == "取消" || value == "キャンセル" || value == "취소") value = "Cancel";
                captions.Add(value);
                if (value == (action == "Cancel" ? "Cancel" : restore) && IsWindowEnabled(hwnd)) buttons.Add(hwnd);
                return true;
            }, IntPtr.Zero);
            const string export = "Export database copy with local data";
            bool expected = captions.Count == (action == "Confirm" ? 2 : 3) &&
                captions.Contains("Cancel") && captions.Contains(restore) &&
                (action == "Confirm" ? !captions.Contains(export) : captions.Contains(export));
            if (expected && buttons.Count == 1 && Owned(buttons[0], pid)) {
                // BM_CLICK on the verified caption and owned HWND, not keystrokes on the user's foreground app.
                return PostMessage(buttons[0], 0x00F5, UIntPtr.Zero, IntPtr.Zero);
            }
        }
        return false;
    }
}
'@
    $timer = [Diagnostics.Stopwatch]::StartNew()
    do {
        if (!(Get-Process -Id $LauncherId -ErrorAction SilentlyContinue)) {
            throw "Isolated Electron exited before native action $DialogAction."
        }
        if ([R25NativeRecovery]::Act([uint32]$LauncherId,$DialogAction)) {
            @{ action=$DialogAction; observed=$true } | ConvertTo-Json -Compress
            return
        }
        Start-Sleep -Milliseconds 180
    } while ($timer.Elapsed.TotalSeconds -lt 28)
    [Console]::Error.WriteLine("Expected isolated GlassNews native window for $DialogAction not observed in 28 seconds.$([R25NativeRecovery]::Describe([uint32]$LauncherId))")
    exit 2
}

Push-Location -LiteralPath $root
try {
    $nodeArgs = @('scripts/archive/verify-r25-hardware-drill.mjs')
    if ($Interactive) { $nodeArgs += '--interactive' }
    & node @nodeArgs
    exit $LASTEXITCODE
} finally { Pop-Location }
