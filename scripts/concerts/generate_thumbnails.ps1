param(
  [string]$ManifestPath = "scripts\concerts\output\pass2_matches.json",
  [string]$ThumbsDir = "scripts\concerts\output\thumbs",
  [int]$MaxSize = 360,
  [int]$JpegQuality = 80,
  [string]$TestFile = "",
  [switch]$IncludeLivePhotoCompanions
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

$csharp = @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

public static class WinThumbHelper {
    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    internal interface IShellItemImageFactory {
        [PreserveSig]
        int GetImage([In, MarshalAs(UnmanagedType.Struct)] SIZE size, [In] int flags, [Out] out IntPtr phbm);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct SIZE {
        public int cx;
        public int cy;
        public SIZE(int cx, int cy) { this.cx = cx; this.cy = cy; }
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    internal static extern int SHCreateItemFromParsingName(
        [In] string pszPath,
        [In] IntPtr pbc,
        [In, MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        [Out, MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv
    );

    [DllImport("gdi32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool DeleteObject(IntPtr hObject);

    private static readonly Guid IID_IShellItemImageFactory = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
    private static readonly ImageCodecInfo JpegCodec = ImageCodecInfo.GetImageEncoders().First(c => c.MimeType == "image/jpeg");

    public static bool TryShellThumbnail(string srcPath, string dstJpgPath, int maxSize, int quality, out string err) {
        err = null;
        IShellItemImageFactory factory = null;
        IntPtr hBitmap = IntPtr.Zero;
        try {
            int hr = SHCreateItemFromParsingName(srcPath, IntPtr.Zero, IID_IShellItemImageFactory, out factory);
            if (hr != 0 || factory == null) {
                err = "SHCreateItemFromParsingName hr=0x" + hr.ToString("X8");
                return false;
            }
            // SIIGBF_THUMBNAILONLY (0x08) | SIIGBF_BIGGERSIZEOK (0x01)
            hr = factory.GetImage(new SIZE(maxSize, maxSize), 0x09, out hBitmap);
            if (hr != 0 || hBitmap == IntPtr.Zero) {
                // Retry with SIIGBF_RESIZETOFIT (0x00) | SIIGBF_THUMBNAILONLY (0x08)
                hr = factory.GetImage(new SIZE(maxSize, maxSize), 0x08, out hBitmap);
            }
            if (hr != 0 || hBitmap == IntPtr.Zero) {
                err = "GetImage hr=0x" + hr.ToString("X8");
                return false;
            }
            using (Bitmap bmp = Image.FromHbitmap(hBitmap)) {
                SaveJpeg(bmp, dstJpgPath, maxSize, quality);
            }
            return true;
        } catch (Exception ex) {
            err = ex.Message;
            return false;
        } finally {
            if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
            if (factory != null) Marshal.ReleaseComObject(factory);
        }
    }

    public static void SaveJpeg(Bitmap src, string dstJpgPath, int maxSize, int quality) {
        int w = src.Width;
        int h = src.Height;
        Bitmap toSave = src;
        bool disposeToSave = false;

        if (w > maxSize || h > maxSize) {
            double scale = Math.Min((double)maxSize / w, (double)maxSize / h);
            int nw = Math.Max(1, (int)Math.Round(w * scale));
            int nh = Math.Max(1, (int)Math.Round(h * scale));
            toSave = new Bitmap(nw, nh);
            disposeToSave = true;
            using (Graphics g = Graphics.FromImage(toSave)) {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.DrawImage(src, 0, 0, nw, nh);
            }
        }
        try {
            using (EncoderParameters ep = new EncoderParameters(1)) {
                ep.Param[0] = new EncoderParameter(Encoder.Quality, (long)quality);
                toSave.Save(dstJpgPath, JpegCodec, ep);
            }
        } finally {
            if (disposeToSave) toSave.Dispose();
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing

function Try-WicThumbnail {
  param([string]$SrcPath, [string]$DstPath, [int]$MaxDim, [int]$Quality)
  $fs = $null
  try {
    $fs = [System.IO.File]::Open($SrcPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create(
      $fs,
      [System.Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,
      [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    )
    $frame = $decoder.Frames[0]
    $w = $frame.PixelWidth
    $h = $frame.PixelHeight
    $scale = 1.0
    if ($w -gt $MaxDim -or $h -gt $MaxDim) {
      $scale = [Math]::Min($MaxDim / [double]$w, $MaxDim / [double]$h)
    }

    # Check EXIF orientation (tag 274) if present
    $rotAngle = 0
    try {
      $meta = $frame.Metadata
      if ($meta -is [System.Windows.Media.Imaging.BitmapMetadata]) {
        $ori = $meta.GetQuery("System.Photo.Orientation")
        if ($ori -eq 6) { $rotAngle = 90 }
        elseif ($ori -eq 3) { $rotAngle = 180 }
        elseif ($ori -eq 8) { $rotAngle = 270 }
      }
    } catch {}

    $tg = New-Object System.Windows.Media.TransformGroup
    if ($scale -lt 1.0) {
      $tg.Children.Add((New-Object System.Windows.Media.ScaleTransform($scale, $scale)))
    }
    if ($rotAngle -ne 0) {
      $tg.Children.Add((New-Object System.Windows.Media.RotateTransform($rotAngle)))
    }

    $tb = New-Object System.Windows.Media.Imaging.TransformedBitmap($frame, $tg)
    $enc = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
    $enc.QualityLevel = $Quality
    $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($tb))

    $outFs = [System.IO.File]::Create($DstPath)
    try {
      $enc.Save($outFs)
    } finally {
      $outFs.Dispose()
    }
    return $true
  } catch {
    return $false
  } finally {
    if ($fs) { $fs.Dispose() }
  }
}

function Get-ThumbName {
  param([string]$RelPath)
  $sha = [System.Security.Cryptography.SHA1]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($RelPath.ToLowerInvariant())
  $hash = ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString("x2") }) -join ""
  return $hash.Substring(0, 16) + ".jpg"
}

New-Item -ItemType Directory -Force -Path $ThumbsDir | Out-Null

if ($TestFile -ne "") {
  $outTest = Join-Path $ThumbsDir "_test_thumb.jpg"
  if (Test-Path $outTest) { Remove-Item -Force $outTest }
  $err = $null
  $okShell = [WinThumbHelper]::TryShellThumbnail($TestFile, $outTest, $MaxSize, $JpegQuality, [ref]$err)
  if ($okShell) {
    $len = (Get-Item $outTest).Length
    Write-Output "SHELL_OK ($len bytes): $TestFile -> $outTest"
    Remove-Item -Force $outTest
    exit 0
  }
  Write-Output "SHELL_FAIL ($err), trying WIC..."
  $okWic = Try-WicThumbnail -SrcPath $TestFile -DstPath $outTest -MaxDim $MaxSize -Quality $JpegQuality
  if ($okWic) {
    $len = (Get-Item $outTest).Length
    Write-Output "WIC_OK ($len bytes): $TestFile -> $outTest"
    Remove-Item -Force $outTest
    exit 0
  }
  Write-Output "BOTH_FAILED: $TestFile"
  exit 2
}

$manifest = Get-Content -Raw $ManifestPath | ConvertFrom-Json
$items = @()
foreach ($s in $manifest.shows) {
  foreach ($m in $s.matches) {
    if (-not $IncludeLivePhotoCompanions -and $m.isLivePhotoCompanion) { continue }
    $items += $m
  }
}

$total = $items.Count
Write-Output "Generating JPEG thumbnails for $total matched items into $ThumbsDir..."
$done = 0; $cached = 0; $shellOk = 0; $wicOk = 0; $failed = 0
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$lastLog = 0

foreach ($m in $items) {
  $thumbName = Get-ThumbName $m.relPath
  $dst = Join-Path $ThumbsDir $thumbName
  if (Test-Path $dst) {
    $cached++
    $done++
    continue
  }

  $ok = $false
  $err = $null
  # Try Windows Shell IShellItemImageFactory first (handles JPG, HEIC, PNG, MOV, MP4 + EXIF rotation fast)
  $ok = [WinThumbHelper]::TryShellThumbnail($m.fullPath, $dst, $MaxSize, $JpegQuality, [ref]$err)
  if ($ok) {
    $shellOk++
  } elseif ($m.mediaType -ne 'video') {
    $ok = Try-WicThumbnail -SrcPath $m.fullPath -DstPath $dst -MaxDim $MaxSize -Quality $JpegQuality
    if ($ok) { $wicOk++ }
  }

  if (-not $ok) {
    $failed++
    if (Test-Path $dst) { Remove-Item -Force $dst -ErrorAction SilentlyContinue }
  }
  $done++
  if ($sw.ElapsedMilliseconds - $lastLog -gt 3000 -or $done -eq $total) {
    $lastLog = $sw.ElapsedMilliseconds
    Write-Output ("  Thumbs: {0}/{1} (wic:{2}, shell:{3}, cached:{4}, failed:{5})" -f $done, $total, $wicOk, $shellOk, $cached, $failed)
  }
}

Write-Output ("THUMBNAILS COMPLETE in {0:N1}s: total={1} wic={2} shell={3} cached={4} failed={5}" -f $sw.Elapsed.TotalSeconds, $total, $wicOk, $shellOk, $cached, $failed)
