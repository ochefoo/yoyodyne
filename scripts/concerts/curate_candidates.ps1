$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$csharp = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

public class ImageMetrics {
    public ulong DHash;
    public double Sharpness;
    public double MeanLuma;
    public double DarkFrac;
    public double Saturation;
    public int Width;
    public int Height;
    public double QualityScore;
}

public static class CurationHelper {
    public static ImageMetrics Analyze(string jpgPath) {
        using (Bitmap bmp = new Bitmap(jpgPath)) {
            int w = bmp.Width;
            int h = bmp.Height;

            // 1. 9x8 grayscale for 64-bit dHash
            ulong hash = 0;
            using (Bitmap small = new Bitmap(9, 8)) {
                using (Graphics g = Graphics.FromImage(small)) {
                    g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                    g.DrawImage(bmp, 0, 0, 9, 8);
                }
                int bit = 0;
                for (int y = 0; y < 8; y++) {
                    for (int x = 0; x < 8; x++) {
                        Color c1 = small.GetPixel(x, y);
                        Color c2 = small.GetPixel(x + 1, y);
                        double l1 = 0.299 * c1.R + 0.587 * c1.G + 0.114 * c1.B;
                        double l2 = 0.299 * c2.R + 0.587 * c2.G + 0.114 * c2.B;
                        if (l1 > l2) hash |= (1UL << bit);
                        bit++;
                    }
                }
            }

            // 2. Analyze on ~120px grid for fast sharpness, brightness, saturation
            int sw = Math.Min(120, w);
            int sh = Math.Max(1, (int)Math.Round((double)h * sw / w));
            double[,] luma = new double[sh, sw];
            double sumLuma = 0;
            double sumSat = 0;
            int darkCount = 0;
            int total = sw * sh;

            using (Bitmap med = new Bitmap(sw, sh)) {
                using (Graphics g = Graphics.FromImage(med)) {
                    g.InterpolationMode = InterpolationMode.Bilinear;
                    g.DrawImage(bmp, 0, 0, sw, sh);
                }
                for (int y = 0; y < sh; y++) {
                    for (int x = 0; x < sw; x++) {
                        Color c = med.GetPixel(x, y);
                        double l = 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
                        luma[y, x] = l;
                        sumLuma += l;
                        if (l < 22.0) darkCount++;
                        int maxC = Math.Max(c.R, Math.Max(c.G, c.B));
                        int minC = Math.Min(c.R, Math.Min(c.G, c.B));
                        sumSat += (maxC > 0) ? ((double)(maxC - minC) / maxC) : 0.0;
                    }
                }
            }

            // Laplacian / gradient edge sharpness
            double gradSum = 0;
            int gradCnt = 0;
            for (int y = 1; y < sh - 1; y++) {
                for (int x = 1; x < sw - 1; x++) {
                    double gx = Math.Abs(luma[y, x + 1] - luma[y, x - 1]);
                    double gy = Math.Abs(luma[y + 1, x] - luma[y - 1, x]);
                    gradSum += gx + gy;
                    gradCnt++;
                }
            }

            double sharpness = gradCnt > 0 ? gradSum / gradCnt : 0;
            double meanLuma = sumLuma / total;
            double darkFrac = (double)darkCount / total;
            double sat = sumSat / total;

            // Quality heuristic: reward sharpness & color, penalize pitch-black or blown-out frames
            double exposureFactor = 1.0;
            if (meanLuma < 18) exposureFactor = 0.35;
            else if (meanLuma < 30) exposureFactor = 0.7;
            else if (meanLuma > 225) exposureFactor = 0.6;
            if (darkFrac > 0.85) exposureFactor *= 0.5;

            double score = (sharpness * 1.4 + sat * 18.0) * exposureFactor;

            return new ImageMetrics {
                DHash = hash,
                Sharpness = Math.Round(sharpness, 2),
                MeanLuma = Math.Round(meanLuma, 1),
                DarkFrac = Math.Round(darkFrac, 3),
                Saturation = Math.Round(sat, 3),
                Width = w,
                Height = h,
                QualityScore = Math.Round(score, 2)
            };
        }
    }

    public static int Hamming(ulong a, ulong b) {
        ulong x = a ^ b;
        int c = 0;
        while (x != 0) { x &= (x - 1); c++; }
        return c;
    }

