param(
  [Parameter(Mandatory=$true)][string]$SrcPath,
  [Parameter(Mandatory=$true)][string]$FullOutPath,
  [Parameter(Mandatory=$true)][string]$ThumbOutPath,
  [int]$FullMax = 1600,
  [int]$ThumbMax = 480,
  [int]$FullQuality = 84,
  [int]$ThumbQuality = 80
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

function Save-ResizedJpg {
  param($Frame, [int]$RotAngle, [int]$MaxDim, [int]$Quality, [string]$OutPath)
  $w = $Frame.PixelWidth
  $h = $Frame.PixelHeight
  $scale = 1.0
  if ($w -gt $MaxDim -or $h -gt $MaxDim) {
    $scale = [Math]::Min($MaxDim / [double]$w, $MaxDim / [double]$h)
  }
  $tg = New-Object System.Windows.Media.TransformGroup
  if ($scale -lt 1.0) {
    $tg.Children.Add((New-Object System.Windows.Media.ScaleTransform($scale, $scale)))
  }
  if ($RotAngle -ne 0) {
    $tg.Children.Add((New-Object System.Windows.Media.RotateTransform($RotAngle)))
  }
  $tb = New-Object System.Windows.Media.Imaging.TransformedBitmap($Frame, $tg)
  $enc = New-Object System.Windows.Media.Imaging.JpegBitmapEncoder
  $enc.QualityLevel = $Quality
  # Fresh BitmapFrame without Metadata strips all private EXIF/GPS for public web publishing
  $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($tb))
  $outFs = [System.IO.File]::Create($OutPath)
  try { $enc.Save($outFs) } finally { $outFs.Dispose() }
  return @{ width = $tb.PixelWidth; height = $tb.PixelHeight }
}

$fs = [System.IO.File]::Open($SrcPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
try {
  $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create(
    $fs,
    [System.Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,
    [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad
  )
  $frame = $decoder.Frames[0]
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

  $dims = Save-ResizedJpg -Frame $frame -RotAngle $rotAngle -MaxDim $FullMax -Quality $FullQuality -OutPath $FullOutPath
  $null = Save-ResizedJpg -Frame $frame -RotAngle $rotAngle -MaxDim $ThumbMax -Quality $ThumbQuality -OutPath $ThumbOutPath
  Write-Output ("{0}x{1}" -f $dims.width, $dims.height)
} finally {
  $fs.Dispose()
}
