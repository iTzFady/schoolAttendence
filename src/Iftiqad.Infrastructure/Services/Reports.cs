using ClosedXML.Excel;
using Iftiqad.Application;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace Iftiqad.Infrastructure.Services;

/// <summary>Renders the generic ReportDocument as a right-to-left PDF (QuestPDF) or Excel sheet (ClosedXML).</summary>
public class ReportExporter : IReportExporter
{
    private const string Navy = "#0F2A43";
    private const string Teal = "#0E7C7B";
    private const string Muted = "#5B6B7A";
    private const string Line = "#D9E2EA";
    private static readonly string RegisteredFont;

    // Explicit static constructor: guarantees the QuestPDF license and Arabic-capable font are
    // configured before any layout lambda runs (QuestPDF validates the license before invoking
    // page handlers, so a plain field initializer would run too late).
    static ReportExporter()
    {
        QuestPDF.Settings.License = LicenseType.Community;
        RegisteredFont = RegisterArabicFont();
    }

    private static string RegisterArabicFont()
    {
        // QuestPDF ships Latin fonts only. Register a font that covers Arabic so PDFs never render empty boxes.
        var candidates = new (string Path, string Family)[]
        {
            ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "Arial Unicode MS"),
            ("/System/Library/Fonts/Supplemental/Arial.ttf", "Arial"),
            ("/Library/Fonts/Arial Unicode.ttf", "Arial Unicode MS"),
            ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVu Sans"),
            ("/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf", "Noto Sans Arabic"),
            ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "Liberation Sans"),
            ("C:\\Windows\\Fonts\\arial.ttf", "Arial"),
            ("C:\\Windows\\Fonts\\arialuni.ttf", "Arial Unicode MS")
        };
        foreach (var (path, family) in candidates)
        {
            if (!File.Exists(path)) continue;
            try
            {
                using var stream = File.OpenRead(path);
                QuestPDF.Drawing.FontManager.RegisterFontFromStream(stream);
                return family;
            }
            catch { /* try the next candidate */ }
        }
        return "Lato";
    }

    public byte[] ToPdf(ReportDocument d)
    {
        var columnCount = Math.Max(1, d.Columns.Count);
        var document = Document.Create(container =>
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(28);
                page.PageColor(Colors.White);
                page.DefaultTextStyle(x => x.FontSize(10).FontFamily(RegisteredFont).FontColor(Navy));
                if (d.RightToLeft) page.ContentFromRightToLeft();

                page.Header().Column(col =>
                {
                    col.Item().Text(d.Title).FontSize(18).SemiBold().FontColor(Navy);
                    if (!string.IsNullOrWhiteSpace(d.Subtitle)) col.Item().PaddingTop(2).Text(d.Subtitle!).FontSize(10).FontColor(Muted);
                    col.Item().PaddingTop(8).LineHorizontal(1).LineColor(Line);
                });

                page.Content().PaddingVertical(10).Column(col =>
                {
                    if (d.Summary is { Count: > 0 })
                    {
                        col.Item().PaddingBottom(10).Row(row =>
                        {
                            foreach (var pair in d.Summary)
                            {
                                row.RelativeItem().Background("#F4F7F9").Border(0.5f).BorderColor(Line).Padding(8).Column(card =>
                                {
                                    card.Item().Text(pair.Value).FontSize(15).SemiBold().FontColor(Teal);
                                    card.Item().Text(pair.Key).FontSize(8).FontColor(Muted);
                                });
                                row.ConstantItem(6);
                            }
                        });
                    }

                    if (d.Rows.Count == 0)
                    {
                        col.Item().PaddingTop(20).Text(d.RightToLeft ? "لا توجد بيانات" : "No data").FontColor(Muted);
                    }
                    else
                    {
                        col.Item().Table(table =>
                        {
                            table.ColumnsDefinition(columns =>
                            {
                                for (var i = 0; i < columnCount; i++) columns.RelativeColumn();
                            });
                            table.Header(header =>
                            {
                                foreach (var title in d.Columns)
                                    header.Cell().Background(Navy).PaddingVertical(6).PaddingHorizontal(5)
                                        .Text(title).FontColor(Colors.White).SemiBold().FontSize(9.5f);
                            });
                            var rowIndex = 0;
                            foreach (var row in d.Rows)
                            {
                                var background = rowIndex++ % 2 == 0 ? "#FFFFFF" : "#F7FAFB";
                                for (var i = 0; i < columnCount; i++)
                                {
                                    var value = i < row.Count ? row[i] ?? "" : "";
                                    table.Cell().Background(background).BorderBottom(0.5f).BorderColor(Line)
                                        .PaddingVertical(5).PaddingHorizontal(5).Text(value).FontSize(9);
                                }
                            }
                        });
                    }
                });

                page.Footer().Row(row =>
                {
                    row.RelativeItem().Text(d.Footer ?? "").FontSize(8).FontColor(Muted);
                    row.ConstantItem(80).AlignRight().Text(t =>
                    {
                        t.DefaultTextStyle(x => x.FontSize(8).FontColor(Muted));
                        t.Span(d.RightToLeft ? "صفحة " : "Page ");
                        t.CurrentPageNumber();
                        t.Span(" / ");
                        t.TotalPages();
                    });
                });
            });
        });
        return document.GeneratePdf();
    }

    public byte[] ToXlsx(ReportDocument d)
    {
        using var workbook = new XLWorkbook();
        var name = string.IsNullOrWhiteSpace(d.SheetName) ? "Report" : d.SheetName;
        foreach (var bad in new[] { ':', '\\', '/', '?', '*', '[', ']' }) name = name.Replace(bad, ' ');
        if (name.Length > 31) name = name[..31];
        var ws = workbook.Worksheets.Add(name);
        ws.RightToLeft = d.RightToLeft;

        var row = 1;
        ws.Cell(row, 1).Value = d.Title;
        ws.Range(row, 1, row, Math.Max(1, d.Columns.Count)).Merge().Style
            .Font.SetBold().Font.SetFontSize(16).Font.SetFontColor(XLColor.FromHtml(Navy));
        row++;
        if (!string.IsNullOrWhiteSpace(d.Subtitle))
        {
            ws.Cell(row, 1).Value = d.Subtitle!;
            ws.Range(row, 1, row, Math.Max(1, d.Columns.Count)).Merge().Style.Font.SetFontColor(XLColor.FromHtml(Muted));
            row++;
        }
        if (d.Summary is { Count: > 0 })
        {
            row++;
            foreach (var pair in d.Summary)
            {
                ws.Cell(row, 1).Value = pair.Key;
                ws.Cell(row, 1).Style.Font.SetBold();
                ws.Cell(row, 2).Value = pair.Value;
                ws.Cell(row, 2).Style.Font.SetFontColor(XLColor.FromHtml(Teal)).Font.SetBold();
                row++;
            }
        }
        row++;
        var headerRow = row;
        for (var i = 0; i < d.Columns.Count; i++)
        {
            var cell = ws.Cell(headerRow, i + 1);
            cell.Value = d.Columns[i];
            cell.Style.Font.SetBold().Font.SetFontColor(XLColor.White);
            cell.Style.Fill.SetBackgroundColor(XLColor.FromHtml(Navy));
            cell.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
        }
        row++;
        foreach (var values in d.Rows)
        {
            for (var i = 0; i < d.Columns.Count; i++)
                ws.Cell(row, i + 1).Value = i < values.Count ? values[i] ?? "" : "";
            row++;
        }
        if (d.Columns.Count > 0)
        {
            var tableRange = ws.Range(headerRow, 1, Math.Max(headerRow, row - 1), d.Columns.Count);
            tableRange.Style.Border.InsideBorder = XLBorderStyleValues.Thin;
            tableRange.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
            tableRange.Style.Border.InsideBorderColor = XLColor.FromHtml(Line);
            tableRange.Style.Border.OutsideBorderColor = XLColor.FromHtml(Line);
            ws.Columns(1, d.Columns.Count).AdjustToContents(headerRow, Math.Max(headerRow, row - 1));
            ws.SheetView.FreezeRows(headerRow);
        }
        if (!string.IsNullOrWhiteSpace(d.Footer)) ws.Cell(row + 1, 1).Value = d.Footer!;
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }
}
