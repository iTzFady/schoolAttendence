using Iftiqad.Application;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Infrastructure.Persistence;

/// <summary>
/// Development only: one organization, one Arabic demo school with staff, classes, families around Alexandria,
/// attendance, visits and a couple of unpinned buildings so every screen has something real to show.
/// All demo accounts use the password ChangeMe123!.
/// </summary>
public class DevSeeder(AppDbContext db, IPasswordService passwords, TenantContext tenant)
{
    public const string DemoPassword = "ChangeMe123!";

    public async Task SeedAsync()
    {
        if (await db.Set<User>().AnyAsync()) return;

        var org = new Organization { Name = "Iftiqad Demo Organization" };
        var school = new School
        {
            OrganizationId = org.Id, Name = "مدرسة القديس مارمرقس", Address = "الإسكندرية", Timezone = "Africa/Cairo", DefaultLanguage = "ar",
            SettingsJson = """{"radarRadiusM":800,"absenceAlert":3,"adminAlert":5}"""
        };
        db.AddRange(org, school);

        var admin = NewUser("admin@iftiqad.local", "أمين الخدمة", "+201000000001");
        var leader = NewUser("leader@iftiqad.local", "ماركو عزمي", "+201000000002");
        var teacher = NewUser("teacher@iftiqad.local", "مريم ميخائيل", "+201000000003");
        var teacher2 = NewUser("teacher2@iftiqad.local", "كيرلس سمير", "+201000000004");
        var viewer = NewUser("viewer@iftiqad.local", "زائر المدرسة", "+201000000005");
        db.AddRange(admin, leader, teacher, teacher2, viewer);

        db.Add(new SchoolMembership { UserId = admin.Id, SchoolId = school.Id, Role = Role.SchoolAdmin, SyncResetAt = DateTime.UtcNow });
        db.Add(new SchoolMembership { UserId = leader.Id, SchoolId = school.Id, Role = Role.ClassLeader, SyncResetAt = DateTime.UtcNow });
        db.Add(new SchoolMembership { UserId = teacher.Id, SchoolId = school.Id, Role = Role.Teacher, SyncResetAt = DateTime.UtcNow });
        db.Add(new SchoolMembership { UserId = teacher2.Id, SchoolId = school.Id, Role = Role.Teacher, SyncResetAt = DateTime.UtcNow });
        db.Add(new SchoolMembership { UserId = viewer.Id, SchoolId = school.Id, Role = Role.Viewer, SyncResetAt = DateTime.UtcNow });
        tenant.SchoolId = school.Id;

        var year = new AcademicYear { Name = "2026/2027", StartDate = new DateOnly(2026, 9, 1), EndDate = new DateOnly(2027, 6, 30), IsCurrent = true };
        db.Add(year);
        var class1 = new SchoolClass { AcademicYearId = year.Id, Name = "ابتدائي أولى", GradeLevel = "1", SortOrder = 1 };
        var class2 = new SchoolClass { AcademicYearId = year.Id, Name = "ابتدائي ثانية", GradeLevel = "2", SortOrder = 2 };
        var class3 = new SchoolClass { AcademicYearId = year.Id, Name = "ابتدائي ثالثة", GradeLevel = "3", SortOrder = 3 };
        db.AddRange(class1, class2, class3);
        db.Add(new ClassStaff { ClassId = class1.Id, UserId = teacher.Id, StaffRole = ClassStaffRole.Teacher });
        db.Add(new ClassStaff { ClassId = class1.Id, UserId = leader.Id, StaffRole = ClassStaffRole.Leader });
        db.Add(new ClassStaff { ClassId = class2.Id, UserId = teacher2.Id, StaffRole = ClassStaffRole.Teacher });
        db.Add(new ClassStaff { ClassId = class2.Id, UserId = leader.Id, StaffRole = ClassStaffRole.Leader });
        db.Add(new ClassStaff { ClassId = class3.Id, UserId = teacher2.Id, StaffRole = ClassStaffRole.Teacher });
        await db.SaveChangesAsync();

        // ----- buildings around Alexandria (one shared pin per building) -----
        var b1 = new Building { Name = "عمارة 12 - شارع النبي دانيال", AddressLine = "12 شارع النبي دانيال", Area = "محطة الرمل", City = "الإسكندرية", EntranceNotes = "بجوار الصيدلية، الدور الأرضي" };
        Pin(b1, 31.20350, 29.91800, admin.Id);
        var b2 = new Building { Name = "برج الأمل", AddressLine = "5 شارع الصفا", Area = "العطارين", City = "الإسكندرية", EntranceNotes = "المدخل من الناحية الجانبية" };
        Pin(b2, 31.19780, 29.92350, teacher.Id);
        var b3 = new Building { Name = "عمارة 7 - شارع صفية زغلول", AddressLine = "7 شارع صفية زغلول", Area = "محرم بك", City = "الإسكندرية" };
        Pin(b3, 31.20600, 29.90900, leader.Id);
        var b4 = new Building { Name = "بيت 3 - كوم الدكة", AddressLine = "3 درب الحجر", Area = "كوم الدكة", City = "الإسكندرية", EntranceNotes = "أول يمين بعد البقال" };
        var b5 = new Building { Name = "عمارة 20 - محرم بك", AddressLine = "20 شارع الرصافة", Area = "محرم بك", City = "الإسكندرية" };
        db.AddRange(b1, b2, b3, b4, b5);
        await db.SaveChangesAsync();

        // ----- households, guardians and children -----
        var h1 = new Household { BuildingId = b1.Id, FamilyName = "جرجس", UnitLabel = "4", Floor = "الثاني", PrimaryPhone = "201001112223", Notes = "يفضل الزيارة بعد الخامسة مساءً" };
        var h2 = new Household { BuildingId = b1.Id, FamilyName = "فايز", UnitLabel = "7", Floor = "الثالث", PrimaryPhone = "201001112224" };
        var h3 = new Household { BuildingId = b2.Id, FamilyName = "شنودة", UnitLabel = "12", Floor = "الخامس", PrimaryPhone = "201112223334" };
        var h4 = new Household { BuildingId = b2.Id, FamilyName = "عادل", UnitLabel = "3", Floor = "الأول", PrimaryPhone = "201112223335" };
        var h5 = new Household { BuildingId = b3.Id, FamilyName = "مكرم", UnitLabel = "9", Floor = "الرابع", PrimaryPhone = "201223334445" };
        var h6 = new Household { BuildingId = b3.Id, FamilyName = "جرجس", UnitLabel = "2", Floor = "الأرضي", PrimaryPhone = "201223334446", Notes = "أسرة أخرى بنفس اسم العائلة في نفس العمارة" };
        var h7 = new Household { BuildingId = b4.Id, FamilyName = "بطرس", UnitLabel = "3", Floor = "الأرضي", PrimaryPhone = "201001112223", Notes = "نفس رقم هاتف أسرة جرجس" };
        var h8 = new Household { BuildingId = b4.Id, FamilyName = "داود", UnitLabel = "5", Floor = "الثاني", PrimaryPhone = "201556667778" };
        var h9 = new Household { BuildingId = b5.Id, FamilyName = "سليمان", UnitLabel = "20", Floor = "السادس", PrimaryPhone = "201556667779" };
        var households = new[] { h1, h2, h3, h4, h5, h6, h7, h8, h9 };
        db.AddRange(households);
        await db.SaveChangesAsync();

        db.AddRange(
            new Guardian { HouseholdId = h1.Id, FullName = "ماجد جرجس", Relation = "الأب", Phone = "201001112223", Whatsapp = "201001112223", IsPrimary = true },
            new Guardian { HouseholdId = h1.Id, FullName = "نيفين رفعت", Relation = "الأم", Phone = "201001112299", IsPrimary = false },
            new Guardian { HouseholdId = h2.Id, FullName = "هاني فايز", Relation = "الأب", Phone = "201001112224", Whatsapp = "201001112224", IsPrimary = true },
            new Guardian { HouseholdId = h3.Id, FullName = "رامي شنودة", Relation = "الأب", Phone = "201112223334", IsPrimary = true },
            new Guardian { HouseholdId = h4.Id, FullName = "سحر عادل", Relation = "الأم", Phone = "201112223335", Whatsapp = "201112223335", IsPrimary = true },
            new Guardian { HouseholdId = h5.Id, FullName = "نبيل مكرم", Relation = "الأب", Phone = "201223334445", IsPrimary = true },
            new Guardian { HouseholdId = h6.Id, FullName = "فادي جرجس", Relation = "الأب", Phone = "201223334446", IsPrimary = true },
            new Guardian { HouseholdId = h7.Id, FullName = "مينا بطرس", Relation = "الأب", Phone = "201001112223", Whatsapp = "201001112223", IsPrimary = true },
            new Guardian { HouseholdId = h8.Id, FullName = "إيريني داود", Relation = "الأم", Phone = "201556667778", IsPrimary = true },
            new Guardian { HouseholdId = h9.Id, FullName = "عماد سليمان", Relation = "الأب", Phone = "201556667779", IsPrimary = true });
        await db.SaveChangesAsync();

        var kids = new List<(Child Child, SchoolClass Class, Household Home, int Absences)>
        {
            (NewChild(h1.Id, "مارك ماجد جرجس", "مارك", Gender.Male, 2018, 3, 12), class1, h1, 0),
            (NewChild(h1.Id, "يوسف ماجد جرجس", "يوسف", Gender.Male, 2020, 1, 5), class1, h1, 0),
            (NewChild(h2.Id, "سارة هاني فايز", "سارة", Gender.Female, 2018, 5, 20), class1, h2, 3),
            (NewChild(h3.Id, "كيرلس رامي شنودة", "كيرلس", Gender.Male, 2018, 7, 9), class1, h3, 1),
            (NewChild(h4.Id, "مارينا عادل", "مارينا", Gender.Female, 2018, 9, 14), class1, h4, 0),
            (NewChild(h5.Id, "بيشوي نبيل مكرم", "بيشوي", Gender.Male, 2018, 11, 2), class1, h5, 4),
            (NewChild(h6.Id, "مريم فادي جرجس", "مريم", Gender.Female, 2017, 4, 18), class2, h6, 2),
            (NewChild(h7.Id, "أنطون مينا بطرس", "أنطون", Gender.Male, 2017, 6, 22), class2, h7, 0),
            (NewChild(h8.Id, "فيلوباتير داود", "فيلو", Gender.Male, 2017, 8, 30), class2, h8, 1),
            (NewChild(h9.Id, "مريم عماد سليمان", "مريم", Gender.Female, 2016, 2, 10), class3, h9, 0),
            (NewChild(h9.Id, "لوقا عماد سليمان", "لوقا", Gender.Male, 2017, 12, 1), class3, h9, 2),
            (NewChild(h3.Id, "دانيال رامي شنودة", "دانيال", Gender.Male, 2016, 10, 16), class3, h3, 0)
        };
        foreach (var (child, klass, _, _) in kids)
        {
            db.Add(child);
            db.Add(new ChildEnrollment { ChildId = child.Id, ClassId = klass.Id, AcademicYearId = year.Id, StartDate = year.StartDate, IsActive = true });
        }
        await db.SaveChangesAsync();

        // photo keys are intentionally left null: photos need real uploads (camera) to exist in storage.

        // ----- last three Sundays of attendance for class 1 and class 2 (relative to today) -----
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var class1Kids = kids.Where(k => k.Class.Id == class1.Id).ToList();
        var class2Kids = kids.Where(k => k.Class.Id == class2.Id).ToList();
        for (var week = 4; week >= 0; week--)
        {
            var date = today.AddDays(-(int)today.DayOfWeek - 7 * week + 5); // Friday of each week (weekend in Egypt)
            if (date > today) date = today;
            AddSession(class1.Id, date, "اجتماع الأحد", teacher.Id, class1Kids, week);
            AddSession(class2.Id, date, "اجتماع الأحد", teacher2.Id, class2Kids, week);
        }
        await db.SaveChangesAsync();

        // ----- stats (priority score) -----
        foreach (var (child, _, _, absences) in kids)
        {
            var rate = Math.Max(0.4, 1 - absences / 10.0);
            var score = Math.Round(40 * Math.Min(absences, 4) / 4.0 + 30 * Math.Min(absences * 10 / 60.0, 1) + 20 * (1 - rate) + (absences >= 3 ? 10 : 0), 1);
            db.Add(new ChildStats
            {
                ChildId = child.Id, ConsecutiveAbsences = absences, AttendanceRate90d = Math.Round(rate, 3), PriorityScore = score, HighRisk = absences >= 3,
                LastSessionDate = today, LastPresentDate = absences > 0 ? null : today, LastVisitAt = null
            });
        }
        await db.SaveChangesAsync();

        // ----- visits: teacher visited Mark's family and linked Anton (class 2) as a cousin who lives in the same building -----
        var visit1 = new Visit
        {
            HouseholdId = h1.Id, VisitedBy = teacher.Id, VisitedAt = DateTime.UtcNow.AddDays(-9).Date.AddHours(17), Outcome = VisitOutcome.Visited,
            Notes = "الأسرة مرحبة، مارك مواظب ويوسف سيبدأ الحضانة العام القادم.", CapturedLocation = Geo.Make(31.20352, 29.91802)
        };
        db.Add(visit1);
        db.Add(new VisitChild { VisitId = visit1.Id, ChildId = class1Kids[0].Child.Id, AddedDuringVisit = false });
        db.Add(new VisitChild { VisitId = visit1.Id, ChildId = class1Kids[1].Child.Id, AddedDuringVisit = false });
        var visit2 = new Visit
        {
            HouseholdId = h2.Id, VisitedBy = leader.Id, VisitedAt = DateTime.UtcNow.AddDays(-3).Date.AddHours(18), Outcome = VisitOutcome.NotHome,
            Notes = "لم يتواجد أحد بالمنزل، سنحاول مرة أخرى."
        };
        db.Add(visit2);
        db.Add(new VisitChild { VisitId = visit2.Id, ChildId = class1Kids[2].Child.Id, AddedDuringVisit = false });
        var visit3 = new Visit
        {
            HouseholdId = h3.Id, VisitedBy = teacher.Id, VisitedAt = DateTime.UtcNow.AddDays(-20).Date.AddHours(16), Outcome = VisitOutcome.Phoned,
            Notes = "مكالمة هاتفية مع الأب للاطمئنان على كيرلس."
        };
        db.Add(visit3);
        db.Add(new VisitChild { VisitId = visit3.Id, ChildId = class1Kids[3].Child.Id, AddedDuringVisit = false });
        await db.SaveChangesAsync();

        // mark stats for visited children so radar ordering is meaningful
        var visited = new Dictionary<Guid, DateTime> { [class1Kids[0].Child.Id] = visit1.VisitedAt, [class1Kids[3].Child.Id] = visit3.VisitedAt };
        foreach (var s in await db.Set<ChildStats>().ToListAsync())
        {
            if (visited.TryGetValue(s.ChildId, out var when))
            {
                s.LastVisitAt = when;
                s.PriorityScore = Math.Max(0, Math.Round(s.PriorityScore - 35, 1));
            }
        }
        await db.SaveChangesAsync();

        // ----- family link: Mark and Anton are cousins (different households, same building) -----
        var mark = class1Kids[0].Child; var anton = class2Kids[1].Child;
        var (lo, hi) = mark.Id.CompareTo(anton.Id) < 0 ? (mark.Id, anton.Id) : (anton.Id, mark.Id);
        db.Add(new ChildRelationship { ChildId = lo, RelatedChildId = hi, RelationType = RelationType.Cousin, Source = LinkSource.Visit, CreatedBy = teacher.Id });
        await db.SaveChangesAsync();

        db.Add(new ContactLog { ChildId = class1Kids[2].Child.Id, GuardianId = db.Set<Guardian>().Local.FirstOrDefault(g => g.HouseholdId == h2.Id)?.Id, UserId = teacher.Id, Channel = ContactChannel.WhatsApp, OccurredAt = DateTime.UtcNow.AddDays(-2), Note = "تواصل مع الأم بخصوص الغياب" });
        db.Add(new Notification { UserId = teacher.Id, Type = "visit", Title = "تمت زيارة أسرة", Body = "تم تسجيل زيارة لأسرة جرجس.", DataJson = $"{{\"visitId\":\"{visit1.Id}\"}}" });
        await db.SaveChangesAsync();
    }

