# Draws a crude 3-frame stick-figure forehand swing and writes base64 JPEGs
# to tests/frames.json. Just enough to exercise the analyze pipeline.
Add-Type -AssemblyName System.Drawing

function New-Frame([double]$armAngleDeg) {
  $w = 360; $h = 480
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::White)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::Black), 6

  $cx = 180; $hipY = 300; $shY = 200; $headY = 150
  # head
  $g.DrawEllipse($pen, $cx-20, $headY-40, 40, 40)
  # spine
  $g.DrawLine($pen, $cx, $shY, $cx, $hipY)
  # legs
  $g.DrawLine($pen, $cx, $hipY, $cx-50, ($hipY+150))
  $g.DrawLine($pen, $cx, $hipY, $cx+50, ($hipY+150))
  # back arm
  $g.DrawLine($pen, $cx, $shY, $cx-60, ($shY+60))
  # front arm (swinging) + paddle
  $rad = $armAngleDeg * [Math]::PI / 180
  $ax = $cx + [Math]::Cos($rad) * 110
  $ay = $shY - [Math]::Sin($rad) * 110
  $g.DrawLine($pen, $cx, $shY, [int]$ax, [int]$ay)
  $padPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(40,120,40)), 4
  $g.DrawEllipse($padPen, [int]$ax-18, [int]$ay-28, 36, 50)

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $g.Dispose(); $bmp.Dispose(); $ms.Dispose()
  return $b64
}

$frames = @( (New-Frame 200), (New-Frame 10), (New-Frame 80) )
$json = $frames | ConvertTo-Json -Compress
Set-Content -Path (Join-Path $PSScriptRoot 'frames.json') -Value $json -Encoding ascii
Write-Output ("Wrote {0} frames to frames.json" -f $frames.Count)
