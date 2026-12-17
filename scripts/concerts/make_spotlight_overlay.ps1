Add-Type -AssemblyName System.Drawing

$w = 960
$h = 720
$cx = 330
$cy = 320
$innerR = 112
$outerR = 235

$bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.Clear([System.Drawing.Color]::Transparent)

# 1. Soft radial spotlight darkening outside Jon's bandana face
$rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
$bd = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$bytes = New-Object byte[] ($w * $h * 4)
$maxAlpha = 158.0  # ~62% dim outside spotlight
for ($y = 0; $y -lt $h; $y++) {
  $dy = $y - $cy
  $dy2 = $dy * $dy
  $rowOff = $y * $w * 4
  for ($x = 0; $x -lt $w; $x++) {
    $dx = $x - $cx
    $dist = [Math]::Sqrt($dx * $dx + $dy2)
    if ($dist -gt $innerR) {
      $t = ($dist - $innerR) / ($outerR - $innerR)
      if ($t -gt 1.0) { $t = 1.0 }
      # Smoothstep
      $s = $t * $t * (3.0 - 2.0 * $t)
      $a = [byte][Math]::Round($s * $maxAlpha)
      $i = $rowOff + $x * 4
      $bytes[$i] = 16     # B
      $bytes[$i + 1] = 6  # G
      $bytes[$i + 2] = 10 # R
      $bytes[$i + 3] = $a # A
    }
  }
}
[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $bd.Scan0, $bytes.Length)
$bmp.UnlockBits($bd)

# 2. Subtle soft glow ring + crisp purple ring around Jon
$ringR = 118
$glowPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(75, 192, 132, 252), 9)
$g.DrawEllipse($glowPen, $cx - $ringR, $cy - $ringR, $ringR * 2, $ringR * 2)

$ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(235, 216, 180, 254), 2.5)
$g.DrawEllipse($ringPen, $cx - $ringR, $cy - $ringR, $ringR * 2, $ringR * 2)

# 3. Clean diagonal leader line from upper-right of ring to callout badge
$p1 = New-Object System.Drawing.PointF(($cx + 84), ($cy - 84))
$p2 = New-Object System.Drawing.PointF(488, 162)
$p3 = New-Object System.Drawing.PointF(518, 162)
$linePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(225, 216, 180, 254), 2.2)
$g.DrawLines($linePen, [System.Drawing.PointF[]]@($p1, $p2, $p3))

$dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 236, 72, 153))
$g.FillEllipse($dotBrush, $p1.X - 4.5, $p1.Y - 4.5, 9, 9)

# 4. Sleek dark glass callout card
$cardX = 518
$cardY = 128
$cardW = 352
$cardH = 68
$cardBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(215, 14, 10, 24))
$g.FillRectangle($cardBg, $cardX, $cardY, $cardW, $cardH)

$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(145, 192, 132, 252), 1.2)
$g.DrawRectangle($borderPen, $cardX, $cardY, $cardW, $cardH)

$accentBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 236, 72, 153))
$g.FillRectangle($accentBrush, $cardX, $cardY, 4, $cardH)

$fontTitle = New-Object System.Drawing.Font('Arial', 16, [System.Drawing.FontStyle]::Bold)
$fontSub = New-Object System.Drawing.Font('Consolas', 10.5, [System.Drawing.FontStyle]::Regular)
$whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$lilacBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 233, 213, 255))

$g.DrawString("JON  ·  FRONT ROW", $fontTitle, $whiteBrush, ($cardX + 16), ($cardY + 12))
$g.DrawString("LOLLAPALOOZA '92  ·  PEARL JAM (10:06)", $fontSub, $lilacBrush, ($cardX + 16), ($cardY + 40))

$outPath = Join-Path (Get-Location) 'scripts\concerts\output\lolla92_clip\spotlight_overlay.png'
$bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Host "Saved $outPath"
