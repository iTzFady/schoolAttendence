using System.Globalization;
using System.Text.Json;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

/// <summary>School profile, settings and the full per-school data export (privacy: admins only, audited).</summary>
public record SchoolDto(Guid Id, string Name, string? Address, string Timezone, string DefaultLanguage, string? SettingsJson);
public record UpdateSchoolDto(string Name, string? Address, string Timezone, string DefaultLanguage, string? SettingsJson = null);

public class SchoolService(IAppDbContext db, ICurrentUser user, ChildAccess access, Audit audit)
{
    public async Task<SchoolDto> GetAsync(CancellationToken ct)
    {
        var sid = user.SchoolId;
        return await db.Set<School>().Where(x => x.Id == sid)
            .Select(x => new SchoolDto(x.Id, x.Name, x.Address, x.Timezone, x.DefaultLanguage, x.SettingsJson)).FirstAsync(ct);
    }

    public async Task<SchoolDto> UpdateAsync(UpdateSchoolDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (string.IsNullOrWhiteSpace(dto.Name)) throw AppException.Invalid("School name is required");
        if (!string.IsNullOrWhiteSpace(dto.SettingsJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(dto.SettingsJson);
                if (doc.RootElement.ValueKind != JsonValueKind.Object) throw AppException.Invalid("Settings must be a JSON object");
            }
            catch (JsonException) { throw AppException.Invalid("Settings must be valid JSON"); }
        }
        var school = await db.Set<School>().FirstAsync(x => x.Id == user.SchoolId, ct);
        school.Name = dto.Name.Trim();
        school.Address = string.IsNullOrWhiteSpace(dto.Address) ? null : dto.Address.Trim();
        school.Timezone = string.IsNullOrWhiteSpace(dto.Timezone) ? school.Timezone : dto.Timezone.Trim();
        school.DefaultLanguage = string.IsNullOrWhiteSpace(dto.DefaultLanguage) ? school.DefaultLanguage : dto.DefaultLanguage.Trim().ToLowerInvariant();
        if (dto.SettingsJson is not null) school.SettingsJson = dto.SettingsJson;
        audit.Record("UpdateSchool", nameof(School), school.Id);
        await db.SaveChangesAsync(ct);
        return new SchoolDto(school.Id, school.Name, school.Address, school.Timezone, school.DefaultLanguage, school.SettingsJson);
    }

