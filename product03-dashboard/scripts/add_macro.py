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
    Set wsDst = ThisWorkbook.Sheets(3)   ' "Data Lot"

    Dim wsSummary As Worksheet
    Set wsSummary = ThisWorkbook.Sheets(1)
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

    ' Clear old data in the destination sheet.
    Dim lastRowDst As Long
    lastRowDst = wsDst.UsedRange.Row + wsDst.UsedRange.Rows.Count - 1
    If lastRowDst < 2 Then lastRowDst = 2
    wsDst.Range(wsDst.Cells(2, 1), wsDst.Cells(lastRowDst, 28)).ClearContents

    ' Build the Filter Match formula template.
    Dim matchFormula As String
    Dim q As String
    q = Chr(34)
    matchFormula = "=IF(AND(OR(" & shName & "!$B$3=" & q & "All" & q & ",C{R}&" & q & q & "=" & shName & "!$B$3&" & q & q & "),OR(" & shName & "!$D$3=" & q & "All" & q & ",D{R}&" & q & q & "=" & shName & "!$D$3&" & q & q & "),OR(" & shName & "!$F$3=" & q & "All" & q & ",J{R}&" & q & q & "=" & shName & "!$F$3&" & q & q & "),OR(" & shName & "!$H$3=" & q & "All" & q & ",H{R}&" & q & q & "=" & shName & "!$H$3&" & q & q & ")),1,0)"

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

        ' Copy mapped values.
        For i = 1 To nMap
            wsDst.Cells(dstR, dstCols(i)).Value = bestSheet.Cells(r, srcCols(i)).Value
        Next i

        ' Fill Month / Day from Date when missing.
        dv = wsDst.Cells(dstR, 2).Value
        If Trim(CStr(wsDst.Cells(dstR, 3).Value)) = "" Or wsDst.Cells(dstR, 3).Value = 0 Then
            If IsDate(dv) Then
                wsDst.Cells(dstR, 3).Value = Month(dv)
            ElseIf IsNumeric(dv) Then
                On Error Resume Next
                wsDst.Cells(dstR, 3).Value = Month(CDate(dv))
                On Error GoTo ErrHandler
            End If
        End If
        If Trim(CStr(wsDst.Cells(dstR, 4).Value)) = "" Or wsDst.Cells(dstR, 4).Value = 0 Then
            If IsDate(dv) Then
                wsDst.Cells(dstR, 4).Value = Day(dv)
            ElseIf IsNumeric(dv) Then
                On Error Resume Next
                wsDst.Cells(dstR, 4).Value = Day(CDate(dv))
                On Error GoTo ErrHandler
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

CleanUp:
    If Not wbSrc Is Nothing Then wbSrc.Close SaveChanges:=False
    Application.Calculation = xlCalculationAutomatic
    Application.ScreenUpdating = True

    If imported > 0 Then
        MsgBox "Imported " & imported & " rows.", vbInformation, "Import Data"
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


def add_vba(inp, out):
    work = tempfile.mktemp(suffix=".xlsm")
    shutil.copyfile(inp, work)
    f = ExcelFile(work)
    if not f.has_vba_project():
        f.add_vba_project()
    if "ImportData" in f.module_names():
        f.set_module("ImportData", VBA_CODE)
    else:
        f.vba_project().add_module("ImportData", VBA_CODE)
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
   <x:Anchor>0, 0, 0, 0, 2, 0, 2, 0</x:Anchor>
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
