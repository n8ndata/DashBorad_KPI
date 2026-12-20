import os
import sys
import shutil
import tempfile
import zipfile

from pyopenvba.excel import ExcelFile

VBA_CODE = r'''Option Explicit

Private Function NormHeader(ByVal v As Variant) As String
    Dim s As String
    On Error Resume Next
    s = LCase(Trim(CStr(v)))
    On Error GoTo 0
    s = Replace(s, " ", "")
    s = Replace(s, "-", "")
    s = Replace(s, "_", "")
    s = Replace(s, ".", "")
    s = Replace(s, "/", "")
    s = Replace(s, "(", "")
    s = Replace(s, ")", "")
    NormHeader = s
End Function

Private Function RngOf(ByVal refLots As String, ByVal col As String, ByVal lastRow As Long) As String
    RngOf = refLots & "$" & col & "$2:$" & col & "$" & lastRow
End Function

Private Sub SortNum(ByRef arr() As Double, ByVal n As Long)
    Dim i As Long
    Dim j As Long
    Dim x As Double
    For i = 2 To n
        x = arr(i)
        j = i - 1
        Do While j >= 1
            If arr(j) <= x Then Exit Do
            arr(j + 1) = arr(j)
            j = j - 1
        Loop
        arr(j + 1) = x
    Next i
End Sub

Private Sub SortStr(ByRef arr() As String, ByVal n As Long)
    Dim i As Long
    Dim j As Long
    Dim x As String
    For i = 2 To n
        x = arr(i)
        j = i - 1
        Do While j >= 1
            If StrComp(arr(j), x, vbTextCompare) <= 0 Then Exit Do
            arr(j + 1) = arr(j)
            j = j - 1
        Loop
        arr(j + 1) = x
    Next i
End Sub

Private Sub StyleRow(ByVal ws As Worksheet, ByVal r As Long, ByVal nCols As Long)
    ws.Range(ws.Cells(r, 1), ws.Cells(r, nCols)).Font.Size = 10
End Sub

Private Sub WriteBar(ByVal ws As Worksheet, ByVal r As Long, ByVal txt As String)
    Dim rg As Range
    Set rg = ws.Range(ws.Cells(r, 1), ws.Cells(r, 8))
    rg.Merge
    rg.Interior.Color = RGB(30, 41, 59)
    rg.Font.Color = RGB(255, 255, 255)
    rg.Font.Bold = True
    rg.Font.Size = 11
    ws.Cells(r, 1).Value = txt
    ws.Rows(r).RowHeight = 20
End Sub

Private Sub WriteHead(ByVal ws As Worksheet, ByVal r As Long, ByVal heads As Variant)
    Dim c As Long
    Dim n As Long
    n = UBound(heads) - LBound(heads) + 1
    For c = 1 To n
        With ws.Cells(r, c)
            .Value = heads(LBound(heads) + c - 1)
            .Interior.Color = RGB(226, 232, 240)
            .Font.Color = RGB(15, 23, 42)
            .Font.Bold = True
            .Font.Size = 10
        End With
    Next c
    ws.Rows(r).RowHeight = 18
End Sub

' Rebuild the helper list sheet and the summary tables so they follow the imported data.
Private Sub RebuildAll(ByVal wsSum As Worksheet, ByVal wsLots As Worksheet, ByVal wsList As Worksheet, ByVal N As Long)
    Dim refLots As String
    refLots = "'" & Replace(wsLots.Name, "'", "''") & "'!"
    Dim lstPrefix As String
    lstPrefix = wsList.Name & "!"

    Dim rngIn As String
    Dim rngNG As String
    Dim rngOut As String
    Dim rngSh As String
    Dim rngCost As String
    Dim rngDate As String
    Dim rngModel As String
    Dim rngShift As String
    Dim rngMatch As String
    rngIn = RngOf(refLots, "N", N)
    rngNG = RngOf(refLots, "O", N)
    rngOut = RngOf(refLots, "P", N)
    rngSh = RngOf(refLots, "S", N)
    rngCost = RngOf(refLots, "V", N)
    rngDate = RngOf(refLots, "B", N)
    rngModel = RngOf(refLots, "H", N)
    rngShift = RngOf(refLots, "J", N)
    rngMatch = RngOf(refLots, "AB", N)

    ' Section titles are stored in _lists!J1:J4 by the report builder.
    Dim tByDate As String
    Dim tTop As String
    Dim tShift As String
    Dim tModel As String
    tByDate = Trim(CStr(wsList.Cells(1, 10).Value))
    tTop = Trim(CStr(wsList.Cells(2, 10).Value))
    tShift = Trim(CStr(wsList.Cells(3, 10).Value))
    tModel = Trim(CStr(wsList.Cells(4, 10).Value))
    If tByDate = "" Then tByDate = "By Date"
    If tTop = "" Then tTop = "Top 10 Models by Panel Out"
    If tShift = "" Then tShift = "By Shift"
    If tModel = "" Then tModel = "By Model"

    ' Collect unique values from the imported rows.
    Dim dM As Object
    Dim dD As Object
    Dim dSh As Object
    Dim dMod As Object
    Dim dDate As Object
    Set dM = CreateObject("Scripting.Dictionary")
    Set dD = CreateObject("Scripting.Dictionary")
    Set dSh = CreateObject("Scripting.Dictionary")
    Set dMod = CreateObject("Scripting.Dictionary")
    Set dDate = CreateObject("Scripting.Dictionary")

    Dim r As Long
    Dim i As Long
    Dim v As Variant
    Dim s As String
    For r = 2 To N
        v = wsLots.Cells(r, 3).Value
        If Trim(CStr(v)) <> "" Then
            If IsNumeric(v) Then
                If Not dM.Exists(CDbl(v)) Then dM.Add CDbl(v), 0
            End If
        End If
        v = wsLots.Cells(r, 4).Value
        If Trim(CStr(v)) <> "" Then
            If IsNumeric(v) Then
                If Not dD.Exists(CDbl(v)) Then dD.Add CDbl(v), 0
            End If
        End If
        s = Trim(CStr(wsLots.Cells(r, 2).Value))
        If s <> "" Then
            If Not dDate.Exists(s) Then dDate.Add s, 0
        End If
        s = Trim(CStr(wsLots.Cells(r, 10).Value))
        If s <> "" Then
            If Not dSh.Exists(s) Then dSh.Add s, 0
        End If
        s = Trim(CStr(wsLots.Cells(r, 8).Value))
        If s <> "" Then
            If Not dMod.Exists(s) Then dMod.Add s, Trim(CStr(wsLots.Cells(r, 9).Value))
        End If
    Next r

    Dim nM As Long
    Dim nD As Long
    Dim nSh As Long
    Dim nMod As Long
    Dim nDate As Long
    nM = dM.Count
    nD = dD.Count
    nSh = dSh.Count
    nMod = dMod.Count
    nDate = dDate.Count

    Dim kk As Variant
    Dim mArr() As Double
    Dim dArr() As Double
    Dim shArr() As String
    Dim rest() As String
    Dim modArr() As String
    Dim dateArr() As String
    Dim k As Long
    Dim nRest As Long

    If nM > 0 Then
        ReDim mArr(1 To nM)
        i = 0
        For Each kk In dM.Keys
            i = i + 1
            mArr(i) = CDbl(kk)
        Next kk
        SortNum mArr, nM
    End If
    If nD > 0 Then
        ReDim dArr(1 To nD)
        i = 0
        For Each kk In dD.Keys
            i = i + 1
            dArr(i) = CDbl(kk)
        Next kk
        SortNum dArr, nD
    End If
    If nSh > 0 Then
        ReDim shArr(1 To nSh)
        k = 0
        If dSh.Exists("Day") Then
            k = k + 1
            shArr(k) = "Day"
        End If
        If dSh.Exists("Night") Then
            k = k + 1
            shArr(k) = "Night"
        End If
        nRest = 0
        ReDim rest(1 To nSh)
        For Each kk In dSh.Keys
            s = CStr(kk)
            If s <> "Day" And s <> "Night" Then
                nRest = nRest + 1
                rest(nRest) = s
            End If
        Next kk
        If nRest > 0 Then SortStr rest, nRest
        For i = 1 To nRest
            k = k + 1
            shArr(k) = rest(i)
        Next i
    End If
    If nMod > 0 Then
        ReDim modArr(1 To nMod)
        i = 0
        For Each kk In dMod.Keys
            i = i + 1
            modArr(i) = CStr(kk)
        Next kk
        SortStr modArr, nMod
    End If
    If nDate > 0 Then
        ReDim dateArr(1 To nDate)
        i = 0
        For Each kk In dDate.Keys
            i = i + 1
            dateArr(i) = CStr(kk)
        Next kk
        SortStr dateArr, nDate
    End If

    ' ---- Rebuild the helper sheet (_lists) ----
    wsList.Cells.Clear
    wsList.Cells(1, 1).Value = "Month"
    wsList.Cells(1, 2).Value = "Day"
    wsList.Cells(1, 3).Value = "Shift"
    wsList.Cells(1, 4).Value = "Model"
    wsList.Cells(2, 1).Value = "All"
    wsList.Cells(2, 2).Value = "All"
    wsList.Cells(2, 3).Value = "All"
    wsList.Cells(2, 4).Value = "All"
    For i = 1 To nM
        wsList.Cells(i + 2, 1).Value = mArr(i)
    Next i
    For i = 1 To nD
        wsList.Cells(i + 2, 2).Value = dArr(i)
    Next i
    For i = 1 To nSh
        wsList.Cells(i + 2, 3).Value = shArr(i)
    Next i
    For i = 1 To nMod
        wsList.Cells(i + 2, 4).Value = modArr(i)
        wsList.Cells(i + 1, 6).NumberFormat = "@"
        wsList.Cells(i + 1, 6).Value = modArr(i)
        wsList.Cells(i + 1, 8).NumberFormat = "@"
        wsList.Cells(i + 1, 8).Value = CStr(dMod(modArr(i)))
        wsList.Cells(i + 1, 7).Formula = "=SUMIFS(" & rngOut & "," & rngModel & ",F" & (i + 1) & "," & rngMatch & ",1)*1000-ROW()"
    Next i

    ' ---- Reset the filter cells (the dropdown names resize with the lists) ----
    wsSum.Range("B3").Value = "All"
    wsSum.Range("D3").Value = "All"
    wsSum.Range("F3").Value = "All"
    wsSum.Range("H3").Value = "All"

    ' ---- KPI card formulas follow the new data range ----
    wsSum.Range("A7").Formula = "=COUNTIFS(" & rngMatch & ",1)"
    wsSum.Range("C7").Formula = "=SUMIFS(" & rngIn & "," & rngMatch & ",1)"
    wsSum.Range("E7").Formula = "=SUMIFS(" & rngOut & "," & rngMatch & ",1)"
    wsSum.Range("G7").Formula = "=SUMIFS(" & rngNG & "," & rngMatch & ",1)"
    wsSum.Range("A11").Formula = "=IF(C7>0,E7/C7*100,0)"
    wsSum.Range("C11").Formula = "=IF(C7>0,G7/C7*100,0)"
    wsSum.Range("E11").Formula = "=SUMIFS(" & rngCost & "," & rngMatch & ",1)"
    wsSum.Range("G11").Formula = "=SUMIFS(" & rngSh & "," & rngMatch & ",1)"

    ' ---- Clear the old summary tables (rows 14 down, columns A:H) ----
    Dim lastOld As Long
    lastOld = wsSum.Cells(wsSum.Rows.Count, 1).End(xlUp).Row
    If lastOld < 14 Then lastOld = 14
    wsSum.Range(wsSum.Cells(14, 1), wsSum.Cells(lastOld, 8)).UnMerge
    wsSum.Range(wsSum.Cells(14, 1), wsSum.Cells(lastOld, 8)).Clear

    Dim rr As Long
    Dim lastWritten As Long
    Dim headerRow As Long
    Dim topFirst As Long
    Dim topLast As Long
    Dim topCount As Long
    Dim byDateFirst As Long
    Dim byDateLast As Long
    Dim fNameRng As String
    Dim fScoreRng As String
    Dim fPartRng As String

    ' ---- By Date ----
    r = 14
    WriteBar wsSum, r, tByDate
    r = r + 1
    WriteHead wsSum, r, Array("Date", "Panel-In", "Panel-Out", "Panel-NG", "Yield %", "CostM2-Out", "Sheet-Out")
    headerRow = r
    byDateFirst = r + 1
    For i = 1 To nDate
        rr = byDateFirst + i - 1
        wsSum.Cells(rr, 1).NumberFormat = "@"
        wsSum.Cells(rr, 1).Value = dateArr(i)
        wsSum.Cells(rr, 2).Formula = "=SUMIFS(" & rngIn & "," & rngDate & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 3).Formula = "=SUMIFS(" & rngOut & "," & rngDate & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 4).Formula = "=SUMIFS(" & rngNG & "," & rngDate & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 5).Formula = "=IF(B" & rr & ">0,C" & rr & "/B" & rr & "*100,0)"
        wsSum.Cells(rr, 6).Formula = "=SUMIFS(" & rngCost & "," & rngDate & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 7).Formula = "=SUMIFS(" & rngSh & "," & rngDate & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 2).NumberFormat = "#,##0"
        wsSum.Cells(rr, 3).NumberFormat = "#,##0"
        wsSum.Cells(rr, 4).NumberFormat = "#,##0"
        wsSum.Cells(rr, 5).NumberFormat = "0.00"
        wsSum.Cells(rr, 6).NumberFormat = "#,##0.00"
        wsSum.Cells(rr, 7).NumberFormat = "#,##0"
        StyleRow wsSum, rr, 7
    Next i
    If nDate > 0 Then
        byDateLast = byDateFirst + nDate - 1
        lastWritten = byDateLast
    Else
        byDateLast = byDateFirst - 1
        lastWritten = headerRow
    End If

    ' ---- Top 10 Models ----
    r = lastWritten + 2
    WriteBar wsSum, r, tTop
    r = r + 1
    WriteHead wsSum, r, Array("Model", "Panel-Out", "Panel-NG")
    headerRow = r
    topFirst = r + 1
    topCount = nMod
    If topCount > 10 Then topCount = 10
    fNameRng = lstPrefix & "$F$2:$F$" & (nMod + 1)
    fScoreRng = lstPrefix & "$G$2:$G$" & (nMod + 1)
    fPartRng = lstPrefix & "$H$2:$H$" & (nMod + 1)
    For i = 1 To topCount
        rr = topFirst + i - 1
        wsSum.Cells(rr, 1).Formula = "=INDEX(" & fNameRng & ",MATCH(LARGE(" & fScoreRng & "," & i & ")," & fScoreRng & ",0))"
        wsSum.Cells(rr, 2).Formula = "=SUMIFS(" & rngOut & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 3).Formula = "=SUMIFS(" & rngNG & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 2).NumberFormat = "#,##0"
        wsSum.Cells(rr, 3).NumberFormat = "#,##0"
        StyleRow wsSum, rr, 3
    Next i
    If topCount > 0 Then
        topLast = topFirst + topCount - 1
        lastWritten = topLast
    Else
        topLast = topFirst - 1
        lastWritten = headerRow
    End If

    ' ---- By Shift ----
    r = lastWritten + 2
    WriteBar wsSum, r, tShift
    r = r + 1
    WriteHead wsSum, r, Array("Shift", "Lots", "Panel-In", "Panel-Out", "Panel-NG", "Yield %", "CostM2-Out", "Sheet-Out")
    headerRow = r
    For i = 1 To nSh
        rr = headerRow + i
        wsSum.Cells(rr, 1).Value = shArr(i)
        wsSum.Cells(rr, 2).Formula = "=COUNTIFS(" & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 3).Formula = "=SUMIFS(" & rngIn & "," & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 4).Formula = "=SUMIFS(" & rngOut & "," & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 5).Formula = "=SUMIFS(" & rngNG & "," & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 6).Formula = "=IF(C" & rr & ">0,D" & rr & "/C" & rr & "*100,0)"
        wsSum.Cells(rr, 7).Formula = "=SUMIFS(" & rngCost & "," & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 8).Formula = "=SUMIFS(" & rngSh & "," & rngShift & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 2).NumberFormat = "#,##0"
        wsSum.Cells(rr, 3).NumberFormat = "#,##0"
        wsSum.Cells(rr, 4).NumberFormat = "#,##0"
        wsSum.Cells(rr, 5).NumberFormat = "#,##0"
        wsSum.Cells(rr, 6).NumberFormat = "0.00"
        wsSum.Cells(rr, 7).NumberFormat = "#,##0.00"
        wsSum.Cells(rr, 8).NumberFormat = "#,##0"
        StyleRow wsSum, rr, 8
    Next i
    If nSh > 0 Then
        lastWritten = headerRow + nSh
    Else
        lastWritten = headerRow
    End If

    ' ---- By Model ----
    r = lastWritten + 2
    WriteBar wsSum, r, tModel
    r = r + 1
    WriteHead wsSum, r, Array("Model", "Part No", "Lots", "Panel-In", "Panel-Out", "Panel-NG", "Yield %", "CostM2-Out")
    headerRow = r
    For i = 1 To nMod
        rr = headerRow + i
        wsSum.Cells(rr, 1).Formula = "=INDEX(" & fNameRng & "," & i & ")"
        wsSum.Cells(rr, 2).Formula = "=INDEX(" & fPartRng & "," & i & ")"
        wsSum.Cells(rr, 3).Formula = "=COUNTIFS(" & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 4).Formula = "=SUMIFS(" & rngIn & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 5).Formula = "=SUMIFS(" & rngOut & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 6).Formula = "=SUMIFS(" & rngNG & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 7).Formula = "=IF(D" & rr & ">0,E" & rr & "/D" & rr & "*100,0)"
        wsSum.Cells(rr, 8).Formula = "=SUMIFS(" & rngCost & "," & rngModel & ",$A" & rr & "," & rngMatch & ",1)"
        wsSum.Cells(rr, 3).NumberFormat = "#,##0"
        wsSum.Cells(rr, 4).NumberFormat = "#,##0"
        wsSum.Cells(rr, 5).NumberFormat = "#,##0"
        wsSum.Cells(rr, 6).NumberFormat = "#,##0"
        wsSum.Cells(rr, 7).NumberFormat = "0.00"
        wsSum.Cells(rr, 8).NumberFormat = "#,##0.00"
        StyleRow wsSum, rr, 8
    Next i

    ' ---- Keep the AutoFilter on the data sheet in step with the row count ----
    On Error Resume Next
    If wsLots.AutoFilterMode Then wsLots.AutoFilterMode = False
    wsLots.Range(wsLots.Cells(1, 1), wsLots.Cells(N, 28)).AutoFilter
    On Error GoTo 0

    ' ---- Point the charts at the rebuilt table ranges ----
    On Error Resume Next
    Dim co As ChartObject
    Dim ch As Chart
    Dim ct As String
    For Each co In wsSum.ChartObjects
        Set ch = co.Chart
        ct = ""
        If ch.HasTitle Then ct = ch.ChartTitle.Text
        If InStr(1, ct, "by Date", vbTextCompare) > 0 Then
            If nDate > 0 Then
                ch.SeriesCollection(1).XValues = wsSum.Range(wsSum.Cells(byDateFirst, 1), wsSum.Cells(byDateLast, 1))
                ch.SeriesCollection(1).Values = wsSum.Range(wsSum.Cells(byDateFirst, 2), wsSum.Cells(byDateLast, 2))
                ch.SeriesCollection(1).Name = CStr(wsSum.Cells(byDateFirst - 1, 2).Value)
                ch.SeriesCollection(2).Values = wsSum.Range(wsSum.Cells(byDateFirst, 3), wsSum.Cells(byDateLast, 3))
                ch.SeriesCollection(2).Name = CStr(wsSum.Cells(byDateFirst - 1, 3).Value)
                ch.SeriesCollection(3).Values = wsSum.Range(wsSum.Cells(byDateFirst, 4), wsSum.Cells(byDateLast, 4))
                ch.SeriesCollection(3).Name = CStr(wsSum.Cells(byDateFirst - 1, 4).Value)
            End If
        ElseIf InStr(1, ct, "Top 10", vbTextCompare) > 0 Then
            If topCount > 0 Then
                ch.SeriesCollection(1).XValues = wsSum.Range(wsSum.Cells(topFirst, 1), wsSum.Cells(topLast, 1))
                ch.SeriesCollection(1).Values = wsSum.Range(wsSum.Cells(topFirst, 2), wsSum.Cells(topLast, 2))
                ch.SeriesCollection(1).Name = CStr(wsSum.Cells(topFirst - 1, 2).Value)
                ch.SeriesCollection(2).Values = wsSum.Range(wsSum.Cells(topFirst, 3), wsSum.Cells(topLast, 3))
                ch.SeriesCollection(2).Name = CStr(wsSum.Cells(topFirst - 1, 3).Value)
            End If
        End If
    Next co
    On Error GoTo 0
End Sub

Sub ImportData()
    On Error GoTo ErrHandler

    Dim filePath As Variant
    filePath = Application.GetOpenFilename( _
        "Excel Files (*.xlsx;*.xls;*.xlsm),*.xlsx;*.xls;*.xlsm", , _
        "Select data file")
    If filePath = False Then Exit Sub

    Application.ScreenUpdating = False
    Application.Calculation = xlCalculationManual

    Dim wbSrc As Workbook
    Set wbSrc = Workbooks.Open(filePath, ReadOnly:=True, UpdateLinks:=False)

    Dim wsDst As Worksheet
    Set wsDst = ThisWorkbook.Sheets(3)   ' data sheet

    Dim wsSummary As Worksheet
    Set wsSummary = ThisWorkbook.Sheets(1)

    Dim wsLists As Worksheet
    Set wsLists = ThisWorkbook.Sheets(2) ' helper list sheet

    Dim shName As String
    shName = "'" & Replace(wsSummary.Name, "'", "''") & "'"

    ' Map destination headers (row 1) to column numbers.
    Dim destMap As Object
    Set destMap = CreateObject("Scripting.Dictionary")

    Dim dc As Long
    Dim i As Long
    Dim j As Long
    Dim r As Long
    Dim c As Long
    Dim score As Long
    Dim lastC As Long
    Dim tmpLast As Long
    Dim nh As String
    Dim numPart As String
    Dim dstR As Long
    Dim imported As Long
    Dim hasData As Boolean
    Dim dv As Variant
    Dim ngStr As String
    Dim nv As Variant

    For dc = 1 To 50
        If Trim(CStr(wsDst.Cells(1, dc).Value)) <> "" Then
            destMap(NormHeader(wsDst.Cells(1, dc).Value)) = dc
        End If
    Next dc

    ' Find the source sheet + header row with the most matching headers.
    Dim bestSheet As Worksheet
    Dim bestRow As Long
    Dim bestScore As Long
    Set bestSheet = wbSrc.Worksheets(1)
    bestRow = 1
    bestScore = 0

    Dim sh As Worksheet
    For Each sh In wbSrc.Worksheets
        lastC = sh.UsedRange.Columns.Count
        If lastC < 1 Then lastC = 1
        For r = 1 To 30
            score = 0
            For c = 1 To lastC
                If Trim(CStr(sh.Cells(r, c).Value)) <> "" Then
                    If destMap.Exists(NormHeader(sh.Cells(r, c).Value)) Then
                        score = score + 1
                    End If
                End If
            Next c
            If score > bestScore Then
                bestScore = score
                Set bestSheet = sh
                bestRow = r
            End If
        Next r
    Next sh

    Dim dataStart As Long
    dataStart = bestRow + 1

    ' Map source columns to destination columns by normalized header name.
    Dim srcCols() As Long
    Dim dstCols() As Long
    Dim nMap As Long
    nMap = 0
    ReDim srcCols(1 To 200)
    ReDim dstCols(1 To 200)
    lastC = bestSheet.UsedRange.Columns.Count
    If lastC < 1 Then lastC = 1
    For c = 1 To lastC
        nh = NormHeader(bestSheet.Cells(bestRow, c).Value)
        If destMap.Exists(nh) Then
            nMap = nMap + 1
            srcCols(nMap) = c
            dstCols(nMap) = destMap(nh)
        End If
    Next c

    If nMap = 0 Then
        MsgBox "No matching columns found in the selected file.", vbExclamation, "Import Data"
        GoTo CleanUp
    End If

    ' Collect source columns that hold NG1..NG24 quantities.
    Dim ngSrcCols() As Long
    Dim ngSrcNums() As Long
    Dim nNg As Long
    nNg = 0
    ReDim ngSrcCols(1 To 200)
    ReDim ngSrcNums(1 To 200)
    For c = 1 To lastC
        nh = NormHeader(bestSheet.Cells(bestRow, c).Value)
        If Left(nh, 2) = "ng" Then
            numPart = Mid(nh, 3)
            If numPart <> "" And IsNumeric(numPart) Then
                nNg = nNg + 1
                ngSrcCols(nNg) = c
                ngSrcNums(nNg) = CLng(numPart)
            End If
        End If
    Next c

    ' Last source row.
    Dim lastRowSrc As Long
    lastRowSrc = dataStart
    For i = 1 To nMap
        tmpLast = bestSheet.Cells(bestSheet.Rows.Count, srcCols(i)).End(xlUp).Row
        If tmpLast > lastRowSrc Then lastRowSrc = tmpLast
    Next i

    If lastRowSrc < dataStart Then
        MsgBox "No data found in the selected file.", vbExclamation, "Import Data"
        GoTo CleanUp
    End If

    ' Clear old data in the destination sheet (rows below the header).
    Dim lastRowDst As Long
    lastRowDst = wsDst.UsedRange.Row + wsDst.UsedRange.Rows.Count - 1
    If lastRowDst < 2 Then lastRowDst = 2
    wsDst.Range(wsDst.Cells(2, 1), wsDst.Cells(lastRowDst, 28)).ClearContents

    ' Build the Filter Match formula template.
    Dim matchFormula As String
    Dim q As String
    q = Chr(34)
    matchFormula = "=IF(AND(OR(" & shName & "!$B$3=" & q & "All" & q & ",C{R}&" & q & q & "=" & shName & "!$B$3&" & q & q & "),OR(" & shName & "!$D$3=" & q & "All" & q & ",D{R}&" & q & q & "=" & shName & "!$D$3&" & q & q & "),OR(" & shName & "!$F$3=" & q & "All" & q & ",J{R}&" & q & q & "=" & shName & "!$F$3&" & q & q & "),OR(" & shName & "!$H$3=" & q & "All" & q & ",H{R}&" & q & q & "=" & shName & "!$H$3&" & q & q & ")),1,0)"

    Dim dateCell As Range
    Dim dateTxt As String

    dstR = 2
    imported = 0

    For r = dataStart To lastRowSrc
        hasData = False
        For i = 1 To nMap
            If Trim(CStr(bestSheet.Cells(r, srcCols(i)).Value)) <> "" Then
                hasData = True
                Exit For
            End If
        Next i
        If Not hasData Then GoTo NextRow

        ' Copy mapped values (the Date column is written as yyyy-mm-dd text below).
        dv = Empty
        For i = 1 To nMap
            If dstCols(i) = 2 Then
                dv = bestSheet.Cells(r, srcCols(i)).Value
            Else
                wsDst.Cells(dstR, dstCols(i)).Value = bestSheet.Cells(r, srcCols(i)).Value
            End If
        Next i

        ' Normalize the Date column to yyyy-mm-dd text so every formula matches it.
        dateTxt = ""
        If Trim(CStr(dv)) <> "" Then
            dateTxt = Trim(CStr(dv))
            On Error Resume Next
            If TypeName(dv) = "Date" Then
                dateTxt = Format(dv, "yyyy-mm-dd")
            ElseIf IsDate(dv) Then
                dateTxt = Format(CDate(dv), "yyyy-mm-dd")
            End If
            On Error GoTo ErrHandler
        End If
        Set dateCell = wsDst.Cells(dstR, 2)
        dateCell.NumberFormat = "@"
        If dateTxt <> "" Then dateCell.Value = dateTxt

        ' Fill Month / Day from Date when missing.
        If Trim(CStr(wsDst.Cells(dstR, 3).Value)) = "" Or wsDst.Cells(dstR, 3).Value = 0 Then
            If Len(dateTxt) = 10 And Mid(dateTxt, 5, 1) = "-" And Mid(dateTxt, 8, 1) = "-" Then
                wsDst.Cells(dstR, 3).Value = CLng(Mid(dateTxt, 6, 2))
            ElseIf IsDate(dateTxt) Then
                wsDst.Cells(dstR, 3).Value = Month(CDate(dateTxt))
            End If
        End If
        If Trim(CStr(wsDst.Cells(dstR, 4).Value)) = "" Or wsDst.Cells(dstR, 4).Value = 0 Then
            If Len(dateTxt) = 10 And Mid(dateTxt, 5, 1) = "-" And Mid(dateTxt, 8, 1) = "-" Then
                wsDst.Cells(dstR, 4).Value = CLng(Mid(dateTxt, 9, 2))
            ElseIf IsDate(dateTxt) Then
                wsDst.Cells(dstR, 4).Value = Day(CDate(dateTxt))
            End If
        End If

        ' Build NG Detail from NG1..NG24 when the destination cell is empty.
        If Trim(CStr(wsDst.Cells(dstR, 23).Value)) = "" Then
            ngStr = ""
            For j = 1 To nNg
                nv = bestSheet.Cells(r, ngSrcCols(j)).Value
                If IsNumeric(nv) Then
                    If CDbl(nv) <> 0 Then
                        ngStr = ngStr & "NG" & ngSrcNums(j) & ":" & nv & " "
                    End If
                End If
            Next j
            If ngStr <> "" Then
                wsDst.Cells(dstR, 23).Value = Trim(ngStr)
            End If
        End If

        ' Set formula columns (Yield % and Filter Match).
        wsDst.Cells(dstR, 27).Formula = "=IF(N" & dstR & ">0,P" & dstR & "/N" & dstR & "*100,0)"
        wsDst.Cells(dstR, 28).Formula = Replace(matchFormula, "{R}", CStr(dstR))

        dstR = dstR + 1
        imported = imported + 1

NextRow:
    Next r

    ' Remove old rows and formatting left below the new data.
    If imported > 0 Then
        If lastRowDst > dstR Then
            wsDst.Range(wsDst.Cells(dstR, 1), wsDst.Cells(lastRowDst, 28)).Clear
        End If
        RebuildAll wsSummary, wsDst, wsLists, dstR - 1
    End If

CleanUp:
    If Not wbSrc Is Nothing Then wbSrc.Close SaveChanges:=False
    Application.Calculation = xlCalculationAutomatic
    Application.ScreenUpdating = True

    If imported > 0 Then
        MsgBox "Imported " & imported & " rows. The dashboard and summary tables were rebuilt.", vbInformation, "Import Data"
    Else
        MsgBox "No data rows were imported.", vbExclamation, "Import Data"
    End If
    Exit Sub

ErrHandler:
    MsgBox "Import failed: " & Err.Description, vbCritical, "Import Data"
    Resume CleanUp
End Sub
'''

