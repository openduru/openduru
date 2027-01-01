#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$OutDir = Join-Path $RepoRoot 'tests\fixtures\office\pptx'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Add-Type -AssemblyName System.Drawing

function Get-Rgb([int]$r, [int]$g, [int]$b) {
    return $r + ($g * 256) + ($b * 65536)
}

function Save-Utf8NoBom([string]$path, [string]$content) {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($path, $content, $enc)
}

function Round2([object]$v) {
    if ($null -eq $v) { return $null }
    try { return [math]::Round([double]$v, 2) } catch { return $null }
}

function Safe-Get([scriptblock]$sb, $fallback = $null) {
    try { return & $sb } catch { return $fallback }
}

function Release-Com($obj) {
    if ($null -ne $obj) {
        try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($obj) } catch {}
    }
}

# Constants
$msoTrue = -1
$msoFalse = 0
$ppLayoutBlank = 12
$ppSaveAsOpenXMLPresentation = 24
$msoTextOrientationHorizontal = 1
$msoTextOrientationVerticalFarEast = 6

$msoShapeRectangle = 1
$msoShapeRoundedRectangle = 5
$msoShapeOval = 9
$msoShapeRightArrow = 33
$msoShapeRoundedRectangularCallout = 106
$msoConnectorStraight = 1

$ppAlignLeft = 1
$ppAlignCenter = 2
$ppAlignRight = 3
$ppAlignJustify = 4
$msoAnchorTop = 1
$msoAnchorMiddle = 3
$msoAnchorBottom = 4

$ppBulletUnnumbered = 1
$ppBulletNumbered = 2

$msoAutoSizeNone = 0
$msoAutoSizeTextToFitShape = 2

$msoLineSolid = 1
$msoLineDash = 4

$msoGradientHorizontal = 1
$msoShadow21 = 21

$xlColumnClustered = 51
$xlLineMarkers = 65
$xlPie = 5

$fontMalgun = '맑은 고딕'

# Record existing POWERPNT PIDs so we only ever clean up what we launched
$existingPids = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })

function Extract-TextInfo($shape) {
    $hasTf = Safe-Get { $shape.HasTextFrame -eq $msoTrue } $false
    if (-not $hasTf) { return $null }
    $hasText = Safe-Get { $shape.TextFrame.HasText -eq $msoTrue } $false
    if (-not $hasText) { return $null }

    $tr = $shape.TextFrame.TextRange
    $fullText = Safe-Get { [string]$tr.Text } ''
    $lines = New-Object System.Collections.Generic.List[object]

    $lineCount = Safe-Get { [int]$tr.Lines().Count } 0
    for ($k = 1; $k -le $lineCount; $k++) {
        $ln = Safe-Get { $tr.Lines($k) } $null
        if ($null -eq $ln) { continue }
        $rawText = Safe-Get { [string]$ln.Text } ''
        $cleanText = $rawText.TrimEnd("`r", "`n")
        $lines.Add([ordered]@{
            index       = $k
            text        = $cleanText
            boundLeft   = Round2 (Safe-Get { $ln.BoundLeft } $null)
            boundTop    = Round2 (Safe-Get { $ln.BoundTop } $null)
            boundWidth  = Round2 (Safe-Get { $ln.BoundWidth } $null)
            boundHeight = Round2 (Safe-Get { $ln.BoundHeight } $null)
            fontName        = Safe-Get { [string]$ln.Font.Name } $null
            fontNameFarEast = Safe-Get { [string]$ln.Font.NameFarEast } $null
            fontSize        = Round2 (Safe-Get { $ln.Font.Size } $null)
            bold            = Safe-Get { ($ln.Font.Bold -eq $msoTrue) } $null
            italic          = Safe-Get { ($ln.Font.Italic -eq $msoTrue) } $null
        })
    }

    $autoSize = Safe-Get { [int]$shape.TextFrame2.AutoSize } $null
    return [ordered]@{
        text     = $fullText.TrimEnd("`r", "`n")
        autoSize = $autoSize
        lines    = $lines
    }
}

function Extract-ShapeInfo($shape) {
    $isGroup = Safe-Get { $shape.Type -eq 6 } $false
    $hasTable = Safe-Get { $shape.HasTable -eq $msoTrue } $false
    $hasChart = Safe-Get { $shape.HasChart -eq $msoTrue } $false

    $info = [ordered]@{
        name           = Safe-Get { [string]$shape.Name } ''
        id             = Safe-Get { [int]$shape.Id } $null
        type           = Safe-Get { [int]$shape.Type } $null
        left           = Round2 (Safe-Get { $shape.Left } $null)
        top            = Round2 (Safe-Get { $shape.Top } $null)
        width          = Round2 (Safe-Get { $shape.Width } $null)
        height         = Round2 (Safe-Get { $shape.Height } $null)
        rotation       = Round2 (Safe-Get { $shape.Rotation } 0)
        zOrderPosition = Safe-Get { [int]$shape.ZOrderPosition } $null
        isGroup        = $isGroup
        hasTable       = $hasTable
        hasChart       = $hasChart
    }

    $textInfo = Extract-TextInfo $shape
    if ($null -ne $textInfo) {
        $info['textInfo'] = $textInfo
    }

    if ($isGroup) {
        $children = New-Object System.Collections.Generic.List[object]
        $gc = Safe-Get { [int]$shape.GroupItems.Count } 0
        for ($i = 1; $i -le $gc; $i++) {
            $children.Add((Extract-ShapeInfo $shape.GroupItems.Item($i)))
        }
        $info['groupItems'] = $children
    }

    if ($hasTable) {
        $tbl = $shape.Table
        $rows = Safe-Get { [int]$tbl.Rows.Count } 0
        $cols = Safe-Get { [int]$tbl.Columns.Count } 0
        $cells = New-Object System.Collections.Generic.List[object]
        for ($r = 1; $r -le $rows; $r++) {
            for ($c = 1; $c -le $cols; $c++) {
                $cell = $tbl.Cell($r, $c)
                $cs = $cell.Shape
                $cells.Add([ordered]@{
                    row    = $r
                    col    = $c
                    width  = Round2 (Safe-Get { $cs.Width } $null)
                    height = Round2 (Safe-Get { $cs.Height } $null)
                    text   = (Safe-Get { [string]$cs.TextFrame.TextRange.Text } '').TrimEnd("`r", "`n")
                })
            }
        }
        $info['table'] = [ordered]@{
            rows  = $rows
            cols  = $cols
            cells = $cells
        }
    }

    if ($hasChart) {
        $info['chart'] = [ordered]@{
            chartType = Safe-Get { [int]$shape.Chart.ChartType } $null
            hasTitle  = Safe-Get { [bool]$shape.Chart.HasTitle } $null
            title     = Safe-Get { [string]$shape.Chart.ChartTitle.Text } $null
        }
    }

    return $info
}