    public static void BuildContactSheet(string title, string[] paths, string[] labels, string outPath) {
        int count = paths.Length;
        if (count == 0) return;
        int cols = Math.Min(5, count);
        int rows = (int)Math.Ceiling((double)count / cols);
        int cellW = 240;
        int cellH = 210;
        int headerH = 38;
        int pad = 8;

        int sheetW = cols * (cellW + pad) + pad;
        int sheetH = headerH + rows * (cellH + pad) + pad;

        using (Bitmap sheet = new Bitmap(sheetW, sheetH))
        using (Graphics g = Graphics.FromImage(sheet))
        using (Font titleFont = new Font("Segoe UI", 13, FontStyle.Bold))
        using (Font labelFont = new Font("Consolas", 9, FontStyle.Bold))
        using (Brush bgBrush = new SolidBrush(Color.FromArgb(18, 22, 28)))
        using (Brush cardBrush = new SolidBrush(Color.FromArgb(28, 34, 42)))
        using (Brush textBrush = new SolidBrush(Color.White))
        using (Brush badgeBg = new SolidBrush(Color.FromArgb(215, 15, 20, 26)))
        using (Brush accentBrush = new SolidBrush(Color.FromArgb(240, 136, 62))) {
            g.Clear(Color.FromArgb(18, 22, 28));
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;

            g.DrawString(title, titleFont, accentBrush, pad, 8);

            for (int i = 0; i < count; i++) {
                int r = i / cols;
                int c = i % cols;
                int x = pad + c * (cellW + pad);
                int y = headerH + pad + r * (cellH + pad);

                g.FillRectangle(cardBrush, x, y, cellW, cellH);

                try {
                    using (Bitmap img = new Bitmap(paths[i])) {
                        int imgAreaH = cellH - 22;
                        double scale = Math.Min((double)cellW / img.Width, (double)imgAreaH / img.Height);
                        int dw = Math.Max(1, (int)Math.Round(img.Width * scale));
                        int dh = Math.Max(1, (int)Math.Round(img.Height * scale));
                        int ox = x + (cellW - dw) / 2;
                        int oy = y + (imgAreaH - dh) / 2;
                        g.DrawImage(img, ox, oy, dw, dh);
                    }
                } catch {}

                g.FillRectangle(badgeBg, x, y + cellH - 22, cellW, 22);
                g.DrawString(labels[i], labelFont, textBrush, x + 4, y + cellH - 19);
            }

            ImageCodecInfo jpgCodec = Array.Find(ImageCodecInfo.GetImageEncoders(), e => e.MimeType == "image/jpeg");
            using (EncoderParameters ep = new EncoderParameters(1)) {
                ep.Param[0] = new EncoderParameter(Encoder.Quality, 82L);
                sheet.Save(outPath, jpgCodec, ep);
            }
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing

$outDir = "scripts\concerts\output"
$thumbsDir = Join-Path $outDir "thumbs"
$sheetsDir = Join-Path $outDir "sheets"
New-Item -ItemType Directory -Force -Path $sheetsDir | Out-Null

$plan = Get-Content -Raw (Join-Path $outDir "apply_plan.json") | ConvertFrom-Json
$pass2 = Get-Content -Raw (Join-Path $outDir "pass2_matches.json") | ConvertFrom-Json

# Map relPath -> thumbFile from pass2
$thumbByOrigRel = @{}
foreach ($s in $pass2.shows) {
  foreach ($m in $s.matches) {
    $thumbByOrigRel[$m.relPath.ToLowerInvariant()] = $m.thumbFile
  }
}

$results = @()
$totalPhotos = 0
$totalClusters = 0

foreach ($show in $plan.shows) {
  $photos = @($show.items | Where-Object { $_.mediaType -eq 'photo' })
  $videos = @($show.items | Where-Object { $_.mediaType -eq 'video' -and -not $_.isLivePhotoCompanion })
  $totalPhotos += $photos.Count

  # Analyze every photo's local thumbnail
  $analyzed = @()
  foreach ($p in $photos) {
    $thumbFile = $thumbByOrigRel[$p.sourceRelPath.ToLowerInvariant()]
    $thumbPath = Join-Path $thumbsDir $thumbFile
    if (-not (Test-Path $thumbPath)) { continue }
    $m = [CurationHelper]::Analyze($thumbPath)
    $ts = [DateTime]::ParseExact($p.matchedLocalTime, "yyyy-MM-dd HH:mm:ss", $null)
    $analyzed += [PSCustomObject]@{
      fileName = $p.fileName
      destRelPath = $p.destRelPath
      destFullPath = $p.destFullPath
      sourceRelPath = $p.sourceRelPath
      thumbFile = $thumbFile
      thumbPath = $thumbPath
      matchedLocalTime = $p.matchedLocalTime
      epochSec = [long]($ts - [DateTime]"1970-01-01").TotalSeconds
      sizeBytes = $p.sizeBytes
      gpsStatus = $p.gpsStatus
      distanceMiles = $p.distanceMiles
      dHash = $m.DHash
      sharpness = $m.Sharpness
      meanLuma = $m.MeanLuma
      darkFrac = $m.DarkFrac
      saturation = $m.Saturation
      width = $m.Width
      height = $m.Height
      qualityScore = $m.QualityScore
    }
  }

  # Sort chronologically
  $analyzed = @($analyzed | Sort-Object epochSec, fileName)

  # Cluster bursts (<= 8s apart) OR visual near-duplicates (dHash Hamming <= 10)
  $clusters = New-Object System.Collections.ArrayList
  foreach ($item in $analyzed) {
    $assigned = $null
    # Check against existing clusters (most recent first)
    for ($ci = $clusters.Count - 1; $ci -ge 0; $ci--) {
      $cl = $clusters[$ci]
      $last = $cl[$cl.Count - 1]
      $dt = [Math]::Abs($item.epochSec - $last.epochSec)
      $hdLast = [CurationHelper]::Hamming($item.dHash, $last.dHash)
      $hdFirst = [CurationHelper]::Hamming($item.dHash, $cl[0].dHash)
      if ($dt -le 8 -or $hdLast -le 10 -or $hdFirst -le 9) {
        $assigned = $cl
        break
      }
    }
    if ($null -eq $assigned) {
      $newCl = New-Object System.Collections.ArrayList
      [void]$newCl.Add($item)
      [void]$clusters.Add($newCl)
    } else {
      [void]$assigned.Add($item)
    }
  }

  $totalClusters += $clusters.Count

  # Pick best representative from each cluster
  $reps = @()
  $clusterSummaries = @()
  for ($ci = 0; $ci -lt $clusters.Count; $ci++) {
    $cl = @($clusters[$ci])
    $best = $cl | Sort-Object qualityScore -Descending | Select-Object -First 1
    $idx = $ci + 1
    $reps += [PSCustomObject]@{
      idx = $idx
      clusterSize = $cl.Count
      best = $best
      members = @($cl | ForEach-Object { $_.fileName })
    }
    $clusterSummaries += [PSCustomObject]@{
      idx = $idx
      clusterSize = $cl.Count
      repFileName = $best.fileName
      repThumbFile = $best.thumbFile
      repTime = $best.matchedLocalTime
      qualityScore = $best.qualityScore
      sharpness = $best.sharpness
      meanLuma = $best.meanLuma
      gpsStatus = $best.gpsStatus
      members = @($cl | ForEach-Object { $_.fileName })
    }
  }

  # If > 25 unique clusters, keep top 25 spread across show timeline (chronologically sorted) for contact sheet
  $sheetReps = $reps
  if ($reps.Count -gt 25) {
    $sheetReps = @($reps | Sort-Object { $_.best.qualityScore } -Descending | Select-Object -First 25 | Sort-Object idx)
  }

  $sheetPaths = @($sheetReps | ForEach-Object { $_.best.thumbPath })
  $sheetLabels = @($sheetReps | ForEach-Object {
    $t = $_.best.matchedLocalTime.Substring(11, 5)
    $burst = if ($_.clusterSize -gt 1) { " (x$($_.clusterSize))" } else { "" }
    "#$($_.idx) $t$burst"
  })
  $sheetOut = Join-Path $sheetsDir "$($show.showId).jpg"
  if ($sheetPaths.Count -gt 0) {
    [CurationHelper]::BuildContactSheet(
      "$($show.showId) | $($show.date) $($show.headliner) @ $($show.venue) ($($photos.Count) photos -> $($clusters.Count) moments, $($videos.Count) vids)",
      $sheetPaths,
      $sheetLabels,
      $sheetOut
    )
  }

  $results += [PSCustomObject]@{
    showId = $show.showId
    date = $show.date
    headliner = $show.headliner
    venue = $show.venue
    totalPhotos = $photos.Count
    totalVideos = $videos.Count
    clusterCount = $clusters.Count
    sheetPath = $sheetOut
    clusters = $clusterSummaries
    allPhotos = @($analyzed | Select-Object fileName, destRelPath, destFullPath, thumbFile, matchedLocalTime, sizeBytes, gpsStatus, distanceMiles, qualityScore, sharpness, meanLuma)
  }

  Write-Output ("  {0} | {1} {2}: {3} photos -> {4} unique moments (sheet: {5} thumbs) | {6} videos" -f $show.showId, $show.date, $show.headliner, $photos.Count, $clusters.Count, $sheetPaths.Count, $videos.Count)
}

$summaryObj = [PSCustomObject]@{
  generatedAt = (Get-Date).ToString("o")
  totalShows = $results.Count
  totalPhotos = $totalPhotos
  totalUniqueMoments = $totalClusters
  shows = $results
}

$outJson = Join-Path $outDir "curation_clusters.json"
$summaryObj | ConvertTo-Json -Depth 6 | Set-Content -Path $outJson -Encoding UTF8
Write-Output "`nDONE: $totalPhotos photos collapsed into $totalClusters unique moments across $($results.Count) shows."
Write-Output "Clusters JSON: $outJson"
Write-Output "Contact sheets: $sheetsDir"