    /// <summary>Everything the school owns, as one JSON document. Admins only; the export itself is written to the audit log.</summary>
    public async Task<object> ExportAsync(CancellationToken ct)
    {
        access.RequireAdmin();
        var sid = user.SchoolId;
        var school = await db.Set<School>().FirstAsync(x => x.Id == sid, ct);
        audit.Record("ExportSchool", nameof(School), sid);
        await db.SaveChangesAsync(ct);

        var children = await db.Set<Child>().AsNoTracking().ToListAsync(ct);
        var households = await db.Set<Household>().AsNoTracking().ToListAsync(ct);
        var buildings = await db.Set<Building>().AsNoTracking().ToListAsync(ct);
        var members = await (from m in db.Set<SchoolMembership>().AsNoTracking().Where(x => x.SchoolId == sid)
                             join u in db.Set<User>().AsNoTracking() on m.UserId equals u.Id
                             select new { u.Id, u.Email, u.FullName, u.Phone, u.PreferredLanguage, m.Role, m.IsActive }).ToListAsync(ct);
        var childIds = children.Select(x => x.Id).ToList();
        var householdIds = households.Select(x => x.Id).ToList();

        return new
        {
            exportedAt = DateTime.UtcNow,
            school = new { school.Id, school.Name, school.Address, school.Timezone, school.DefaultLanguage, school.SettingsJson },
            members,
            academicYears = await db.Set<AcademicYear>().AsNoTracking().ToListAsync(ct),
            classes = await db.Set<SchoolClass>().AsNoTracking().ToListAsync(ct),
            classStaff = await db.Set<ClassStaff>().AsNoTracking().ToListAsync(ct),
            buildings = buildings.Select(b => new
            {
                b.Id,
                b.Name,
                b.AddressLine,
                b.Area,
                b.City,
                b.EntranceNotes,
                Lat = b.Location?.Y,
                Lng = b.Location?.X,
                b.LocationSource,
                b.LocationAccuracyM,
                b.LocationCapturedAt,
                b.CreatedAt,
                b.UpdatedAt
            }),
            households = households.Select(h => new
            {
                h.Id,
                h.BuildingId,
                h.FamilyName,
                h.UnitLabel,
                h.Floor,
                h.Notes,
                h.PrimaryPhone,
                h.CustomDataJson,
                h.CreatedAt,
                h.UpdatedAt
            }),
            guardians = await db.Set<Guardian>().AsNoTracking().ToListAsync(ct),
            children = children.Select(c => new
            {
                c.Id,
                c.HouseholdId,
                c.FullName,
                c.Nickname,
                c.Gender,
                c.DateOfBirth,
                c.Status,
                c.Notes,
                c.CustomDataJson,
                c.CreatedAt,
                c.UpdatedAt
            }),
            enrollments = await db.Set<ChildEnrollment>().AsNoTracking().Where(x => childIds.Contains(x.ChildId)).ToListAsync(ct),
            relationships = await db.Set<ChildRelationship>().AsNoTracking().ToListAsync(ct),
            attendanceSessions = await db.Set<AttendanceSession>().AsNoTracking().ToListAsync(ct),
            attendanceRecords = await db.Set<AttendanceRecord>().AsNoTracking().ToListAsync(ct),
            visits = (await db.Set<Visit>().AsNoTracking().ToListAsync(ct)).Select(v => new
            {
                v.Id,
                v.HouseholdId,
                v.VisitedBy,
                v.VisitedAt,
                v.Outcome,
                v.Notes,
                Lat = v.CapturedLocation?.Y,
                Lng = v.CapturedLocation?.X,
                v.CreatedAt,
                v.UpdatedAt
            }),
            visitChildren = await db.Set<VisitChild>().AsNoTracking().ToListAsync(ct),
            contacts = await db.Set<ContactLog>().AsNoTracking().ToListAsync(ct),
            locationPhotos = await db.Set<LocationPhoto>().AsNoTracking().Select(p => new
            {
                p.Id,
                p.BuildingId,
                p.HouseholdId,
                p.PhotoKey,
                p.Kind,
                p.Caption,
                p.TakenAt,
                p.SortOrder,
                p.IsUploaded
            }).ToListAsync(ct),
            visitAssignments = await db.Set<VisitAssignment>().AsNoTracking().ToListAsync(ct),
            customFields = await db.Set<CustomFieldDefinition>().AsNoTracking().ToListAsync(ct),
            auditLogs = await db.Set<AuditLog>().AsNoTracking().Where(x => x.CreatedAt >= DateTime.UtcNow.AddDays(-365))
                .OrderByDescending(x => x.CreatedAt).Take(5000).ToListAsync(ct)
        };
    }
}