function Set-FontMalgun($range, [double]$size = 18, [bool]$bold = $false, [bool]$italic = $false, [bool]$underline = $false, [int]$color = -1) {
    $range.Font.Name = $fontMalgun
    $range.Font.NameFarEast = $fontMalgun
    $range.Font.NameAscii = $fontMalgun
    $range.Font.Size = $size
    $range.Font.Bold = if ($bold) { $msoTrue } else { $msoFalse }
    $range.Font.Italic = if ($italic) { $msoTrue } else { $msoFalse }
    $range.Font.Underline = if ($underline) { $msoTrue } else { $msoFalse }
    if ($color -ge 0) {
        $range.Font.Color.RGB = $color
    }
}

function Add-Label($slide, [string]$text, [double]$left, [double]$top, [double]$width, [double]$height, [double]$size = 14, [bool]$bold = $false, [int]$color = -1) {
    $tb = $slide.Shapes.AddTextbox($msoTextOrientationHorizontal, $left, $top, $width, $height)
    $tb.TextFrame.WordWrap = $msoTrue
    $tr = $tb.TextFrame.TextRange
    $tr.Text = $text
    if ($color -lt 0) { $color = Get-Rgb 34 34 34 }
    Set-FontMalgun $tr $size $bold $false $false $color
    return $tb
}

function Export-And-Measure($ppt, $pres, [string]$stem, [string]$officeVersion, [string]$officeBuild, [hashtable]$extraMeta = $null) {
    $pptxPath = Join-Path $OutDir "$stem.pptx"
    $jsonPath = Join-Path $OutDir "$stem.json"

    $pres.SaveAs($pptxPath, $ppSaveAsOpenXMLPresentation)

    $sw = [double]$pres.PageSetup.SlideWidth
    $sh = [double]$pres.PageSetup.SlideHeight
    $exportW = 1920
    $exportH = [int][math]::Round($exportW * $sh / $sw)

    $slidesData = New-Object System.Collections.Generic.List[object]
    $slideCount = [int]$pres.Slides.Count
    for ($i = 1; $i -le $slideCount; $i++) {
        $slide = $pres.Slides.Item($i)
        $pngPath = Join-Path $OutDir "$stem.slide$i.png"
        $slide.Export($pngPath, 'PNG', $exportW, $exportH)

        $shapesData = New-Object System.Collections.Generic.List[object]
        $sc = [int]$slide.Shapes.Count
        for ($j = 1; $j -le $sc; $j++) {
            $shp = $slide.Shapes.Item($j)
            $shapesData.Add((Extract-ShapeInfo $shp))
        }

        $slidesData.Add([ordered]@{
            index  = $i
            png    = "$stem.slide$i.png"
            exportWidthPx  = $exportW
            exportHeightPx = $exportH
            shapes = $shapesData
        })
    }

    $doc = [ordered]@{
        file          = "$stem.pptx"
        officeVersion = $officeVersion
        officeBuild   = $officeBuild
        unit          = 'pt'
        slideWidth    = Round2 $sw
        slideHeight   = Round2 $sh
        slideCount    = $slideCount
        slides        = $slidesData
    }
    if ($null -ne $extraMeta) {
        foreach ($k in $extraMeta.Keys) {
            $doc[$k] = $extraMeta[$k]
        }
    }

    $json = $doc | ConvertTo-Json -Depth 12
    Save-Utf8NoBom $jsonPath $json

    $pres.Close()
    Release-Com $pres
    Write-Host "[PPTX] $stem 완료 ($slideCount 장, ${exportW}x${exportH}px)"
}

function Create-SyntheticImage([string]$pngPath) {
    $bmp = New-Object System.Drawing.Bitmap(400, 300)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    # Background gradient
    $rect = New-Object System.Drawing.Rectangle(0, 0, 400, 300)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(230, 242, 255),
        [System.Drawing.Color]::FromArgb(180, 215, 250),
        45
    )
    $g.FillRectangle($bgBrush, $rect)

    # Border
    $penBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(40, 80, 140), 6)
    $g.DrawRectangle($penBorder, 3, 3, 394, 294)

    # Shapes inside picture: sun/circle, mountain/polygon, bar blocks
    $sunBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 180, 40))
    $g.FillEllipse($sunBrush, 270, 35, 78, 78)

    $mtn1Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(55, 120, 100))
    $pts1 = [System.Drawing.Point[]]@(
        (New-Object System.Drawing.Point(20, 265)),
        (New-Object System.Drawing.Point(145, 110)),
        (New-Object System.Drawing.Point(270, 265))
    )
    $g.FillPolygon($mtn1Brush, $pts1)

    $mtn2Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(90, 155, 125))
    $pts2 = [System.Drawing.Point[]]@(
        (New-Object System.Drawing.Point(160, 265)),
        (New-Object System.Drawing.Point(275, 145)),
        (New-Object System.Drawing.Point(380, 265))
    )
    $g.FillPolygon($mtn2Brush, $pts2)

    $accentBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(215, 75, 75))
    $g.FillRectangle($accentBrush, 28, 28, 56, 56)

    $font = New-Object System.Drawing.Font('Arial', 16, [System.Drawing.FontStyle]::Bold)
    $txtBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(20, 40, 70))
    $g.DrawString('SAMPLE 400x300', $font, $txtBrush, 96, 42)

    $bmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $txtBrush.Dispose(); $font.Dispose(); $accentBrush.Dispose()
    $mtn2Brush.Dispose(); $mtn1Brush.Dispose(); $sunBrush.Dispose()
    $penBorder.Dispose(); $bgBrush.Dispose(); $g.Dispose(); $bmp.Dispose()
}