VBA_BUTTON_TEXT = "Import Data"
VBA_MODULE_NAME = "Module1"


def add_vba(inp, out):
    work = tempfile.mktemp(suffix=".xlsm")
    shutil.copyfile(inp, work)
    f = ExcelFile(work)
    if not f.has_vba_project():
        f.add_vba_project()
    names = f.module_names()
    if "ImportData" in names and VBA_MODULE_NAME not in names:
        f.vba_project().rename_module("ImportData", VBA_MODULE_NAME)
        f.set_module(VBA_MODULE_NAME, VBA_CODE)
    elif VBA_MODULE_NAME in names:
        f.set_module(VBA_MODULE_NAME, VBA_CODE)
    else:
        f.vba_project().add_module(VBA_MODULE_NAME, VBA_CODE)
    f.save(out)
    f.close()


def inject_button(src, dst):
    zin = zipfile.ZipFile(src)
    items = {info.filename: zin.read(info.filename) for info in zin.infolist()}
    zin.close()

    sheet_path = "xl/worksheets/sheet1.xml"
    sheet_xml = items[sheet_path].decode("utf-8")
    if "legacyDrawing" not in sheet_xml:
        sheet_xml = sheet_xml.replace("</worksheet>", '<legacyDrawing r:id="rId99"/></worksheet>')
    items[sheet_path] = sheet_xml.encode("utf-8")

    rels_path = "xl/worksheets/_rels/sheet1.xml.rels"
    if rels_path in items:
        rels_xml = items[rels_path].decode("utf-8")
    else:
        rels_xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>')
    if "rId99" not in rels_xml:
        rels_xml = rels_xml.replace(
            "</Relationships>",
            '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/></Relationships>')
    items[rels_path] = rels_xml.encode("utf-8")

    vml = '''<xml xmlns:v="urn:schemas-microsoft-com:vml"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel">
 <o:shapelayout v:ext="edit">
  <o:idmap v:ext="edit" data="1"/>
 </o:shapelayout>
 <v:shapetype id="_x0000_t201" coordsize="21600,21600" o:spt="201"
  path="m,l,21600r21600,l21600,xe">
  <v:stroke joinstyle="miter"/>
  <v:path shadowok="f" o:extrusionok="f" strokeok="f" fillok="f" o:connecttype="rect"/>
  <o:lock v:ext="edit" shapetype="t"/>
 </v:shapetype>
 <v:shape id="_x0000_s1025" type="#_x0000_t201" style="position:absolute; margin-left:20pt;margin-top:20pt;width:120pt;height:30pt;z-index:1; mso-wrap-style:tight" fillcolor="buttonFace [67]" strokecolor="windowText [64]" o:insetmode="auto">
  <v:fill color2="buttonFace [67]" o:detectmouseclick="t"/>
  <o:lock v:ext="edit" rotation="t"/>
  <v:textbox style="mso-direction-alt:auto" o:singleclick="f">
   <div style="text-align:center"><font face="Calibri" size="240" color="#000000">''' + VBA_BUTTON_TEXT + '''</font></div>
  </v:textbox>
  <x:ClientData ObjectType="Button">
   <x:SizeWithCells/>
   <x:Anchor>0, 0, 2, 0, 2, 0, 2, 0</x:Anchor>
   <x:AutoFill>False</x:AutoFill>
   <x:TextHAlign>Center</x:TextHAlign>
   <x:TextVAlign>Center</x:TextVAlign>
   <x:FmlaMacro>[0]!ImportData</x:FmlaMacro>
  </x:ClientData>
 </v:shape>
</xml>
'''
    items["xl/drawings/vmlDrawing1.vml"] = vml.encode("utf-8")

    ct_path = "[Content_Types].xml"
    ct = items[ct_path].decode("utf-8")
    ct = ct.replace(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
        "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
    )
    if 'Extension="vml"' not in ct:
        ct = ct.replace("</Types>", '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/></Types>')
    items[ct_path] = ct.encode("utf-8")

    zout = zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED)
    for name, data in items.items():
        zout.writestr(name, data)
    zout.close()


def main():
    if len(sys.argv) != 3:
        print("usage: add_macro.py <input.xlsx> <output.xlsm>", file=sys.stderr)
        sys.exit(1)
    inp = sys.argv[1]
    out = sys.argv[2]
    tmp_vba = tempfile.mktemp(suffix=".xlsm")
    add_vba(inp, tmp_vba)
    inject_button(tmp_vba, out)
    try:
        os.remove(tmp_vba)
    except OSError:
        pass


if __name__ == "__main__":
    main()