    private User NewUser(string email, string fullName, string phone) => new()
    {
        Email = email, FullName = fullName, Phone = phone, PasswordHash = passwords.Hash(DemoPassword)
    };

    private static void Pin(Building building, double lat, double lng, Guid by)
    {
        building.Location = Geo.Make(lat, lng);
        building.LocationSource = LocationSource.VisitCaptured;
        building.LocationAccuracyM = 8;
        building.LocationCapturedAt = DateTime.UtcNow.AddDays(-30);
        building.LocationCapturedBy = by;
    }

    private static Child NewChild(Guid householdId, string name, string nickname, Gender gender, int birthYear, int birthMonth, int birthDay) => new()
    {
        HouseholdId = householdId, FullName = name, Nickname = nickname, Gender = gender,
        DateOfBirth = new DateOnly(birthYear, birthMonth, Math.Min(birthDay, 28))
    };

    private void AddSession(Guid classId, DateOnly date, string title, Guid markedBy, List<(Child Child, SchoolClass Class, Household Home, int Absences)> roster, int weeksAgo)
    {
        var session = new AttendanceSession { ClassId = classId, SessionDate = date, Title = title, SessionType = SessionType.Regular, IsCounted = true, CreatedBy = markedBy };
        db.Add(session);
        foreach (var (child, _, _, absences) in roster)
        {
            // the "absences" value is how many of the most recent sessions this child missed
            var missed = weeksAgo < absences;
            var status = missed ? AttendanceStatus.Absent : (weeksAgo == 1 && child.Nickname == "فيلو" ? AttendanceStatus.Late : AttendanceStatus.Present);
            db.Add(new AttendanceRecord
            {
                SessionId = session.Id, ChildId = child.Id, Status = status, MarkedBy = markedBy,
                Reason = status == AttendanceStatus.Absent ? "مرض" : null,
                MarkedAt = date.ToDateTime(new TimeOnly(10, 30), DateTimeKind.Utc)
            });
        }
    }
}