$ppt = $null
$tempImg = $null
try {
    $ppt = New-Object -ComObject PowerPoint.Application
    # Keep window visible so PowerPoint calculates accurate TextRange.Lines Bound* metrics
    $ppt.Visible = $msoTrue
    $ppt.DisplayAlerts = 1  # ppAlertsNone

    $officeVersion = [string]$ppt.Version
    $officeBuild = [string]$ppt.Build
    Write-Host "PowerPoint COM Version=$officeVersion, Build=$officeBuild"

    function New-WidescreenPres() {
        $p = $ppt.Presentations.Add($msoTrue)
        $p.PageSetup.SlideWidth = 960
        $p.PageSetup.SlideHeight = 540
        return $p
    }

    # ---------------------------------------------------------
    # 01-text
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    $title = Add-Label $s '가상 보고서 제목: 맑은 고딕 글자 시험' 48 36 864 60 36 $true (Get-Rgb 24 48 96)
    $title.Name = '제목상자'

    $body = $s.Shapes.AddTextbox($msoTextOrientationHorizontal, 48, 120, 864, 340)
    $body.Name = '본문상자'
    $body.Line.Visible = $msoTrue
    $body.Line.ForeColor.RGB = Get-Rgb 180 190 210
    $body.TextFrame.WordWrap = $msoTrue

    $lines01 = @(
        @{ txt = "굵은 글씨 24pt 파란색 — 가나다라마바사 ABC 1234`r"; sz = 24; b = $true; it = $false; ul = $false; col = (Get-Rgb 20 90 200) },
        @{ txt = "기울임 글씨 18pt 빨간색 — 가상 문장입니다. Italic Test 5678`r"; sz = 18; b = $false; it = $true; ul = $false; col = (Get-Rgb 190 40 40) },
        @{ txt = "밑줄 글씨 14pt 초록색 — 항목별 확인용 문장입니다. Underline 90`r"; sz = 14; b = $false; it = $false; ul = $true; col = (Get-Rgb 30 140 70) },
        @{ txt = "보통 글씨 11pt 진회색 — 작은 크기와 행 간격을 살피기 위한 가상 본문입니다. 0123456789"; sz = 11; b = $false; it = $false; ul = $false; col = (Get-Rgb 60 60 60) }
    )
    $tr = $body.TextFrame.TextRange
    $tr.Text = ($lines01 | ForEach-Object { $_.txt }) -join ''
    $pos = 1
    foreach ($seg in $lines01) {
        $len = $seg.txt.Length
        $rng = $tr.Characters($pos, $len)
        Set-FontMalgun $rng $seg.sz $seg.b $seg.it $seg.ul $seg.col
        $pos += $len
    }
    Export-And-Measure $ppt $pres '01-text' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 02-wrap
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    $hdr = Add-Label $s '줄 바꿈 및 줄 간격 세 가지 시험 (가상 문장)' 48 24 864 40 24 $true (Get-Rgb 24 48 96)
    $hdr.Name = '제목'

    $longText = '동해물과 가상 산맥 사이로 흐르는 작은 하천의 유량은 2026년 1월 15일 기준 123.45 L/s였으며, Test-A20 모듈과 Sample_09 장치에서 측정한 평균 수온은 14.8℃로 기록되었습니다. 긴 한글 문단과 영어 및 숫자 문자열이 섞였을 때 정품 파워포인트가 어느 단어에서 줄을 바꾸는지 비교하기 위한 지어낸 글입니다.'
    $spacings = @(
        @{ label = '줄 간격 1.0배'; val = 1.0; left = 48 },
        @{ label = '줄 간격 1.3배'; val = 1.3; left = 348 },
        @{ label = '줄 간격 1.8배'; val = 1.8; left = 648 }
    )
    foreach ($sp in $spacings) {
        $lbl = Add-Label $s $sp.label $sp.left 82 264 28 14 $true (Get-Rgb 60 60 60)
        $lbl.Name = "라벨_$($sp.val)"

        $box = $s.Shapes.AddTextbox($msoTextOrientationHorizontal, $sp.left, 114, 264, 370)
        $box.Name = "줄간격_$($sp.val)"
        $box.Line.Visible = $msoTrue
        $box.Line.ForeColor.RGB = Get-Rgb 100 130 175
        $box.Line.Weight = 1.0
        $box.TextFrame.WordWrap = $msoTrue
        $tr = $box.TextFrame.TextRange
        $tr.Text = $longText
        Set-FontMalgun $tr 14 $false $false $false (Get-Rgb 34 34 34)
        $tr.ParagraphFormat.LineRuleWithin = $msoTrue
        $tr.ParagraphFormat.SpaceWithin = $sp.val
    }
    Export-And-Measure $ppt $pres '02-wrap' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 03-bullets
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '글머리표와 번호 3단계 들여쓰기 시험' 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    $bItems = @(
        @{ lvl = 1; txt = '첫 번째 가상 대항목' },
        @{ lvl = 2; txt = '하위 중항목 가' },
        @{ lvl = 3; txt = '세부 소항목 1' },
        @{ lvl = 3; txt = '세부 소항목 2' },
        @{ lvl = 2; txt = '하위 중항목 나' },
        @{ lvl = 1; txt = '두 번째 가상 대항목' },
        @{ lvl = 2; txt = '하위 중항목 다' }
    )

    $leftBox = $s.Shapes.AddTextbox($msoTextOrientationHorizontal, 48, 88, 410, 400)
    $leftBox.Name = '글머리표_상자'
    $leftBox.Line.Visible = $msoTrue
    $leftBox.Line.ForeColor.RGB = Get-Rgb 160 175 200
    $trL = $leftBox.TextFrame.TextRange
    $trL.Text = ($bItems | ForEach-Object { $_.txt }) -join "`r"
    Set-FontMalgun $trL 18 $false $false $false (Get-Rgb 34 34 34)
    for ($k = 1; $k -le $bItems.Count; $k++) {
        $p = $trL.Paragraphs($k)
        $p.IndentLevel = $bItems[$k - 1].lvl
        $p.ParagraphFormat.Bullet.Visible = $msoTrue
        $p.ParagraphFormat.Bullet.Type = $ppBulletUnnumbered
        $p.ParagraphFormat.SpaceAfter = 6
    }

    $rightBox = $s.Shapes.AddTextbox($msoTextOrientationHorizontal, 502, 88, 410, 400)
    $rightBox.Name = '번호목록_상자'
    $rightBox.Line.Visible = $msoTrue
    $rightBox.Line.ForeColor.RGB = Get-Rgb 160 175 200
    $trR = $rightBox.TextFrame.TextRange
    $trR.Text = ($bItems | ForEach-Object { $_.txt }) -join "`r"
    Set-FontMalgun $trR 18 $false $false $false (Get-Rgb 34 34 34)
    for ($k = 1; $k -le $bItems.Count; $k++) {
        $p = $trR.Paragraphs($k)
        $p.IndentLevel = $bItems[$k - 1].lvl
        $p.ParagraphFormat.Bullet.Visible = $msoTrue
        $p.ParagraphFormat.Bullet.Type = $ppBulletNumbered
        $p.ParagraphFormat.SpaceAfter = 6
    }
    Export-And-Measure $ppt $pres '03-bullets' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 04-align
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '가로·세로 맞춤 및 세로쓰기 시험' 48 20 864 38 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    $hAligns = @(
        @{ name = '왼쪽맞춤'; al = $ppAlignLeft; top = 74; txt = '왼쪽 맞춤입니다. 짧은 줄과 긴 가상 문장을 함께 두어 정렬 차이를 봅니다.' },
        @{ name = '가운데맞춤'; al = $ppAlignCenter; top = 176; txt = '가운데 맞춤입니다. 짧은 줄과 긴 가상 문장을 함께 두어 정렬 차이를 봅니다.' },
        @{ name = '오른쪽맞춤'; al = $ppAlignRight; top = 278; txt = '오른쪽 맞춤입니다. 짧은 줄과 긴 가상 문장을 함께 두어 정렬 차이를 봅니다.' },
        @{ name = '양쪽맞춤'; al = $ppAlignJustify; top = 380; txt = '양쪽 맞춤입니다. 여러 어절로 이루어진 지어낸 긴 문장을 넣어 왼쪽과 오른쪽 끝선이 어떻게 맞추어지는지 확인하는 시험 상자입니다.' }
    )
    foreach ($ha in $hAligns) {
        $box = $s.Shapes.AddShape($msoShapeRectangle, 48, $ha.top, 430, 86)
        $box.Name = $ha.name
        $box.Fill.ForeColor.RGB = Get-Rgb 244 247 252
        $box.Line.ForeColor.RGB = Get-Rgb 100 130 175
        $box.TextFrame.WordWrap = $msoTrue
        $tr = $box.TextFrame.TextRange
        $tr.Text = $ha.txt
        Set-FontMalgun $tr 14 $false $false $false (Get-Rgb 34 34 34)
        $tr.ParagraphFormat.Alignment = $ha.al
    }

    $vAligns = @(
        @{ name = '위맞춤'; anchor = $msoAnchorTop; left = 508; txt = "위 맞춤`r(Top)" },
        @{ name = '중간맞춤'; anchor = $msoAnchorMiddle; left = 626; txt = "중간 맞춤`r(Middle)" },
        @{ name = '아래맞춤'; anchor = $msoAnchorBottom; left = 744; txt = "아래 맞춤`r(Bottom)" }
    )
    foreach ($va in $vAligns) {
        $box = $s.Shapes.AddShape($msoShapeRectangle, $va.left, 74, 108, 392)
        $box.Name = $va.name
        $box.Fill.ForeColor.RGB = Get-Rgb 249 245 235
        $box.Line.ForeColor.RGB = Get-Rgb 180 140 70
        $box.TextFrame.VerticalAnchor = $va.anchor
        $tr = $box.TextFrame.TextRange
        $tr.Text = $va.txt
        Set-FontMalgun $tr 14 $false $false $false (Get-Rgb 40 40 40)
        $tr.ParagraphFormat.Alignment = $ppAlignCenter
    }

    $vText = $s.Shapes.AddShape($msoShapeRectangle, 866, 74, 60, 392)
    $vText.Name = '세로쓰기'
    $vText.Fill.ForeColor.RGB = Get-Rgb 238 248 240
    $vText.Line.ForeColor.RGB = Get-Rgb 70 150 90
    $vText.TextFrame.Orientation = $msoTextOrientationVerticalFarEast
    $vText.TextFrame.VerticalAnchor = $msoAnchorMiddle
    $trV = $vText.TextFrame.TextRange
    $trV.Text = '세로쓰기 시험 가나다라'
    Set-FontMalgun $trV 16 $true $false $false (Get-Rgb 30 90 45)
    $trV.ParagraphFormat.Alignment = $ppAlignCenter

    Export-And-Measure $ppt $pres '04-align' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 05-autofit
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '글이 상자보다 많을 때 크기 자동 맞춤 비교' 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    $overflowText = '이 문장은 가상 시험을 위해 일부러 상자 높이보다 훨씬 길게 작성된 본문입니다. 왼쪽 상자는 자동 맞춤이 켜져 있어 글자 크기가 줄어들며, 오른쪽 상자는 자동 맞춤이 꺼져 있어 원래 22pt 크기를 유지한 채 상자 밖으로 넘칩니다. 첫째 줄, 둘째 줄, 셋째 줄, 넷째 줄, 다섯째 줄, 여섯째 줄, 일곱째 줄까지 이어집니다. 마지막 가상 확인 문장입니다. 12345 67890.'

    (Add-Label $s '자동 맞춤 켬 (Shrink Text on Overflow)' 48 82 400 28 15 $true (Get-Rgb 25 110 55)).Name = '라벨_켬'
    $fitOn = $s.Shapes.AddShape($msoShapeRectangle, 48, 175, 400, 175)
    $fitOn.Name = '자동맞춤_켬'
    $fitOn.Fill.ForeColor.RGB = Get-Rgb 240 250 242
    $fitOn.Line.ForeColor.RGB = Get-Rgb 45 145 75
    $fitOn.TextFrame.WordWrap = $msoTrue
    $fitOn.TextFrame.TextRange.Text = $overflowText
    Set-FontMalgun $fitOn.TextFrame.TextRange 22 $false $false $false (Get-Rgb 30 30 30)
    $fitOn.TextFrame2.AutoSize = $msoAutoSizeTextToFitShape

    (Add-Label $s '자동 맞춤 끔 (No AutoFit)' 512 82 400 28 15 $true (Get-Rgb 175 50 50)).Name = '라벨_끔'
    $fitOff = $s.Shapes.AddShape($msoShapeRectangle, 512, 175, 400, 175)
    $fitOff.Name = '자동맞춤_끔'
    $fitOff.Fill.ForeColor.RGB = Get-Rgb 252 242 242
    $fitOff.Line.ForeColor.RGB = Get-Rgb 190 65 65
    $fitOff.TextFrame.WordWrap = $msoTrue
    $fitOff.TextFrame.TextRange.Text = $overflowText
    Set-FontMalgun $fitOff.TextFrame.TextRange 22 $false $false $false (Get-Rgb 30 30 30)
    $fitOff.TextFrame2.AutoSize = $msoAutoSizeNone

    Export-And-Measure $ppt $pres '05-autofit' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 06-shapes
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '기본 도형·채우기·테두리·그림자·회전·연결선 시험' 48 22 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    $r1 = $s.Shapes.AddShape($msoShapeRectangle, 60, 95, 160, 95)
    $r1.Name = '네모_단색'
    $r1.Fill.Solid()
    $r1.Fill.ForeColor.RGB = Get-Rgb 70 130 210
    $r1.Line.Weight = 2.5
    $r1.Line.ForeColor.RGB = Get-Rgb 25 55 110
    $r1.TextFrame.TextRange.Text = '네모'
    Set-FontMalgun $r1.TextFrame.TextRange 16 $true $false $false (Get-Rgb 255 255 255)

    $r2 = $s.Shapes.AddShape($msoShapeRoundedRectangle, 270, 95, 180, 95)
    $r2.Name = '둥근네모_그러데이션'
    $r2.Fill.TwoColorGradient($msoGradientHorizontal, 1)
    $r2.Fill.ForeColor.RGB = Get-Rgb 45 160 130
    $r2.Fill.BackColor.RGB = Get-Rgb 160 225 190
    $r2.Line.Weight = 2.0
    $r2.Line.DashStyle = $msoLineDash
    $r2.Line.ForeColor.RGB = Get-Rgb 20 95 70
    $r2.Shadow.Type = $msoShadow21
    $r2.TextFrame.TextRange.Text = '둥근 네모'
    Set-FontMalgun $r2.TextFrame.TextRange 16 $true $false $false (Get-Rgb 20 45 35)

    $r3 = $s.Shapes.AddShape($msoShapeOval, 500, 90, 140, 110)
    $r3.Name = '원_그림자'
    $r3.Fill.Solid()
    $r3.Fill.ForeColor.RGB = Get-Rgb 245 170 55
    $r3.Line.Weight = 3.0
    $r3.Line.ForeColor.RGB = Get-Rgb 165 95 15
    $r3.Shadow.Type = $msoShadow21
    $r3.TextFrame.TextRange.Text = '원'
    Set-FontMalgun $r3.TextFrame.TextRange 18 $true $false $false (Get-Rgb 60 35 5)

    $r4 = $s.Shapes.AddShape($msoShapeRightArrow, 695, 105, 195, 80)
    $r4.Name = '화살표'
    $r4.Fill.Solid()
    $r4.Fill.ForeColor.RGB = Get-Rgb 215 80 80
    $r4.Line.Weight = 1.5
    $r4.Line.ForeColor.RGB = Get-Rgb 120 30 30
    $r4.TextFrame.TextRange.Text = '화살표'
    Set-FontMalgun $r4.TextFrame.TextRange 15 $true $false $false (Get-Rgb 255 255 255)

    $r5 = $s.Shapes.AddShape($msoShapeRoundedRectangularCallout, 85, 290, 210, 120)
    $r5.Name = '말풍선'
    $r5.Fill.Solid()
    $r5.Fill.ForeColor.RGB = Get-Rgb 235 225 250
    $r5.Line.Weight = 2.0
    $r5.Line.ForeColor.RGB = Get-Rgb 105 70 165
    $r5.TextFrame.TextRange.Text = '가상 말풍선 안내 글입니다.'
    Set-FontMalgun $r5.TextFrame.TextRange 14 $false $false $false (Get-Rgb 55 30 95)

    $r6 = $s.Shapes.AddShape($msoShapeRectangle, 400, 305, 180, 90)
    $r6.Name = '네모_회전25'
    $r6.Fill.Solid()
    $r6.Fill.ForeColor.RGB = Get-Rgb 100 180 220
    $r6.Line.Weight = 2.0
    $r6.Line.ForeColor.RGB = Get-Rgb 35 90 130
    $r6.Rotation = 25
    $r6.TextFrame.TextRange.Text = '회전 +25°'
    Set-FontMalgun $r6.TextFrame.TextRange 16 $true $false $false (Get-Rgb 20 40 60)

    $r7 = $s.Shapes.AddShape($msoShapeRoundedRectangle, 690, 305, 190, 90)
    $r7.Name = '둥근네모_회전음수'
    $r7.Fill.Solid()
    $r7.Fill.ForeColor.RGB = Get-Rgb 180 215 110
    $r7.Line.Weight = 2.0
    $r7.Line.ForeColor.RGB = Get-Rgb 85 115 35
    $r7.Rotation = -15
    $r7.TextFrame.TextRange.Text = '회전 -15°'
    Set-FontMalgun $r7.TextFrame.TextRange 16 $true $false $false (Get-Rgb 40 55 15)

    $conn = $s.Shapes.AddConnector($msoConnectorStraight, 220, 142, 270, 142)
    $conn.Name = '연결선_직선'
    $conn.Line.Weight = 2.5
    $conn.Line.ForeColor.RGB = Get-Rgb 50 50 50
    $conn.Line.EndArrowheadStyle = 2  # msoArrowheadTriangle

    Export-And-Measure $ppt $pres '06-shapes' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 07-table
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '표·병합 칸·칸 색·테두리 시험' 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    $tShape = $s.Shapes.AddTable(4, 4, 60, 100, 840, 340)
    $tShape.Name = '시험표'
    $tbl = $tShape.Table

    $colWidths = @(180, 220, 220, 220)
    for ($c = 1; $c -le 4; $c++) {
        $tbl.Columns.Item($c).Width = $colWidths[$c - 1]
    }
    $rowHeights = @(58, 94, 94, 94)
    for ($r = 1; $r -le 4; $r++) {
        $tbl.Rows.Item($r).Height = $rowHeights[$r - 1]
    }

    # Merge header C1:D1 (horizontal) and row A3:A4 (vertical)
    $tbl.Cell(1, 3).Merge($tbl.Cell(1, 4))
    $tbl.Cell(3, 1).Merge($tbl.Cell(4, 1))

    $data07 = @(
        @{ r = 1; c = 1; txt = '구분'; bg = (Get-Rgb 45 78 130); fg = (Get-Rgb 255 255 255); b = $true },
        @{ r = 1; c = 2; txt = '항목'; bg = (Get-Rgb 45 78 130); fg = (Get-Rgb 255 255 255); b = $true },
        @{ r = 1; c = 3; txt = '측정 결과 (가로 병합)'; bg = (Get-Rgb 45 78 130); fg = (Get-Rgb 255 255 255); b = $true },
        @{ r = 2; c = 1; txt = '1그룹'; bg = (Get-Rgb 230 238 250); fg = (Get-Rgb 30 30 30); b = $true },
        @{ r = 2; c = 2; txt = '가상 물품 A'; bg = (Get-Rgb 255 255 255); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 2; c = 3; txt = '120'; bg = (Get-Rgb 255 255 255); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 2; c = 4; txt = '정상'; bg = (Get-Rgb 232 246 234); fg = (Get-Rgb 25 110 45); b = $true },
        @{ r = 3; c = 1; txt = "2그룹`r(세로 병합)"; bg = (Get-Rgb 248 238 220); fg = (Get-Rgb 60 40 15); b = $true },
        @{ r = 3; c = 2; txt = '가상 물품 B'; bg = (Get-Rgb 248 250 253); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 3; c = 3; txt = '85'; bg = (Get-Rgb 248 250 253); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 3; c = 4; txt = '점검'; bg = (Get-Rgb 252 243 220); fg = (Get-Rgb 145 95 10); b = $true },
        @{ r = 4; c = 2; txt = '가상 물품 C'; bg = (Get-Rgb 255 255 255); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 4; c = 3; txt = '240'; bg = (Get-Rgb 255 255 255); fg = (Get-Rgb 30 30 30); b = $false },
        @{ r = 4; c = 4; txt = '완료'; bg = (Get-Rgb 232 246 234); fg = (Get-Rgb 25 110 45); b = $true }
    )
    foreach ($d in $data07) {
        $cs = $tbl.Cell($d.r, $d.c).Shape
        $cs.Fill.Solid()
        $cs.Fill.ForeColor.RGB = $d.bg
        $cs.TextFrame.VerticalAnchor = $msoAnchorMiddle
        $tr = $cs.TextFrame.TextRange
        $tr.Text = $d.txt
        Set-FontMalgun $tr 15 $d.b $false $false $d.fg
        $tr.ParagraphFormat.Alignment = $ppAlignCenter
    }
    # Explicit borders on every cell (top/bottom/left/right = 1..4)
    for ($r = 1; $r -le 4; $r++) {
        for ($c = 1; $c -le 4; $c++) {
            $cell = $tbl.Cell($r, $c)
            foreach ($edge in 1..4) {
                $bdr = $cell.Borders.Item($edge)
                $bdr.Visible = $msoTrue
                $bdr.ForeColor.RGB = if ($r -eq 1 -and $edge -eq 4) { Get-Rgb 20 40 80 } else { Get-Rgb 100 120 150 }
                $bdr.Weight = if ($r -eq 1 -and $edge -eq 4) { 2.5 } else { 1.0 }
            }
        }
    }

    Export-And-Measure $ppt $pres '07-table' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 08-picture
    # ---------------------------------------------------------
    $tempImg = Join-Path $env:TEMP 'openduru-sample-pic.png'
    Create-SyntheticImage $tempImg

    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '그림(직접 제작)·자르기·투명도 시험' 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    (Add-Label $s '원본 그림 (400x300 px)' 48 92 260 28 14 $true).Name = '라벨_원본'
    $pic1 = $s.Shapes.AddPicture($tempImg, $msoFalse, $msoTrue, 48, 126, 260, 195)
    $pic1.Name = '그림_원본'

    (Add-Label $s '자르기 적용 (좌·우·상·하)' 350 92 260 28 14 $true).Name = '라벨_자르기'
    $pic2 = $s.Shapes.AddPicture($tempImg, $msoFalse, $msoTrue, 350, 126, 260, 195)
    $pic2.Name = '그림_자르기'
    $pic2.PictureFormat.CropLeft = 36
    $pic2.PictureFormat.CropRight = 48
    $pic2.PictureFormat.CropTop = 28
    $pic2.PictureFormat.CropBottom = 20

    (Add-Label $s '투명도 50% (도형 채우기 그림)' 652 92 260 28 14 $true).Name = '라벨_투명도'
    $bgBar = $s.Shapes.AddShape($msoShapeRectangle, 652, 195, 260, 56)
    $bgBar.Name = '배경막대_투명확인'
    $bgBar.Fill.Solid()
    $bgBar.Fill.ForeColor.RGB = Get-Rgb 220 65 65
    $bgBar.Line.Visible = $msoFalse

    $pic3 = $s.Shapes.AddShape($msoShapeRectangle, 652, 126, 260, 195)
    $pic3.Name = '그림_투명도50'
    $pic3.Line.Visible = $msoTrue
    $pic3.Line.ForeColor.RGB = Get-Rgb 60 80 110
    $pic3.Fill.UserPicture($tempImg)
    $pic3.Fill.Transparency = 0.5

    $picMeta = @{
        transparencyMethod = 'Shape.Fill.UserPicture + Shape.Fill.Transparency = 0.5'
        cropPoints = @{ left = 36; right = 48; top = 28; bottom = 20 }
    }
    Export-And-Measure $ppt $pres '08-picture' $officeVersion $officeBuild $picMeta

    # ---------------------------------------------------------
    # 09-master
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $master = $pres.SlideMaster
    # Theme accent colors
    $master.Theme.ThemeColorScheme.Colors(5).RGB = Get-Rgb 32 94 148   # accent1
    $master.Theme.ThemeColorScheme.Colors(6).RGB = Get-Rgb 224 128 42  # accent2

    # Master banner shape
    $mBar = $master.Shapes.AddShape($msoShapeRectangle, 0, 0, 960, 18)
    $mBar.Name = '마스터_상단띠'
    $mBar.Fill.Solid()
    $mBar.Fill.ForeColor.RGB = Get-Rgb 32 94 148
    $mBar.Line.Visible = $msoFalse

    $mBadge = $master.Shapes.AddShape($msoShapeRoundedRectangle, 815, 28, 115, 28)
    $mBadge.Name = '마스터_배지'
    $mBadge.Fill.Solid()
    $mBadge.Fill.ForeColor.RGB = Get-Rgb 224 128 42
    $mBadge.Line.Visible = $msoFalse
    $mBadge.TextFrame.TextRange.Text = '가상 마스터'
    Set-FontMalgun $mBadge.TextFrame.TextRange 11 $true $false $false (Get-Rgb 255 255 255)

    for ($si = 1; $si -le 2; $si++) {
        $s = $pres.Slides.Add($si, $ppLayoutBlank)
        $s.HeadersFooters.Footer.Visible = $msoTrue
        $s.HeadersFooters.Footer.Text = '가상 문서 바닥글 — 오픈두루 시험용'
        $s.HeadersFooters.SlideNumber.Visible = $msoTrue

        $t = Add-Label $s "마스터·테마·바닥글 슬라이드 $si" 48 64 760 46 28 $true (Get-Rgb 32 94 148)
        $t.Name = "제목_$si"
        $b = Add-Label $s "이 슬라이드는 슬라이드 마스터의 상단 띠·배지, 사용자 지정 테마 색, 바닥글과 쪽 번호가 어떻게 그려지는지 확인하기 위한 $si 번째 가상 슬라이드입니다." 48 140 840 160 18 $false (Get-Rgb 45 45 45)
        $b.Name = "본문_$si"
    }
    Export-And-Measure $ppt $pres '09-master' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 10-chart
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $chartSpecs = @(
        @{ slide = 1; type = $xlColumnClustered; title = '가상 분기별 수치 (막대 차트)' },
        @{ slide = 2; type = $xlLineMarkers;     title = '가상 분기별 추이 (꺾은선 차트)' },
        @{ slide = 3; type = $xlPie;             title = '가상 항목별 비중 (원 차트)' }
    )
    foreach ($cs in $chartSpecs) {
        $s = $pres.Slides.Add($cs.slide, $ppLayoutBlank)
        (Add-Label $s $cs.title 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = "제목_$($cs.slide)"
        $cShape = $s.Shapes.AddChart2(-1, $cs.type, 100, 88, 760, 390)
        $cShape.Name = "차트_$($cs.slide)"
        $chart = $cShape.Chart
        $chart.HasTitle = $true
        $chart.ChartTitle.Text = $cs.title

        $wb = $chart.ChartData.Workbook
        $ws = $wb.Worksheets.Item(1)
        $ws.Cells.Clear()
        $ws.Cells.Item(1, 1).Value2 = '분기'
        $ws.Cells.Item(1, 2).Value2 = '항목가'
        $ws.Cells.Item(2, 1).Value2 = '1분기'; $ws.Cells.Item(2, 2).Value2 = 24
        $ws.Cells.Item(3, 1).Value2 = '2분기'; $ws.Cells.Item(3, 2).Value2 = 38
        $ws.Cells.Item(4, 1).Value2 = '3분기'; $ws.Cells.Item(4, 2).Value2 = 29
        $ws.Cells.Item(5, 1).Value2 = '4분기'; $ws.Cells.Item(5, 2).Value2 = 45

        if ($cs.type -ne $xlPie) {
            $ws.Cells.Item(1, 3).Value2 = '항목나'
            $ws.Cells.Item(2, 3).Value2 = 18
            $ws.Cells.Item(3, 3).Value2 = 31
            $ws.Cells.Item(4, 3).Value2 = 42
            $ws.Cells.Item(5, 3).Value2 = 36
            $chart.SetSourceData("='$($ws.Name)'!`$A`$1:`$C`$5")
        } else {
            $chart.SetSourceData("='$($ws.Name)'!`$A`$1:`$B`$5")
        }
        $wb.Close($true)
        Release-Com $ws
        Release-Com $wb
    }
    Export-And-Measure $ppt $pres '10-chart' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 11-group
    # ---------------------------------------------------------
    $pres = New-WidescreenPres
    $s = $pres.Slides.Add(1, $ppLayoutBlank)
    (Add-Label $s '겹친 순서 및 묶은 도형 시험' 48 24 864 40 24 $true (Get-Rgb 24 48 96)).Name = '제목'

    # Overlapping stack (explicit z-order)
    (Add-Label $s '겹친 도형 3개 (뒤 → 앞)' 60 88 300 28 15 $true).Name = '라벨_겹침'
    $z1 = $s.Shapes.AddShape($msoShapeRectangle, 80, 140, 190, 150)
    $z1.Name = '겹침_1_맨뒤'
    $z1.Fill.Solid(); $z1.Fill.ForeColor.RGB = Get-Rgb 65 120 200
    $z1.TextFrame.TextRange.Text = '1 (뒤)'
    Set-FontMalgun $z1.TextFrame.TextRange 18 $true $false $false (Get-Rgb 255 255 255)

    $z2 = $s.Shapes.AddShape($msoShapeOval, 150, 195, 190, 150)
    $z2.Name = '겹침_2_중간'
    $z2.Fill.Solid(); $z2.Fill.ForeColor.RGB = Get-Rgb 240 175 55; $z2.Fill.Transparency = 0.2
    $z2.TextFrame.TextRange.Text = '2 (중간)'
    Set-FontMalgun $z2.TextFrame.TextRange 18 $true $false $false (Get-Rgb 40 25 5)

    $z3 = $s.Shapes.AddShape($msoShapeRoundedRectangle, 220, 250, 190, 150)
    $z3.Name = '겹침_3_맨앞'
    $z3.Fill.Solid(); $z3.Fill.ForeColor.RGB = Get-Rgb 205 70 80; $z3.Fill.Transparency = 0.15
    $z3.TextFrame.TextRange.Text = '3 (앞)'
    Set-FontMalgun $z3.TextFrame.TextRange 18 $true $false $false (Get-Rgb 255 255 255)

    # Grouped shape
    (Add-Label $s '묶은 도형 (그룹 회전 10°)' 530 88 320 28 15 $true).Name = '라벨_묶음'
    $g1 = $s.Shapes.AddShape($msoShapeRectangle, 540, 150, 260, 170)
    $g1.Name = '그룹내_바탕'
    $g1.Fill.Solid(); $g1.Fill.ForeColor.RGB = Get-Rgb 228 242 232
    $g1.Line.Weight = 2.0; $g1.Line.ForeColor.RGB = Get-Rgb 45 125 70

    $g2 = $s.Shapes.AddShape($msoShapeOval, 565, 180, 95, 95)
    $g2.Name = '그룹내_원'
    $g2.Fill.Solid(); $g2.Fill.ForeColor.RGB = Get-Rgb 55 155 90
    $g2.Line.Visible = $msoFalse

    $g3 = $s.Shapes.AddTextbox($msoTextOrientationHorizontal, 675, 195, 115, 70)
    $g3.Name = '그룹내_글'
    $g3.TextFrame.TextRange.Text = "묶인 도형`r예시 글"
    Set-FontMalgun $g3.TextFrame.TextRange 15 $true $false $false (Get-Rgb 25 70 40)

    $grp = $s.Shapes.Range(@('그룹내_바탕', '그룹내_원', '그룹내_글')).Group()
    $grp.Name = '묶음_도형'
    $grp.Rotation = 10

    Export-And-Measure $ppt $pres '11-group' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 12-sizes (4:3)
    # ---------------------------------------------------------
    $pres = $ppt.Presentations.Add($msoTrue)
    $pres.PageSetup.SlideWidth = 720
    $pres.PageSetup.SlideHeight = 540
    $s = $pres.Slides.Add(1, $ppLayoutBlank)

    $border = $s.Shapes.AddShape($msoShapeRectangle, 18, 18, 684, 504)
    $border.Name = '외곽테두리'
    $border.Fill.Visible = $msoFalse
    $border.Line.Weight = 3.0
    $border.Line.ForeColor.RGB = Get-Rgb 40 90 160

    $center = $s.Shapes.AddShape($msoShapeRoundedRectangle, 140, 170, 440, 200)
    $center.Name = '중앙안내'
    $center.Fill.Solid(); $center.Fill.ForeColor.RGB = Get-Rgb 240 246 255
    $center.Line.Weight = 2.0; $center.Line.ForeColor.RGB = Get-Rgb 40 90 160
    $center.TextFrame.VerticalAnchor = $msoAnchorMiddle
    $trC = $center.TextFrame.TextRange
    $trC.Text = "4:3 표준 슬라이드 크기 시험`r720 × 540 pt (10 × 7.5 in)"
    Set-FontMalgun $trC 22 $true $false $false (Get-Rgb 24 48 96)
    $trC.ParagraphFormat.Alignment = $ppAlignCenter

    (Add-Label $s '좌상 (18, 18)' 28 24 140 26 12 $true (Get-Rgb 80 80 80)).Name = '좌상표식'
    (Add-Label $s '우하 (702, 522)' 565 488 130 26 12 $true (Get-Rgb 80 80 80)).Name = '우하표식'

    Export-And-Measure $ppt $pres '12-sizes' $officeVersion $officeBuild

    Write-Host 'ALL PPTX SAMPLES DONE'
}
finally {
    if ($null -ne $tempImg -and (Test-Path $tempImg)) {
        Remove-Item -Force $tempImg -ErrorAction SilentlyContinue
    }
    if ($null -ne $ppt) {
        try { $ppt.Quit() } catch {}
        Release-Com $ppt
    }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()

    # Clean up only newly spawned POWERPNT processes if still lingering
    Start-Sleep -Milliseconds 500
    Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | Where-Object { $existingPids -notcontains $_.Id } | ForEach-Object {
        try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
}
