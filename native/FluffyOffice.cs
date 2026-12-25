using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

public sealed class OfficeJob
{
    public string operation { get; set; }
    public string kind { get; set; }
    public string locator { get; set; }
    public OfficeChange change { get; set; }
    public OfficeExpected expected { get; set; }
    public string savePath { get; set; }
}
public sealed class OfficeChange
{
    public string type { get; set; }
    public string text { get; set; }
    public string find { get; set; }
    public string replacement { get; set; }
    public string sheet { get; set; }
    public string range { get; set; }
    public string chartType { get; set; }
    public OfficeCell[] cells { get; set; }
    public string title { get; set; }
    public string[] bullets { get; set; }
}
public sealed class OfficeCell
{
    public string address { get; set; }
    public object value { get; set; }
    public string formula { get; set; }
}
public sealed class CellState
{
    public string address { get; set; }
    public bool hasFormula { get; set; }
    public string content { get; set; }
    public string valueType { get; set; }
}
public sealed class OfficeExpected
{
    public string text { get; set; }
    public int count { get; set; }
    public CellState[] cells { get; set; }
    public string fingerprint { get; set; }
}
public sealed class OfficeInfo
{
    public string kind { get; set; }
    public string name { get; set; }
    public string locator { get; set; }
    public bool saved { get; set; }
}
internal static class FluffyOffice
{
    private static readonly string[] Kinds = { "word", "excel", "powerpoint" };
    private static string ProgId(string kind)
    {
        if (kind == "word") return "Word.Application";
        if (kind == "excel") return "Excel.Application";
        if (kind == "powerpoint") return "PowerPoint.Application";
        throw new InvalidOperationException("Choose Word, Excel, or PowerPoint.");
    }
    private static dynamic Collection(string kind)
    {
        dynamic app = Marshal.GetActiveObject(ProgId(kind));
        if (kind == "word") return app.Documents;
        if (kind == "excel") return app.Workbooks;
        return app.Presentations;
    }
    private static OfficeInfo Info(dynamic doc, string kind)
    {
        return new OfficeInfo {
            kind = kind, name = Convert.ToString(doc.Name, CultureInfo.InvariantCulture),
            locator = Convert.ToString(doc.FullName, CultureInfo.InvariantCulture),
            saved = !String.IsNullOrEmpty(Convert.ToString(doc.Path, CultureInfo.InvariantCulture))
        };
    }
    private static OfficeInfo[] List()
    {
        List<OfficeInfo> result = new List<OfficeInfo>();
        foreach (string kind in Kinds)
        {
            try
            {
                dynamic docs = Collection(kind);
                int count = (int)docs.Count;
                for (int i = 1; i <= count && result.Count < 100; i++)
                {
                    dynamic doc = docs[i];
                    result.Add(Info(doc, kind));
                }
            }
            catch (COMException) { }
        }
        return result.ToArray();
    }
    private static dynamic Find(string kind, string locator)
    {
        dynamic docs = Collection(kind);
        int count = (int)docs.Count;
        for (int i = 1; i <= count; i++)
        {
            dynamic doc = docs[i];
            if (String.Equals(Info(doc, kind).locator, locator, StringComparison.OrdinalIgnoreCase)) return doc;
        }
        throw new InvalidOperationException("The selected Office file is no longer open.");
    }
    private static string Limit(string value, int max)
    {
        value = value ?? "";
        return value.Length > max ? value.Substring(0, max) : value;
    }
    private static string Column(int number)
    {
        string result = "";
        while (number > 0) { number--; result = (char)('A' + number % 26) + result; number /= 26; }
        return result;
    }
    private static object Read(dynamic doc, string kind)
    {
        StringBuilder text = new StringBuilder();
        bool complete = true;
        if (kind == "word") text.Append(Convert.ToString(doc.Content.Text, CultureInfo.InvariantCulture));
        else if (kind == "excel")
        {
            dynamic sheets = doc.Worksheets;
            int sheetCount = (int)sheets.Count;
            if (sheetCount > 12) complete = false;
            for (int i = 1; i <= Math.Min(sheetCount, 12); i++)
            {
                dynamic sheet = sheets[i], used = sheet.UsedRange;
                int startRow = (int)used.Row, startCol = (int)used.Column;
                int totalRows = (int)used.Rows.Count, totalCols = (int)used.Columns.Count;
                int rows = Math.Min(totalRows, 100), cols = Math.Min(totalCols, 20);
                if (rows < totalRows || cols < totalCols) complete = false;
                text.Append("Sheet: ").Append((string)sheet.Name).Append('\n');
                string address = Column(startCol) + startRow + ":" + Column(startCol + cols - 1) + (startRow + rows - 1);
                dynamic range = sheet.Range[address];
                object values = range.Formula;
                Array matrix = values as Array;
                for (int r = 0; r < rows; r++)
                {
                    for (int c = 0; c < cols; c++)
                    {
                        object value = matrix == null ? values : matrix.GetValue(r + matrix.GetLowerBound(0), c + matrix.GetLowerBound(1));
                        string cell = Convert.ToString(value, CultureInfo.InvariantCulture);
                        if (!String.IsNullOrEmpty(cell))
                            text.Append(Column(startCol + c)).Append(startRow + r).Append(": ").Append(cell).Append('\t');
                    }
                    text.Append('\n');
                    if (text.Length > 160000) { complete = false; break; }
                }
                if (text.Length > 160000) break;
            }
        }
        else
        {
            dynamic slides = doc.Slides;
            int count = (int)slides.Count;
            if (count > 80) complete = false;
            for (int i = 1; i <= Math.Min(count, 80); i++)
            {
                dynamic slide = slides[i], shapes = slide.Shapes;
                text.Append("Slide ").Append(i).Append('\n');
                for (int s = 1; s <= (int)shapes.Count; s++)
                {
                    dynamic shape = shapes[s];
                    if ((int)shape.HasTextFrame != 0 && (int)shape.TextFrame.HasText != 0)
                        text.Append((string)shape.TextFrame.TextRange.Text).Append('\n');
                }
                if (text.Length > 160000) { complete = false; break; }
            }
        }
        if (text.Length > 160000) complete = false;
        return new { info = Info(doc, kind), text = Limit(text.ToString(), 160000), complete = complete };
    }
    private static void Require(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
    private static CellState State(dynamic sheet, string address)
    {
        Require(Regex.IsMatch(address ?? "", "^[A-Z]{1,3}[1-9][0-9]{0,6}$"), "Use single-cell addresses such as B12.");
        dynamic cell = sheet.Range[address];
        bool formula = Convert.ToBoolean(cell.HasFormula, CultureInfo.InvariantCulture);
        object value = formula ? cell.Formula : cell.Value2;
        return new CellState {
            address = address, hasFormula = formula, content = Convert.ToString(value, CultureInfo.InvariantCulture) ?? "",
            valueType = value == null ? "" : value.GetType().FullName
        };
    }
    private static string FingerprintChartRange(dynamic source)
    {
        int rows = (int)source.Rows.Count, columns = (int)source.Columns.Count;
        int total = rows * columns;
        Require(total >= 2 && total <= 500, "Choose a chart range with 2 to 500 cells.");
        StringBuilder snapshot = new StringBuilder();
        int populated = 0;
        snapshot.Append(rows).Append("x").Append(columns).Append("|");
        for (int row = 1; row <= rows; row++)
        {
            for (int column = 1; column <= columns; column++)
            {
                dynamic cell = source.Cells[row, column];
                bool hasFormula = Convert.ToBoolean(cell.HasFormula, CultureInfo.InvariantCulture);
                object formula = hasFormula ? cell.Formula : null;
                object value = cell.Value2;
                string formulaText = formula == null ? "" : Convert.ToString(formula, CultureInfo.InvariantCulture) ?? "";
                string valueText = value == null ? "" : Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
                string valueType = value == null ? "" : value.GetType().FullName;
                if (!String.IsNullOrWhiteSpace(valueText)) populated++;
                AppendPart(snapshot, hasFormula ? "formula" : "value");
                AppendPart(snapshot, formulaText);
                AppendPart(snapshot, valueText);
                AppendPart(snapshot, valueType);
            }
        }
        Require(populated >= 2, "The selected range needs at least two populated cells to make a chart.");
        using (SHA256 sha = SHA256.Create())
        {
            byte[] digest = sha.ComputeHash(Encoding.UTF8.GetBytes(snapshot.ToString()));
            return BitConverter.ToString(digest).Replace("-", "");
        }
    }
    private static void AppendPart(StringBuilder target, string value)
    {
        value = value ?? "";
        target.Append(value.Length).Append(":").Append(value);
    }
    private static int ChartTypeNumber(string chartType)
    {
        if (chartType == "column") return 51;
        if (chartType == "bar") return 57;
        if (chartType == "line") return 4;
        if (chartType == "pie") return 5;
        throw new InvalidOperationException("Choose a column, bar, line, or pie chart.");
    }
    private static object Prepare(dynamic doc, string kind, OfficeChange change)
    {
        Require(change != null, "Choose an edit.");
        if (kind == "word")
        {
            string current = Convert.ToString(doc.Content.Text, CultureInfo.InvariantCulture);
            Require(current.Length <= 160000, "This document is too long for direct editing.");
            if (change.type == "append_text")
            {
                Require(!String.IsNullOrEmpty(change.text) && change.text.Length <= 160000, "Provide text to append.");
                return new { description = "Append text to Word", before = "", after = change.text, expected = new OfficeExpected { text = current } };
            }
            if (change.type == "replace_text")
            {
                string find = change.find ?? "", replacement = change.replacement ?? "";
                Require(find.Length > 0 && find.Length <= 8000 && replacement.Length <= 160000, "Provide text to replace.");
                int at = current.IndexOf(find, StringComparison.Ordinal);
                Require(at >= 0 && current.IndexOf(find, at + find.Length, StringComparison.Ordinal) < 0, "The text must occur exactly once in the document.");
                dynamic range = doc.Range(at, at + find.Length);
                Require((string)range.Text == find, "Word could not match the selected text exactly.");
                return new { description = "Replace text in Word", before = find, after = replacement, expected = new OfficeExpected { text = current } };
            }
        }
        if (kind == "excel" && change.type == "set_cells")
        {
            Require(!String.IsNullOrWhiteSpace(change.sheet) && change.cells != null && change.cells.Length > 0 && change.cells.Length <= 100, "Choose a sheet and up to 100 cells.");
            dynamic sheet = doc.Worksheets[change.sheet];
            List<CellState> states = new List<CellState>(); List<string> before = new List<string>(), after = new List<string>();
            HashSet<string> addresses = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (OfficeCell item in change.cells)
            {
                Require(item != null && addresses.Add(item.address ?? ""), "Cell addresses must be unique.");
                Require(item.formula == null || (item.formula.StartsWith("=") && item.formula.Length <= 8000), "Provide a valid formula beginning with =.");
                Require(item.value == null || item.value is string || item.value is bool || item.value is int || item.value is long || item.value is double || item.value is decimal, "Use a text, number, or Boolean cell value.");
                Require(!(item.value is string) || ((string)item.value).Length <= 32000, "Cell text is too long.");
                CellState state = State(sheet, item.address); states.Add(state);
                before.Add(item.address + ": " + state.content);
                after.Add(item.address + ": " + (item.formula ?? Convert.ToString(item.value, CultureInfo.InvariantCulture) ?? ""));
            }
            return new { description = "Update cells in " + change.sheet, before = String.Join("\n", before.ToArray()), after = String.Join("\n", after.ToArray()), expected = new OfficeExpected { cells = states.ToArray() } };
        }
        if (kind == "excel" && change.type == "create_chart")
        {
            Require(!String.IsNullOrWhiteSpace(change.sheet), "Choose the worksheet for the chart.");
            Require(!String.IsNullOrWhiteSpace(change.title) && change.title.Length <= 160, "Provide a chart title of up to 160 characters.");
            change.chartType = (change.chartType ?? "").ToLowerInvariant();
            ChartTypeNumber(change.chartType);
            Require(Regex.IsMatch(change.range ?? "", "^[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?$", RegexOptions.IgnoreCase), "Use a single-cell or rectangular A1 range such as A1:B8.");
            dynamic sheet = doc.Worksheets[change.sheet];
            dynamic source = sheet.Range[change.range];
            string fingerprint = FingerprintChartRange(source);
            int count = (int)sheet.ChartObjects().Count;
            return new {
                description = "Create a " + change.chartType + " chart in " + change.sheet,
                before = "Source data: " + change.sheet + "!" + change.range + "; existing charts: " + count,
                after = change.title + " (" + change.chartType + ", using " + change.sheet + "!" + change.range + ")",
                expected = new OfficeExpected { count = count, fingerprint = fingerprint }
            };
        }
        if (kind == "powerpoint" && change.type == "append_slide")
        {
            Require(!String.IsNullOrWhiteSpace(change.title) && change.title.Length <= 160 && change.bullets != null && change.bullets.Length <= 10, "Provide a slide title and up to ten bullets.");
            foreach (string bullet in change.bullets) Require(bullet != null && bullet.Length <= 500, "Slide bullets are too long.");
            int count = (int)doc.Slides.Count;
            return new { description = "Append a PowerPoint slide", before = count + " existing slides",
                after = change.title + "\n" + String.Join("\n", change.bullets), expected = new OfficeExpected { count = count } };
        }
        throw new InvalidOperationException("That edit does not match the selected Office app.");
    }
    private static object Apply(dynamic doc, string kind, OfficeChange change)
    {
        if (kind == "excel" && change.type == "create_chart")
        {
            dynamic sheet = doc.Worksheets[change.sheet];
            dynamic source = sheet.Range[change.range];
            dynamic used = sheet.UsedRange;
            dynamic charts = sheet.ChartObjects();
            int before = (int)charts.Count;
            double left = Convert.ToDouble(used.Left, CultureInfo.InvariantCulture);
            double top = Convert.ToDouble(used.Top, CultureInfo.InvariantCulture) + Convert.ToDouble(used.Height, CultureInfo.InvariantCulture) + 18.0;
            dynamic chartObject = charts.Add(left, top, 420.0, 260.0);
            dynamic chart = chartObject.Chart;
            chart.ChartType = ChartTypeNumber(change.chartType);
            chart.SetSourceData(source);
            chart.HasTitle = true;
            chart.ChartTitle.Text = change.title;
            int count = (int)sheet.ChartObjects().Count;
            int seriesCount = (int)chart.SeriesCollection().Count;
            string actualTitle = Convert.ToString(chart.ChartTitle.Text, CultureInfo.InvariantCulture);
            Require(count == before + 1 && seriesCount > 0 && actualTitle == change.title,
                "Excel did not confirm the new chart. Inspect the workbook before retrying.");
            return new { ok = true, verification = new { chartCount = count, seriesCount = seriesCount, title = actualTitle, sourceRange = change.sheet + "!" + change.range } };
        }
        if (kind == "word" && change.type == "append_text")
        {
            int end = (int)doc.Content.End;
            dynamic range = doc.Range(end - 1, end - 1);
            range.InsertAfter(change.text);
        }
        else if (kind == "word" && change.type == "replace_text")
        {
            string current = (string)doc.Content.Text;
            int at = current.IndexOf(change.find, StringComparison.Ordinal);
            dynamic range = doc.Range(at, at + change.find.Length);
            Require((string)range.Text == change.find, "Word could not match the selected text exactly.");
            range.Text = change.replacement ?? "";
        }
        else if (kind == "excel" && change.type == "set_cells")
        {
            dynamic sheet = doc.Worksheets[change.sheet];
            foreach (OfficeCell item in change.cells)
            {
                dynamic cell = sheet.Range[item.address];
                if (item.formula != null) cell.Formula = item.formula;
                else if (item.value is string && ((string)item.value).StartsWith("=")) cell.Value2 = "'" + (string)item.value;
                else cell.Value2 = item.value;
            }
        }
        else if (kind == "powerpoint" && change.type == "append_slide")
        {
            dynamic slides = doc.Slides;
            dynamic slide = slides.Add((int)slides.Count + 1, 2);
            slide.Shapes.Title.TextFrame.TextRange.Text = change.title;
            slide.Shapes.Placeholders[2].TextFrame.TextRange.Text = String.Join("\r", change.bullets);
        }
        else throw new InvalidOperationException("Unsupported edit.");
        return new { ok = true };
    }
    private static object Execute(OfficeJob job, JavaScriptSerializer json)
    {
        if (job.operation == "list") return List();
        dynamic doc = Find(job.kind, job.locator);
        if (job.operation == "info") return Info(doc, job.kind);
        if (job.operation == "read") return Read(doc, job.kind);
        if (job.operation == "prepare") return Prepare(doc, job.kind, job.change);
        if (job.operation == "apply")
        {
            dynamic prepared = Prepare(doc, job.kind, job.change);
            OfficeExpected expected = json.Deserialize<OfficeExpected>(json.Serialize(prepared.expected));
            if (job.expected == null || json.Serialize(expected) != json.Serialize(job.expected))
                throw new InvalidOperationException("The file changed after the preview. Prepare the edit again.");
            return Apply(doc, job.kind, job.change);
        }
        if (job.operation == "save")
        {
            if (String.IsNullOrEmpty(job.savePath))
            {
                Require(Info(doc, job.kind).saved, "Choose a destination for this file first.");
                doc.Save();
            }
            else if (job.kind == "word") doc.SaveAs2(job.savePath, 16);
            else if (job.kind == "excel") doc.SaveAs(job.savePath, 51);
            else doc.SaveAs(job.savePath, 24);
            return new { ok = true, info = Info(doc, job.kind) };
        }
        throw new InvalidOperationException("Unknown Office operation.");
    }
    private static int Main()
    {
        Console.SetIn(new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)));
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
        Console.SetError(new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true });
        try
        {
            JavaScriptSerializer json = new JavaScriptSerializer(); json.MaxJsonLength = 2000000;
            OfficeJob job = json.Deserialize<OfficeJob>(Console.In.ReadToEnd());
            object result = Execute(job, json);
            Console.WriteLine(json.Serialize(result));
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
