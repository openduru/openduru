#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$OutDir = Join-Path $RepoRoot 'tests\fixtures\office\xlsx'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Add-Type -AssemblyName System.Windows.Forms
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
$xlOpenXMLWorkbook = 51
$xlScreen = 1
$xlBitmap = 2
$xlCellValue = 1
$xlGreater = 5
$xlValidateList = 3
$xlValidAlertStop = 1
$xlContinuous = 1
$xlDash = -4115
$xlThin = 2
$xlMedium = -4138
$xlThick = 4
$xlCenter = -4108
$xlLeft = -4131
$xlRight = -4152
$xlEdgeLeft = 7
$xlEdgeTop = 8
$xlEdgeBottom = 9
$xlEdgeRight = 10
$xlInsideVertical = 11
$xlInsideHorizontal = 12
$xlColumnClustered = 51

$fontMalgun = '맑은 고딕'

# Record existing EXCEL PIDs
$existingPids = @(Get-Process -Name EXCEL -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })

function Get-SheetExportRange($ws) {
    $ur = $ws.UsedRange
    $minRow = [int]$ur.Row
    $minCol = [int]$ur.Column
    $maxRow = $minRow + [int]$ur.Rows.Count - 1
    $maxCol = $minCol + [int]$ur.Columns.Count - 1

    $sc = Safe-Get { [int]$ws.Shapes.Count } 0
    for ($i = 1; $i -le $sc; $i++) {
        $shp = $ws.Shapes.Item($i)
        $tl = Safe-Get { $shp.TopLeftCell } $null
        $br = Safe-Get { $shp.BottomRightCell } $null
        if ($null -ne $tl) {
            $r = [int]$tl.Row; $c = [int]$tl.Column
            if ($r -lt $minRow) { $minRow = $r }
            if ($c -lt $minCol) { $minCol = $c }
        }
        if ($null -ne $br) {
            $r = [int]$br.Row; $c = [int]$br.Column
            if ($r -gt $maxRow) { $maxRow = $r }
            if ($c -gt $maxCol) { $maxCol = $c }
        }
    }

    if ($minRow -lt 1) { $minRow = 1 }
    if ($minCol -lt 1) { $minCol = 1 }
    return [string]$ws.Range($ws.Cells.Item($minRow, $minCol), $ws.Cells.Item($maxRow, $maxCol)).Address($false, $false)
}

function Export-RangeToPng($excel, $ws, $rng, [string]$pngPath) {
    $method = ''
    # Primary: CopyPicture(xlScreen, xlBitmap) + Clipboard (requires -STA)
    for ($attempt = 1; $attempt -le 5; $attempt++) {
        try {
            $ws.Activate()
            $rng.CopyPicture($xlScreen, $xlBitmap) | Out-Null
            Start-Sleep -Milliseconds 400
            $img = [System.Windows.Forms.Clipboard]::GetImage()
            if ($null -ne $img -and $img.Width -gt 0 -and $img.Height -gt 0) {
                $img.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
                $w = $img.Width; $h = $img.Height
                $img.Dispose()
                $method = "CopyPicture(xlScreen,xlBitmap)->Clipboard (${w}x${h}px)"
                return $method
            }
            if ($null -ne $img) { $img.Dispose() }
        } catch {
            Start-Sleep -Milliseconds 400
        }
    }

    # Fallback: temporary ChartObject Paste + Export
    try {
        $ws.Activate()
        $rng.CopyPicture($xlScreen, $xlBitmap) | Out-Null
        Start-Sleep -Milliseconds 500
        $wPt = [math]::Max(100, [double]$rng.Width)
        $hPt = [math]::Max(100, [double]$rng.Height)
        $co = $ws.ChartObjects().Add(0, 0, $wPt, $hPt)
        $co.Activate()
        $co.Chart.Paste()
        $co.Chart.Export($pngPath, 'PNG') | Out-Null
        $co.Delete()
        $method = 'CopyPicture->TempChart.Export'
        return $method
    } catch {
        throw "PNG 내보내기 실패 ($pngPath): $($_.Exception.Message)"
    }
}