public class ReportsService(IAppDbContext db, ICurrentUser user, ChildAccess access, AttendanceService attendance,
    FamilyService family, VisitService visits, AdminService admin, ChildService children, IFileStorage storage)
{
    private static string Pct(double value) => value.ToString("0.0%", CultureInfo.InvariantCulture);
    private static string Date(DateOnly? value) => value?.ToString("yyyy-MM-dd") ?? "-";
    private static string When(DateTime? value) => value?.ToString("yyyy-MM-dd HH:mm") ?? "-";

    public async Task<(string Name, ReportDocument Document)> AttendanceAsync(Guid classId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == classId, ct);
        var rows = await attendance.SummaryAsync(classId, from, to, ct);
        var totalSessions = await db.Set<AttendanceSession>().CountAsync(x => x.ClassId == classId && x.IsCounted && x.SessionDate >= from && x.SessionDate <= to, ct);
        var docRows = rows.Select(r =>
        {
            var recorded = r.Present + r.Absent + r.Late + r.Excused;
            var rate = recorded == 0 ? 1 : 1 - r.Absent / (double)recorded;
            return (IReadOnlyList<string>)[r.FullName, r.Present.ToString(), r.Absent.ToString(), r.Late.ToString(), r.Excused.ToString(), Pct(rate)];
        }).ToList();
        var doc = new ReportDocument(
            "تقرير الحضور والغياب",
            $"{klass.Name} • من {from:yyyy-MM-dd} إلى {to:yyyy-MM-dd}",
            ["الاسم", "حضور", "غياب", "تأخر", "بعذر", "نسبة الحضور"],
            docRows,
            [new("عدد الأطفال", rows.Count.ToString()), new("عدد الاجتماعات", totalSessions.ToString())],
            "Attendance", true, "أُعد بواسطة تطبيق اتفاق");
        return ($"attendance-{klass.Name}-{from:yyyyMMdd}-{to:yyyyMMdd}", doc);
    }

    public async Task<(string Name, ReportDocument Document)> RosterAsync(Guid classId, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == classId, ct);
        var roster = await admin.RosterAsync(classId, ct);
        var rows = roster.Select((r, i) => (IReadOnlyList<string>)[(i + 1).ToString(), r.FullName]).ToList();
        var doc = new ReportDocument("كشف أسماء الأطفال", $"{klass.Name} • {DateTime.UtcNow:yyyy-MM-dd}", ["م", "الاسم"], rows,
            [new("عدد الأطفال", roster.Count.ToString())], "Roster", true, "أُعد بواسطة تطبيق اتفاق");
        return ($"roster-{klass.Name}", doc);
    }

    public async Task<(string Name, ReportDocument Document)> FollowUpAsync(CancellationToken ct)
    {
        var stats = db.Set<ChildStats>();
        var enrollments = db.Set<ChildEnrollment>();
        var classes = db.Set<SchoolClass>();
        var rows = await (from c in access.Accessible().Where(x => x.Status == ChildStatus.Active)
                          join h in db.Set<Household>() on c.HouseholdId equals h.Id
                          join b in db.Set<Building>() on h.BuildingId equals b.Id
                          from s in stats.Where(x => x.ChildId == c.Id).DefaultIfEmpty()
                          from e in enrollments.Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in classes.Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          orderby (s == null ? 0 : s.PriorityScore) descending
                          select new
                          {
                              c.FullName,
                              ClassName = k == null ? "-" : k.Name,
                              Family = h.FamilyName ?? "-",
                              Unit = h.UnitLabel ?? "-",
                              Pinned = b.Location != null,
                              Absences = s == null ? 0 : s.ConsecutiveAbsences,
                              Rate = s == null ? 1 : s.AttendanceRate90d,
                              LastVisit = s == null ? (DateTime?)null : s.LastVisitAt,
                              Priority = s == null ? 0 : s.PriorityScore
                          }).ToListAsync(ct);
        var docRows = rows.Select(r => (IReadOnlyList<string>)[r.FullName, r.ClassName, r.Family, r.Unit, r.Pinned ? "نعم" : "لا",
            r.Absences.ToString(), Pct(r.Rate), When(r.LastVisit), r.Priority.ToString("0.0", CultureInfo.InvariantCulture)]).ToList();
        var doc = new ReportDocument("تقرير المتابعة", $"أسر تحتاج متابعة • {DateTime.UtcNow:yyyy-MM-dd}",
            ["الاسم", "الفصل", "الأسرة", "الوحدة", "العنوان مثبّت", "غياب متتالي", "نسبة الحضور", "آخر زيارة", "درجة الأولوية"],
            docRows, [new("عدد الأطفال", rows.Count.ToString()), new("بحاجة لتثبيت عنوان", rows.Count(r => !r.Pinned).ToString())],
            "FollowUp", true, "أُعد بواسطة تطبيق اتفاق");
        return ($"follow-up-{DateTime.UtcNow:yyyyMMdd}", doc);
    }

    public async Task<(string Name, ReportDocument Document)> ChildAsync(Guid childId, CancellationToken ct)
    {
        var child = await children.GetAsync(childId, ct);
        var history = await attendance.ChildAttendanceAsync(childId, null, null, ct);
        var summary = await attendance.ChildSummaryAsync(childId, ct);
        var relatives = await family.GetFamilyAsync(childId, ct);
        var visitList = await visits.ListAsync(childId, null, null, null, null, 1, 20, ct);
        var rows = history.Select(h => (IReadOnlyList<string>)[Date(h.SessionDate), h.Title ?? "-", h.Type.ToString(), h.Status.ToString(), h.Reason ?? "-", When(h.MarkedAt)]).ToList();
        var subtitle = $"{child.ClassName ?? "-"} • {child.Household.FamilyName ?? "-"} • {child.Household.Area ?? child.Household.AddressLine ?? "-"}";
        var doc = new ReportDocument($"ملف الطفل: {child.FullName}", subtitle,
            ["التاريخ", "الجلسة", "النوع", "الحالة", "السبب", "وقت التسجيل"], rows,
            [new("نسبة الحضور", Pct(summary.Rate)), new("غياب متتالي", summary.ConsecutiveAbsences.ToString()),
             new("مرات الحضور", summary.Present.ToString()), new("مرات الغياب", summary.Absent.ToString()),
             new("الأقارب", relatives.Count.ToString()), new("الزيارات", visitList.Total.ToString())],
            "Child", true, "أُعد بواسطة تطبيق اتفاق");
        return ($"child-{child.FullName}", doc);
    }
}
