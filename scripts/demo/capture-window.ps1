param(
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$IntervalMs = 33,
  [string]$ProcessName = "brave",
  [int]$WindowX = 0,
  [int]$WindowY = 0,
  [int]$MinWidth = 800,
  [int]$MinHeight = 600
)

Add-Type -AssemblyName System.Drawing

Add-Type @"
using System;
using System.Runtime.InteropServices;

public class DemoWindowCapture {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

  [DllImport("user32.dll")]
  public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }
}
"@

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$global:captureHandle = [IntPtr]::Zero
$global:captureRect = New-Object DemoWindowCapture+RECT
$global:captureArea = 0

$enum = [DemoWindowCapture+EnumWindowsProc] {
  param([IntPtr]$hWnd, [IntPtr]$lParam)

  if ([DemoWindowCapture]::IsWindowVisible($hWnd)) {
    $ownerProcessId = [uint32]0
    [DemoWindowCapture]::GetWindowThreadProcessId($hWnd, [ref]$ownerProcessId) | Out-Null
    $owner = Get-Process -Id $ownerProcessId -ErrorAction SilentlyContinue

    if ($owner -and $owner.ProcessName -eq $ProcessName) {
      $rect = New-Object DemoWindowCapture+RECT
      [DemoWindowCapture]::GetWindowRect($hWnd, [ref]$rect) | Out-Null
      $width = $rect.Right - $rect.Left
      $height = $rect.Bottom - $rect.Top
      $area = $width * $height

      if (
        $width -ge $MinWidth -and
        $height -ge $MinHeight -and
        $rect.Left -eq $WindowX -and
        $rect.Top -eq $WindowY -and
        $area -gt $global:captureArea
      ) {
        $global:captureHandle = $hWnd
        $global:captureRect = $rect
        $global:captureArea = $area
      }
    }
  }

  return $true
}

[DemoWindowCapture]::EnumWindows($enum, [IntPtr]::Zero) | Out-Null

if ($global:captureHandle -eq [IntPtr]::Zero) {
  throw "No visible $ProcessName window of at least $MinWidth x $MinHeight at $WindowX,$WindowY was found"
}

$width = $global:captureRect.Right - $global:captureRect.Left
$height = $global:captureRect.Bottom - $global:captureRect.Top
$bitmap = New-Object System.Drawing.Bitmap($width, $height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$timestamps = Join-Path $OutDir "timestamps.txt"
$stopFile = Join-Path $OutDir "stop"
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$index = 0

Set-Content -Path (Join-Path $OutDir "rect.txt") -Value ("{0} {1} {2} {3}" -f $global:captureRect.Left, $global:captureRect.Top, $width, $height) -NoNewline
Set-Content -Path (Join-Path $OutDir "started.txt") -Value ("{0}" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) -NoNewline
Set-Content -Path $timestamps -Value "" -NoNewline

if (Test-Path $stopFile) {
  Remove-Item $stopFile
}

while (-not (Test-Path $stopFile)) {
  $elapsed = $clock.ElapsedMilliseconds
  $graphics.Clear([System.Drawing.Color]::Black)
  $hdc = $graphics.GetHdc()
  $captured = [DemoWindowCapture]::PrintWindow($global:captureHandle, $hdc, 2)
  $graphics.ReleaseHdc($hdc)

  if ($captured) {
    $path = Join-Path $OutDir ("frame-{0:d5}.jpg" -f $index)
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    Add-Content -Path $timestamps -Value ("{0:d5} {1}" -f $index, $elapsed)
    $index++
  }

  $remaining = $IntervalMs - ($clock.ElapsedMilliseconds - $elapsed)

  if ($remaining -gt 0) {
    Start-Sleep -Milliseconds $remaining
  }
}

$graphics.Dispose()
$bitmap.Dispose()
