param(
  [Parameter(Mandatory)][ValidateSet('Probe', 'Close')][string]$Mode,
  [Parameter(Mandatory)][int]$LauncherId,
  [Parameter(Mandatory)][string]$IsolatedProfile,
  [switch]$Portable,
  [ValidateRange(1, 120)][int]$TimeoutSeconds = 70
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class R25WindowShell {
    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY {
        public Guid Format;
        public uint Id;
        public PROPERTYKEY(Guid format, uint id) { Format = format; Id = id; }
    }

    // The counted array member preserves native PROPVARIANT size on both x86 and x64.
    [StructLayout(LayoutKind.Sequential)]
    private struct CountedPointer { public uint Count; public IntPtr Pointer; }
    [StructLayout(LayoutKind.Explicit)]
    private struct PROPVARIANT {
        [FieldOffset(0)] public ushort VariantType;
        [FieldOffset(8)] public IntPtr StringPointer;
        [FieldOffset(8)] public CountedPointer Array;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint index, out PROPERTYKEY key);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        [PreserveSig] int Commit();
    }

    [DllImport("shell32.dll")]
    private static extern int SHGetPropertyStoreForWindow(
        IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT value);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint message, UIntPtr wParam, IntPtr lParam,
        uint flags, uint milliseconds, out UIntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr hwnd, uint message, UIntPtr wParam, IntPtr lParam);

    private static readonly Guid AppUserModel = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

    private static void RequireOwnedWindow(IntPtr hwnd, uint expectedProcess) {
        uint processId;
        if (hwnd == IntPtr.Zero || GetWindowThreadProcessId(hwnd, out processId) == 0 ||
            processId != expectedProcess || !IsWindowVisible(hwnd))
            throw new InvalidOperationException("Window is no longer visible or does not belong to the isolated process.");
    }

    private static string ReadProperty(IPropertyStore store, uint field) {
        var key = new PROPERTYKEY(AppUserModel, field);
        PROPVARIANT value;
        Marshal.ThrowExceptionForHR(store.GetValue(ref key, out value));
        try {
            if (value.VariantType == 31) return Marshal.PtrToStringUni(value.StringPointer) ?? "";
            if (value.VariantType == 8) return Marshal.PtrToStringBSTR(value.StringPointer) ?? "";
            if (value.VariantType == 0) return "";
            throw new InvalidOperationException("Unexpected AppUserModel PROPVARIANT type: " + value.VariantType);
        } finally {
            PropVariantClear(ref value);
        }
    }

    private static bool HasIcon(IntPtr hwnd, uint size) {
        UIntPtr result;
        // WM_GETICON, with a bounded wait so an unresponsive app cannot hang the gate.
        if (SendMessageTimeout(hwnd, 0x007F, (UIntPtr)size, IntPtr.Zero, 0x23, 2000, out result) == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "WM_GETICON failed or timed out.");
        return result != UIntPtr.Zero;
    }

    public sealed class WindowDetails {
        public string AppId { get; set; }
        public string RelaunchIcon { get; set; }
        public string RelaunchCommand { get; set; }
        public string RelaunchDisplayName { get; set; }
        public bool IconBig { get; set; }
        public bool IconSmall { get; set; }
    }

    public static WindowDetails Read(IntPtr hwnd, uint processId) {
        RequireOwnedWindow(hwnd, processId);
        Guid iid = typeof(IPropertyStore).GUID;
        IPropertyStore store;
        Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(hwnd, ref iid, out store));
        try {
            return new WindowDetails {
                AppId = ReadProperty(store, 5),
                RelaunchIcon = ReadProperty(store, 3),
                RelaunchCommand = ReadProperty(store, 2),
                RelaunchDisplayName = ReadProperty(store, 4),
                IconBig = HasIcon(hwnd, 1),
                IconSmall = HasIcon(hwnd, 0),
            };
        } finally {
            Marshal.ReleaseComObject(store);
        }
    }

    public static void Close(IntPtr hwnd, uint processId) {
        RequireOwnedWindow(hwnd, processId);
        if (!PostMessage(hwnd, 0x0010, UIntPtr.Zero, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "WM_CLOSE failed.");
    }
}
'@

$profile = [IO.Path]::GetFullPath($IsolatedProfile)
$prefix = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
if (![IO.Path]::IsPathFullyQualified($IsolatedProfile) -or
    !$profile.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -or
    [IO.Path]::GetFileName($profile) -notmatch '^gn-r25-shell-[a-zA-Z0-9]+$') {
  throw 'Shell gate only inspects its isolated temporary profile.'
}

$profileArgument = '--user-data-dir=' + $profile
$deadline = [Diagnostics.Stopwatch]::StartNew()
$filter = if ($Portable) { "ParentProcessId=$LauncherId AND Name='GlassNews.exe'" } else { "ProcessId=$LauncherId" }
do {
  if (!(Get-Process -Id $LauncherId -ErrorAction SilentlyContinue)) {
    if ($Mode -eq 'Close') { return }
    throw 'Isolated launcher exited before a visible GlassNews window was found.'
  }
  foreach ($candidate in (Get-CimInstance Win32_Process -Filter $filter)) {
    if (!$candidate.CommandLine -or
        !$candidate.CommandLine.Contains($profileArgument, [StringComparison]::OrdinalIgnoreCase)) { continue }
    $process = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
    if (!$process -or $process.MainWindowTitle -ne 'GlassNews') { continue }
    $handle = $process.MainWindowHandle
    if ($handle -eq [IntPtr]::Zero -or ![R25WindowShell]::IsWindowVisible($handle)) { continue }
    if ($Mode -eq 'Close') {
      [R25WindowShell]::Close($handle, $candidate.ProcessId)
      return
    }
    [R25WindowShell]::Read($handle, $candidate.ProcessId) | ConvertTo-Json -Compress
    return
  }
  Start-Sleep -Milliseconds 400
} while ($deadline.Elapsed.TotalSeconds -lt $TimeoutSeconds)
throw "No visible GlassNews HWND for the isolated process in $TimeoutSeconds seconds."
