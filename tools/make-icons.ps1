# Regenerates the extension's PNG icons. Run from anywhere:
#   pwsh D:\tab-notes\tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\extension\icons'
New-Item -ItemType Directory -Force $out | Out-Null

function New-NoteIcon([int]$size, [string]$fill, [string]$fold, [string]$ink, [string]$path) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)

    [single]$s = $size / 16.0
    [single]$l = 1.5 * $s; [single]$t = 1.5 * $s
    [single]$r = 14.5 * $s; [single]$b = 14.5 * $s
    [single]$d = 5.0 * $s      # corner diameter
    [single]$cut = 5.0 * $s    # folded corner

    # Sheet of paper with the bottom-right corner cut off.
    $body = New-Object System.Drawing.Drawing2D.GraphicsPath
    $body.AddArc($l, $t, $d, $d, 180, 90)
    $body.AddArc($r - $d, $t, $d, $d, 270, 90)
    $body.AddLine($r, $b - $cut, $r - $cut, $b)
    $body.AddArc($l, $b - $d, $d, $d, 90, 90)
    $body.CloseFigure()
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($fill))
    $g.FillPath($brush, $body)

    # The fold.
    $foldBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($fold))
    $pts = [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF ($r - $cut), ($b - $cut)),
        (New-Object System.Drawing.PointF $r, ($b - $cut)),
        (New-Object System.Drawing.PointF ($r - $cut), $b)
    )
    $g.FillPolygon($foldBrush, $pts)

    # Lines of writing.
    $pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml($ink)), ([single](1.3 * $s))
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $g.DrawLine($pen, [single](4.5 * $s), [single](5.5 * $s), [single](11.5 * $s), [single](5.5 * $s))
    $g.DrawLine($pen, [single](4.5 * $s), [single](8.5 * $s), [single](9.0 * $s), [single](8.5 * $s))

    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

foreach ($size in 16, 32, 48, 128) {
    New-NoteIcon $size '#F4D03F' '#C9A40E' '#4A3F0A' (Join-Path $out "note-$size.png")
}
foreach ($size in 16, 32) {
    New-NoteIcon $size '#9A9A94' '#6F6F6A' '#FFFFFF' (Join-Path $out "idle-$size.png")
}
Get-ChildItem $out | Select-Object Name, Length