function Measure-Workbook($excel, [string]$xlsxPath, [string]$stem, [string]$officeVersion, [string]$officeBuild, [hashtable]$extraMeta = $null) {
    $jsonPath = Join-Path $OutDir "$stem.json"
    $wb = $excel.Workbooks.Open($xlsxPath, 0, $true) # ReadOnly
    try {
        $sheetsData = New-Object System.Collections.Generic.List[object]
        $sheetCount = [int]$wb.Worksheets.Count
        $exportMethods = New-Object System.Collections.Generic.List[string]

        for ($si = 1; $si -le $sheetCount; $si++) {
            $ws = $wb.Worksheets.Item($si)
            $sheetName = [string]$ws.Name
            $expAddr = Get-SheetExportRange $ws
            $expRng = $ws.Range($expAddr)
            $pngName = "$stem.sheet$si.png"
            $pngPath = Join-Path $OutDir $pngName

            $method = Export-RangeToPng $excel $ws $expRng $pngPath
            $exportMethods.Add("${pngName}: $method")

            $ur = $ws.UsedRange
            $startRow = [int]$ur.Row
            $startCol = [int]$ur.Column
            $rowCount = [int]$ur.Rows.Count
            $colCount = [int]$ur.Columns.Count

            $cellsData = New-Object System.Collections.Generic.List[object]
            for ($r = $startRow; $r -lt ($startRow + $rowCount); $r++) {
                $rowHidden = Safe-Get { [bool]$ws.Rows.Item($r).Hidden } $false
                $rowHeightPt = Round2 (Safe-Get { $ws.Rows.Item($r).RowHeight } $null)

                for ($c = $startCol; $c -lt ($startCol + $colCount); $c++) {
                    $cell = $ws.Cells.Item($r, $c)
                    $val = Safe-Get { $cell.Value2 } $null
                    $txt = Safe-Get { [string]$cell.Text } ''
                    $formula = Safe-Get { [string]$cell.Formula } ''
                    $hasFormula = Safe-Get { [bool]$cell.HasFormula } $false
                    $numFmt = Safe-Get { [string]$cell.NumberFormat } ''
                    $isMerged = Safe-Get { [bool]$cell.MergeCells } $false
                    $mergeAddr = $null
                    if ($isMerged) {
                        $mergeAddr = Safe-Get { [string]$cell.MergeArea.Address($false, $false) } $null
                    }
                    $addr = [string]$cell.Address($false, $false)

                    # Keep non-empty cells, formulas, merged cells, or header/table bounds
                    $cellsData.Add([ordered]@{
                        address         = $addr
                        row             = $r
                        col             = $c
                        value           = $val
                        text            = $txt
                        formula         = if ($hasFormula) { $formula } else { $null }
                        hasFormula      = $hasFormula
                        numberFormat    = $numFmt
                        widthPt         = Round2 (Safe-Get { $cell.Width } $null)
                        heightPt        = Round2 (Safe-Get { $cell.Height } $null)
                        columnWidthChar = Round2 (Safe-Get { $ws.Columns.Item($c).ColumnWidth } $null)
                        rowHeightPt     = $rowHeightPt
                        mergeArea       = $mergeAddr
                        hiddenRow       = $rowHidden
                    })
                }
            }

            $sheetsData.Add([ordered]@{
                index       = $si
                name        = $sheetName
                usedRange   = [string]$ur.Address($false, $false)
                exportRange = [string]$expRng.Address($false, $false)
                png         = $pngName
                exportMethod = $method
                cells       = $cellsData
            })
        }

        $doc = [ordered]@{
            file          = "$stem.xlsx"
            officeVersion = $officeVersion
            officeBuild   = $officeBuild
            unit          = 'pt'
            sheetCount    = $sheetCount
            sheets        = $sheetsData
        }
        if ($null -ne $extraMeta) {
            foreach ($k in $extraMeta.Keys) {
                $doc[$k] = $extraMeta[$k]
            }
        }
        Save-Utf8NoBom $jsonPath ($doc | ConvertTo-Json -Depth 10)
        Write-Host "[XLSX] $stem 완료 ($sheetCount 시트) — $($exportMethods -join '; ')"
    }
    finally {
        $wb.Close($false)
        Release-Com $wb
    }
}

