using ClosedXML.Excel;
using Iftiqad.Application;

namespace Iftiqad.Infrastructure.Services;

/// <summary>Reads the first worksheet of an .xlsx workbook with ClosedXML for the import flow.</summary>
public class SpreadsheetReader : ISpreadsheetReader
{
    public SpreadsheetSheet? Read(byte[] content)
    {
        try
        {
            using var stream = new MemoryStream(content);
            using var workbook = new XLWorkbook(stream);
            var sheet = workbook.Worksheets.First();
            var used = sheet.RangeUsed();
            if (used is null) return new SpreadsheetSheet([], []);
            var firstRow = used.FirstRow();
            var headers = new List<string>();
            var columnByHeader = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var cell in firstRow.Cells())
            {
                var text = cell.GetFormattedString().Trim();
                if (text.Length == 0) continue;
                if (columnByHeader.ContainsKey(text)) continue;
                headers.Add(text);
                columnByHeader[text] = cell.Address.ColumnNumber;
            }
            var rows = new List<SpreadsheetRow>();
            var firstRowNumber = firstRow.RowNumber();
            var lastRowNumber = used.LastRow().RowNumber();
            for (var r = firstRowNumber + 1; r <= lastRowNumber; r++)
            {
                var cells = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var any = false;
                foreach (var (header, column) in columnByHeader)
                {
                    var value = sheet.Cell(r, column).GetFormattedString().Trim();
                    if (value.Length > 0) any = true;
                    cells[header] = value;
                }
                if (any) rows.Add(new SpreadsheetRow(r, cells));
            }
            return new SpreadsheetSheet(headers, rows);
        }
        catch
        {
            return null;
        }
    }
}