$excel = $null
try {
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $true
    $excel.DisplayAlerts = $false
    $excel.ScreenUpdating = $true

    $officeVersion = [string]$excel.Version
    $officeBuild = [string]$excel.Build
    Write-Host "Excel COM Version=$officeVersion, Build=$officeBuild"

    # ---------------------------------------------------------
    # 01-edit-basic.xlsx
    # ---------------------------------------------------------
    $p01 = Join-Path $OutDir '01-edit-basic.xlsx'
    $wb = $excel.Workbooks.Add()
    $ws = $wb.Worksheets.Item(1)
    $ws.Name = '기본표'
    $ws.Cells.Font.Name = $fontMalgun
    $ws.Cells.Font.Size = 11

    $headers01 = @('품목명', '수량', '기준일', '달성률', '단가')
    for ($c = 1; $c -le $headers01.Count; $c++) {
        $cell = $ws.Cells.Item(1, $c)
        $cell.Value2 = $headers01[$c - 1]
        $cell.Font.Bold = $true
        $cell.Interior.Color = Get-Rgb 45 78 130
        $cell.Font.Color = Get-Rgb 255 255 255
        $cell.HorizontalAlignment = $xlCenter
    }

    $rows01 = @(
        @('가상 노트 A', 1250, '2026-03-02', 0.925, 3500),
        @('가상 펜 세트 B', 840, '2026-03-10', 0.784, 12800),
        @('가상 바인더 C', 430, '2026-03-18', 1.0, 9500),
        @('가상 폴더 D', 2160, '2026-03-25', 0.642, 1800)
    )
    for ($i = 0; $i -lt $rows01.Count; $i++) {
        $r = $i + 2
        $row = $rows01[$i]
        $ws.Cells.Item($r, 1).Value2 = [string]$row[0]
        $ws.Cells.Item($r, 2).Value2 = [double]$row[1]
        $ws.Cells.Item($r, 2).NumberFormat = '#,##0'
        $ws.Cells.Item($r, 3).Value2 = [double]([datetime]::ParseExact($row[2], 'yyyy-MM-dd', $null).ToOADate())
        $ws.Cells.Item($r, 3).NumberFormat = 'yyyy-mm-dd'
        $ws.Cells.Item($r, 4).Value2 = [double]$row[3]
        $ws.Cells.Item($r, 4).NumberFormat = '0.0%'
        $ws.Cells.Item($r, 5).Value2 = [double]$row[4]
        $ws.Cells.Item($r, 5).NumberFormat = '₩#,##0'
    }

    $tbl01 = $ws.Range('A1:E5')
    $tbl01.Borders.LineStyle = $xlContinuous
    $tbl01.Borders.Weight = $xlThin
    $ws.Columns.Item('A').ColumnWidth = 18
    $ws.Columns.Item('B').ColumnWidth = 11
    $ws.Columns.Item('C').ColumnWidth = 14
    $ws.Columns.Item('D').ColumnWidth = 11
    $ws.Columns.Item('E').ColumnWidth = 14
    $ws.Rows.Item('1:5').RowHeight = 24

    $wb.SaveAs($p01, $xlOpenXMLWorkbook)
    $wb.Close($false); Release-Com $wb
    Measure-Workbook $excel $p01 '01-edit-basic' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 02-formula.xlsx
    # ---------------------------------------------------------
    $p02 = Join-Path $OutDir '02-formula.xlsx'
    $wb = $excel.Workbooks.Add()
    $ws1 = $wb.Worksheets.Item(1)
    $ws1.Name = '집계'
    $ws2 = $wb.Worksheets.Add([System.Type]::Missing, $ws1)
    $ws2.Name = '기준표'

    foreach ($s in @($ws1, $ws2)) {
        $s.Cells.Font.Name = $fontMalgun
        $s.Cells.Font.Size = 11
    }

    # Sheet 2: 기준표
    $ws2.Cells.Item(1, 1).Value2 = '코드'
    $ws2.Cells.Item(1, 2).Value2 = '품목분류'
    $ws2.Cells.Item(1, 3).Value2 = '목표값'
    $ws2.Range('A1:C1').Font.Bold = $true
    $ws2.Range('A1:C1').Interior.Color = Get-Rgb 220 232 248
    $refRows = @(
        @('A1', '문구', 70),
        @('B2', '도서', 80),
        @('C3', '소모품', 60)
    )
    for ($i = 0; $i -lt $refRows.Count; $i++) {
        $r = $i + 2
        $ws2.Cells.Item($r, 1).Value2 = [string]$refRows[$i][0]
        $ws2.Cells.Item($r, 2).Value2 = [string]$refRows[$i][1]
        $ws2.Cells.Item($r, 3).Value2 = [double]$refRows[$i][2]
    }
    $ws2.Range('A1:C4').Borders.LineStyle = $xlContinuous
    $ws2.Columns.Item('A:C').ColumnWidth = 14
    $ws2.Rows.Item('1:4').RowHeight = 23

    # Sheet 1: 집계
    $h02 = @('항목', '코드', '분류(VLOOKUP)', '값', '판정(IF)')
    for ($c = 1; $c -le $h02.Count; $c++) {
        $cell = $ws1.Cells.Item(1, $c)
        $cell.Value2 = $h02[$c - 1]
        $cell.Font.Bold = $true
        $cell.Interior.Color = Get-Rgb 45 78 130
        $cell.Font.Color = Get-Rgb 255 255 255
        $cell.HorizontalAlignment = $xlCenter
    }
    $items02 = @(
        @('가상항목1', 'A1', 85),
        @('가상항목2', 'B2', 72),
        @('가상항목3', 'C3', 91),
        @('가상항목4', 'A1', 64),
        @('가상항목5', 'B2', 88)
    )
    for ($i = 0; $i -lt $items02.Count; $i++) {
        $r = $i + 2
        $ws1.Cells.Item($r, 1).Value2 = [string]$items02[$i][0]
        $ws1.Cells.Item($r, 2).Value2 = [string]$items02[$i][1]
        $ws1.Cells.Item($r, 3).Formula = "=VLOOKUP(B$r,기준표!`$A`$2:`$C`$4,2,FALSE)"
        $ws1.Cells.Item($r, 4).Value2 = [double]$items02[$i][2]
        $ws1.Cells.Item($r, 5).Formula = "=IF(D$r>=80,""달성"",""미달"")"
    }

    $ws1.Cells.Item(8, 1).Value2 = '합계 (SUM)'
    $ws1.Cells.Item(8, 4).Formula = '=SUM(D2:D6)'
    $ws1.Cells.Item(9, 1).Value2 = '평균 (AVERAGE)'
    $ws1.Cells.Item(9, 4).Formula = '=AVERAGE(D2:D6)'
    $ws1.Cells.Item(9, 4).NumberFormat = '0.0'
    $ws1.Cells.Item(10, 1).Value2 = '달성 건수 (COUNTIF)'
    $ws1.Cells.Item(10, 4).Formula = '=COUNTIF(E2:E6,"달성")'
    $ws1.Cells.Item(11, 1).Value2 = '다른 시트 참조'
    $ws1.Cells.Item(11, 3).Formula = '=기준표!B2'
    $ws1.Cells.Item(11, 4).Formula = '=기준표!C2'

    $ws1.Range('A8:A11').Font.Bold = $true
    $ws1.Range('A1:E6').Borders.LineStyle = $xlContinuous
    $ws1.Range('A8:D11').Borders.LineStyle = $xlContinuous
    $ws1.Columns.Item('A').ColumnWidth = 22
    $ws1.Columns.Item('B').ColumnWidth = 10
    $ws1.Columns.Item('C').ColumnWidth = 16
    $ws1.Columns.Item('D').ColumnWidth = 10
    $ws1.Columns.Item('E').ColumnWidth = 12
    $ws1.Rows.Item('1:11').RowHeight = 23

    $excel.CalculateFull()
    $wb.SaveAs($p02, $xlOpenXMLWorkbook)
    $wb.Close($false); Release-Com $wb
    Measure-Workbook $excel $p02 '02-formula' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 03-keep.xlsx
    # ---------------------------------------------------------
    $p03 = Join-Path $OutDir '03-keep.xlsx'
    $wb = $excel.Workbooks.Add()
    $ws = $wb.Worksheets.Item(1)
    $ws.Name = '보존시험'
    $ws.Cells.Font.Name = $fontMalgun
    $ws.Cells.Font.Size = 11

    $h03 = @('항목', '상태', '수량', '비고')
    for ($c = 1; $c -le $h03.Count; $c++) {
        $cell = $ws.Cells.Item(1, $c)
        $cell.Value2 = $h03[$c - 1]
        $cell.Font.Bold = $true
        $cell.Interior.Color = Get-Rgb 45 78 130
        $cell.Font.Color = Get-Rgb 255 255 255
        $cell.HorizontalAlignment = $xlCenter
    }

    $rows03 = @(
        @('가상 항목 1', '진행중', 85, '첫 번째'),
        @('가상 항목 2', '완료', 62, '두 번째'),
        @('가상 항목 3', '보류', 94, '세 번째'),
        @('가상 항목 4', '진행중', 73, '숨긴 줄'),
        @('가상 항목 5', '완료', 88, '다섯 번째')
    )
    for ($i = 0; $i -lt $rows03.Count; $i++) {
        $r = $i + 2
        $ws.Cells.Item($r, 1).Value2 = [string]$rows03[$i][0]
        $ws.Cells.Item($r, 2).Value2 = [string]$rows03[$i][1]
        $ws.Cells.Item($r, 3).Value2 = [double]$rows03[$i][2]
        $ws.Cells.Item($r, 4).Value2 = [string]$rows03[$i][3]
    }
    $ws.Range('A1:D6').Borders.LineStyle = $xlContinuous
    $ws.Columns.Item('A').ColumnWidth = 16
    $ws.Columns.Item('B').ColumnWidth = 12
    $ws.Columns.Item('C').ColumnWidth = 10
    $ws.Columns.Item('D').ColumnWidth = 14
    $ws.Rows.Item('1:6').RowHeight = 23

    # Conditional formatting: C2:C6 > 80
    $cf = $ws.Range('C2:C6').FormatConditions.Add($xlCellValue, $xlGreater, '80')
    $cf.Interior.Color = Get-Rgb 255 230 190
    $cf.Font.Color = Get-Rgb 160 65 0
    $cf.Font.Bold = $true

    # Data validation list on B2:B6
    $dv = $ws.Range('B2:B6').Validation
    $dv.Delete()
    $dv.Add($xlValidateList, $xlValidAlertStop, 1, '진행중,완료,보류') | Out-Null

    # Comment (memo) on A2
    $ws.Range('A2').AddComment('가상 메모: 저장 후에도 보존되는지 확인합니다.') | Out-Null

    # Freeze top row
    $ws.Activate()
    $ws.Range('A2').Select() | Out-Null
    $excel.ActiveWindow.FreezePanes = $true

    # AutoFilter on A1:D6
    $ws.Range('A1:D6').AutoFilter() | Out-Null

    # Hidden row (row 5)
    $ws.Rows.Item(5).Hidden = $true

    # Named range
    $wb.Names.Add('가상수량목록', '=보존시험!$C$2:$C$6') | Out-Null

    # Embedded column chart
    $co = $ws.ChartObjects().Add(10, 175, 420, 220)
    $co.Name = '보존시험차트'
    $chart = $co.Chart
    $chart.ChartType = $xlColumnClustered
    $chart.SetSourceData($ws.Range('A1:C6'))
    $chart.HasTitle = $true
    $chart.ChartTitle.Text = '가상 항목별 수량'

    $wb.SaveAs($p03, $xlOpenXMLWorkbook)
    $wb.Close($false); Release-Com $wb
    Measure-Workbook $excel $p03 '03-keep' $officeVersion $officeBuild

    # ---------------------------------------------------------
    # 03-keep.saved-by-excel.xlsx (edit exactly one cell: C2)
    # ---------------------------------------------------------
    $p03Saved = Join-Path $OutDir '03-keep.saved-by-excel.xlsx'
    $wb = $excel.Workbooks.Open($p03)
    $ws = $wb.Worksheets.Item('보존시험')
    $beforeVal = $ws.Range('C2').Value2
    $beforeTxt = [string]$ws.Range('C2').Text
    $ws.Range('C2').Value2 = 95
    $excel.CalculateFull()
    $afterVal = $ws.Range('C2').Value2
    $afterTxt = [string]$ws.Range('C2').Text
    $wb.SaveAs($p03Saved, $xlOpenXMLWorkbook)
    $wb.Close($false); Release-Com $wb

    $diffMeta = @{
        editDiff = [ordered]@{
            baseFile    = '03-keep.xlsx'
            sheet       = '보존시험'
            address     = 'C2'
            beforeValue = $beforeVal
            afterValue  = $afterVal
            beforeText  = $beforeTxt
            afterText   = $afterTxt
        }
    }
    Measure-Workbook $excel $p03Saved '03-keep.saved-by-excel' $officeVersion $officeBuild $diffMeta

    # ---------------------------------------------------------
    # 04-merge.xlsx
    # ---------------------------------------------------------
    $p04 = Join-Path $OutDir '04-merge.xlsx'
    $wb = $excel.Workbooks.Add()
    $ws = $wb.Worksheets.Item(1)
    $ws.Name = '병합서식'
    $ws.Cells.Font.Name = $fontMalgun
    $ws.Cells.Font.Size = 11

    $ws.Range('A1:D1').Merge()
    $ws.Range('A1').Value2 = '가로 병합 제목 (A1:D1)'
    $ws.Range('A1').Font.Bold = $true
    $ws.Range('A1').Font.Size = 14
    $ws.Range('A1').HorizontalAlignment = $xlCenter
    $ws.Range('A1').VerticalAlignment = $xlCenter
    $ws.Range('A1:D1').Interior.Color = Get-Rgb 45 78 130
    $ws.Range('A1').Font.Color = Get-Rgb 255 255 255

    $ws.Range('A2:A4').Merge()
    $ws.Range('A2').Value2 = "세로 병합`n(A2:A4)"
    $ws.Range('A2').WrapText = $true
    $ws.Range('A2').HorizontalAlignment = $xlCenter
    $ws.Range('A2').VerticalAlignment = $xlCenter
    $ws.Range('A2:A4').Interior.Color = Get-Rgb 230 238 250

    $ws.Range('B2:C3').Merge()
    $ws.Range('B2').Value2 = "2×2 병합 칸 (B2:C3)`n자동 줄 바꿈이 켜진 긴 가상 설명 문장입니다."
    $ws.Range('B2').WrapText = $true
    $ws.Range('B2').HorizontalAlignment = $xlCenter
    $ws.Range('B2').VerticalAlignment = $xlCenter
    $ws.Range('B2:C3').Interior.Color = Get-Rgb 248 240 222

    $ws.Range('D2').Value2 = '우측 칸 1'
    $ws.Range('D3').Value2 = '우측 칸 2'
    $ws.Range('B4').Value2 = '아래 칸 가'
    $ws.Range('C4').Value2 = '아래 칸 나'
    $ws.Range('D4').Value2 = "긴 줄바꿈`n두 줄 표시"
    $ws.Range('D4').WrapText = $true

    $rng04 = $ws.Range('A1:D4')
    foreach ($edge in @($xlEdgeLeft, $xlEdgeTop, $xlEdgeBottom, $xlEdgeRight)) {
        $rng04.Borders.Item($edge).LineStyle = $xlContinuous
        $rng04.Borders.Item($edge).Weight = $xlThick
        $rng04.Borders.Item($edge).Color = Get-Rgb 30 60 110
    }
    foreach ($inside in @($xlInsideHorizontal, $xlInsideVertical)) {
        $rng04.Borders.Item($inside).LineStyle = $xlDash
        $rng04.Borders.Item($inside).Weight = $xlThin
        $rng04.Borders.Item($inside).Color = Get-Rgb 100 120 155
    }

    $ws.Columns.Item('A').ColumnWidth = 15
    $ws.Columns.Item('B').ColumnWidth = 18
    $ws.Columns.Item('C').ColumnWidth = 18
    $ws.Columns.Item('D').ColumnWidth = 18
    $ws.Rows.Item(1).RowHeight = 36
    $ws.Rows.Item(2).RowHeight = 40
    $ws.Rows.Item(3).RowHeight = 40
    $ws.Rows.Item(4).RowHeight = 44

    $wb.SaveAs($p04, $xlOpenXMLWorkbook)
    $wb.Close($false); Release-Com $wb
    Measure-Workbook $excel $p04 '04-merge' $officeVersion $officeBuild

    Write-Host 'ALL XLSX SAMPLES DONE'
}
finally {
    if ($null -ne $excel) {
        try { $excel.Quit() } catch {}
        Release-Com $excel
    }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()

    Start-Sleep -Milliseconds 500
    Get-Process -Name EXCEL -ErrorAction SilentlyContinue | Where-Object { $existingPids -notcontains $_.Id } | ForEach-Object {
        try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
}
