using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record BuildingDto(Guid Id, string? Name, string? AddressLine, string? Area, string? City, string? EntranceNotes,
    double? Lat, double? Lng, LocationSource LocationSource, double? LocationAccuracyM, DateTime? LocationCapturedAt, double? Meters);
public record CreateBuildingDto(Guid? Id, string? Name, string? AddressLine, string? Area, string? City, string? EntranceNotes, double? Lat, double? Lng);
public record UpdateBuildingDto(string? Name, string? AddressLine, string? Area, string? City, string? EntranceNotes);
public record PinResult(string Status, Guid BuildingId, double? Lat, double? Lng, LocationSource LocationSource, DateTime? CapturedAt);
public record PhotoRequest(Guid? Id, PhotoKind Kind, string? Caption, Guid? HouseholdId, double? Lat, double? Lng, DateTime? TakenAt, string ContentType = "image/jpeg");
public record PhotoUploadInfo(Guid PhotoId, string UploadUrl, string PhotoKey);
public record PhotoDto(Guid Id, Guid BuildingId, Guid? HouseholdId, PhotoKind Kind, string? Caption, DateTime TakenAt, string Url, int SortOrder, double? Lat, double? Lng, Guid TakenBy);
public record UpdatePhotoDto(string? Caption, PhotoKind? Kind, Guid? HouseholdId);
public record PhotoOrderDto(List<Guid> PhotoIds);
public record BuildingChildDto(Guid Id, string FullName, string? PhotoKey, string? PhotoUrl, Guid? ClassId, string? ClassName, int ConsecutiveAbsences, double PriorityScore, DateTime? LastVisitAt, bool IsMine);
public record BuildingHouseholdDto(Guid Id, string? FamilyName, string? UnitLabel, string? Floor, string? PrimaryPhone, List<BuildingChildDto> Children);
public record BuildingDetail(Guid Id, string? Name, string? AddressLine, string? Area, string? City, string? EntranceNotes,
    double? Lat, double? Lng, LocationSource LocationSource, double? LocationAccuracyM, DateTime? LocationCapturedAt,
    int PhotoCount, int ChildrenCount, List<BuildingHouseholdDto> Households);
public record MergeResult(Guid TargetId, int MovedHouseholds, int MovedPhotos);

public class BuildingService(IAppDbContext db, ICurrentUser user, ChildAccess access, IFileStorage storage, Audit audit)
{
    private static readonly TimeSpan UrlTtl = TimeSpan.FromMinutes(30);

    private static BuildingDto ToDto(Building b, double? meters = null) => new(b.Id, b.Name, b.AddressLine, b.Area, b.City,
        b.EntranceNotes, b.Location?.Y, b.Location?.X, b.LocationSource, b.LocationAccuracyM, b.LocationCapturedAt, meters);

    /// <summary>Find an existing building before creating one (dedupe). Searches by distance and/or address text.</summary>
    public async Task<List<BuildingDto>> SearchAsync(double? lat, double? lng, int radiusM, string? q, CancellationToken ct)
    {
        var query = db.Set<Building>().AsQueryable();
        if (!string.IsNullOrWhiteSpace(q))
        {
            var pattern = $"%{q.Trim()}%";
            query = query.Where(x => EF.Functions.ILike(x.Name ?? "", pattern) || EF.Functions.ILike(x.AddressLine ?? "", pattern) || EF.Functions.ILike(x.Area ?? "", pattern));
        }
        if (lat is double la && lng is double lo)
        {
            var me = Geo.Make(la, lo);
            var found = await query.Where(x => x.Location != null && x.Location!.IsWithinDistance(me, Math.Clamp(radiusM <= 0 ? 100 : radiusM, 10, 5000)))
                .Select(x => new { Building = x, Meters = x.Location!.Distance(me) }).OrderBy(x => x.Meters).Take(25).ToListAsync(ct);
            return found.Select(x => ToDto(x.Building, x.Meters)).ToList();
        }
        return (await query.OrderBy(x => x.Name).Take(25).ToListAsync(ct)).Select(x => ToDto(x)).ToList();
    }

    public async Task<BuildingDto> GetBasicAsync(Guid id, CancellationToken ct)
    {
        await EnsureBuildingAccessAsync(id, ct);
        return ToDto(await db.Set<Building>().FirstAsync(x => x.Id == id, ct));
    }

    public async Task<BuildingDetail> GetAsync(Guid id, CancellationToken ct)
    {
        await EnsureBuildingAccessAsync(id, ct);
        var b = await db.Set<Building>().FirstAsync(x => x.Id == id, ct);
        var photos = await db.Set<LocationPhoto>().CountAsync(x => x.BuildingId == id && x.IsUploaded, ct);

        // Households that hold at least one child visible to this user. Admins see every household.
        var mine = access.Accessible().Where(x => x.Status == ChildStatus.Active);
        var householdIds = user.IsSchoolAdmin
            ? await db.Set<Household>().Where(h => h.BuildingId == id).Select(h => h.Id).ToListAsync(ct)
            : await (from h in db.Set<Household>().Where(h => h.BuildingId == id)
                     join c in mine on h.Id equals c.HouseholdId
                     select h.Id).Distinct().ToListAsync(ct);
        var households = await db.Set<Household>().Where(h => householdIds.Contains(h.Id)).ToListAsync(ct);

        var kids = await (from c in mine.Where(c => householdIds.Contains(c.HouseholdId))
                          from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in db.Set<SchoolClass>().Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          from s in db.Set<ChildStats>().Where(x => x.ChildId == c.Id).DefaultIfEmpty()
                          select new { c, ClassId = k == null ? (Guid?)null : k.Id, ClassName = k == null ? null : k.Name, s }).ToListAsync(ct);
        var myClasses = await access.MyClassIds().ToListAsync(ct);
        var myKids = await db.Set<ChildEnrollment>().Where(e => e.IsActive && myClasses.Contains(e.ClassId)).Select(e => e.ChildId).ToListAsync(ct);
        var mySet = myKids.ToHashSet();

        var childDtos = kids.Select(x => new BuildingChildDto(x.c.Id, x.c.FullName, x.c.PhotoKey,
            string.IsNullOrEmpty(x.c.PhotoKey) ? null : storage.DownloadUrl(x.c.PhotoKey, UrlTtl), x.ClassId, x.ClassName,
            x.s?.ConsecutiveAbsences ?? 0, x.s?.PriorityScore ?? 0, x.s?.LastVisitAt, user.IsSchoolAdmin || mySet.Contains(x.c.Id))).ToList();

        var hs = households.OrderBy(h => h.Floor).ThenBy(h => h.UnitLabel).Select(h => new BuildingHouseholdDto(h.Id, h.FamilyName, h.UnitLabel, h.Floor, h.PrimaryPhone,
            childDtos.Where(c => kids.Any(k => k.c.Id == c.Id && k.c.HouseholdId == h.Id)).OrderByDescending(c => c.IsMine).ThenByDescending(c => c.PriorityScore).ToList())).ToList();

        return new BuildingDetail(b.Id, b.Name, b.AddressLine, b.Area, b.City, b.EntranceNotes, b.Location?.Y, b.Location?.X, b.LocationSource,
            b.LocationAccuracyM, b.LocationCapturedAt, photos, childDtos.Count, hs);
    }

    public async Task<BuildingDto> CreateAsync(CreateBuildingDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        if (dto.Id is Guid wanted && await db.Set<Building>().FirstOrDefaultAsync(x => x.Id == wanted, ct) is { } same) return ToDto(same);
        var building = NewBuilding(dto);
        db.Set<Building>().Add(building);
        audit.Record("CreateBuilding", nameof(Building), building.Id);
        await db.SaveChangesAsync(ct);
        return ToDto(building);
    }

    public Building NewBuilding(CreateBuildingDto dto)
    {
        var building = new Building
        {
            Id = dto.Id ?? Guid.NewGuid(),
            Name = dto.Name,
            AddressLine = dto.AddressLine,
            Area = dto.Area,
            City = dto.City,
            EntranceNotes = dto.EntranceNotes
        };
        if (dto.Lat is double lat && dto.Lng is double lng)
        {
            building.Location = Geo.Make(lat, lng);
            building.LocationSource = LocationSource.ManualPin;
            building.LocationCapturedAt = DateTime.UtcNow;
            building.LocationCapturedBy = user.UserId;
        }
        return building;
    }

    public async Task<BuildingDto> UpdateAsync(Guid id, UpdateBuildingDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureBuildingAccessAsync(id, ct);
        var b = await db.Set<Building>().FirstAsync(x => x.Id == id, ct);
        b.Name = dto.Name; b.AddressLine = dto.AddressLine; b.Area = dto.Area; b.City = dto.City; b.EntranceNotes = dto.EntranceNotes;
        audit.Record("UpdateBuilding", nameof(Building), id);
        await db.SaveChangesAsync(ct);
        return ToDto(b);
    }

    /// <summary>Pin the building where the teacher is standing. One pin serves every household in the building.</summary>
    public async Task<PinResult> PinAsync(Guid buildingId, double lat, double lng, double? accuracyM, DateTime capturedAt, bool force, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureBuildingAccessAsync(buildingId, ct);
        var building = await db.Set<Building>().FirstAsync(x => x.Id == buildingId, ct);
        var when = capturedAt.ToUniversalTime();

        if (building.LocationCapturedAt is DateTime existingAt && existingAt > when)
            return new PinResult("ignored_older", buildingId, building.Location?.Y, building.Location?.X, building.LocationSource, building.LocationCapturedAt);

        if (building.Location is { } old && !force)
        {
            var meters = Geo.Meters(old.Y, old.X, lat, lng);
            if (meters > 100)
                throw AppException.Conflict("LocationDiffers", "The new point is far from the saved pin",
                    new { oldLat = old.Y, oldLng = old.X, newLat = lat, newLng = lng, meters = Math.Round(meters) });
        }
        building.Location = Geo.Make(lat, lng);
        building.LocationSource = LocationSource.VisitCaptured;
        building.LocationAccuracyM = accuracyM;
        building.LocationCapturedAt = when;
        building.LocationCapturedBy = user.UserId;
        audit.Record("PinLocation", nameof(Building), buildingId, new { lat, lng, accuracyM, force });
        await db.SaveChangesAsync(ct);
        return new PinResult("pinned", buildingId, lat, lng, building.LocationSource, when);
    }

    public async Task<MergeResult> MergeAsync(Guid targetId, Guid sourceId, CancellationToken ct)
    {
        access.RequireAdmin();
        if (targetId == sourceId) throw AppException.Invalid("Choose two different buildings");
        var buildings = await db.Set<Building>().Where(x => x.Id == targetId || x.Id == sourceId).ToListAsync(ct);
        var target = buildings.FirstOrDefault(x => x.Id == targetId) ?? throw AppException.NotFound("Target building");
        _ = buildings.FirstOrDefault(x => x.Id == sourceId) ?? throw AppException.NotFound("Source building");
        var households = await db.Set<Household>().Where(h => h.BuildingId == sourceId).ToListAsync(ct);
        foreach (var h in households) h.BuildingId = targetId;
        var photos = await db.Set<LocationPhoto>().Where(p => p.BuildingId == sourceId).ToListAsync(ct);
        foreach (var p in photos) p.BuildingId = targetId;
        var source = buildings.First(x => x.Id == sourceId);
        if (target.Location is null && source.Location is not null)
        {   // keep the one pin we have
            target.Location = source.Location; target.LocationSource = source.LocationSource;
            target.LocationAccuracyM = source.LocationAccuracyM; target.LocationCapturedAt = source.LocationCapturedAt; target.LocationCapturedBy = source.LocationCapturedBy;
        }
        db.Set<Building>().Remove(source);
        audit.Record("MergeBuilding", nameof(Building), targetId, new { sourceId, households = households.Count, photos = photos.Count });
        await db.SaveChangesAsync(ct);
        return new MergeResult(targetId, households.Count, photos.Count);
    }

    public async Task<PhotoUploadInfo> RequestPhotoAsync(Guid buildingId, PhotoRequest req, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureBuildingAccessAsync(buildingId, ct);
        if (req.HouseholdId is Guid hid && !await db.Set<Household>().AnyAsync(h => h.Id == hid && h.BuildingId == buildingId, ct))
            throw AppException.Invalid("That household is not in this building");
        var id = req.Id ?? Guid.NewGuid();
        var photo = await db.Set<LocationPhoto>().FirstOrDefaultAsync(x => x.Id == id, ct);
        var (ext, mime) = ImageTypes.Normalize(req.ContentType);
        if (photo is null)
        {
            var count = await db.Set<LocationPhoto>().CountAsync(x => x.BuildingId == buildingId, ct);
            photo = new LocationPhoto
            {
                Id = id,
                BuildingId = buildingId,
                HouseholdId = req.HouseholdId,
                Kind = req.Kind,
                Caption = req.Caption,
                TakenBy = user.UserId,
                TakenAt = (req.TakenAt ?? DateTime.UtcNow).ToUniversalTime(),
                SortOrder = count,
                PhotoKey = $"schools/{user.SchoolId}/buildings/{buildingId}/{id}.{ext}",
                CapturedLocation = req is { Lat: double la, Lng: double lo } ? Geo.Make(la, lo) : null
            };
            db.Set<LocationPhoto>().Add(photo);
            audit.Record("AddLocationPhoto", nameof(LocationPhoto), id, new { buildingId, req.Kind });
        }
        await db.SaveChangesAsync(ct);
        return new PhotoUploadInfo(photo.Id, storage.UploadUrl(photo.PhotoKey, mime, TimeSpan.FromMinutes(15)), photo.PhotoKey);
    }

    public async Task ConfirmPhotoAsync(Guid photoId, CancellationToken ct)
    {
        var photo = await db.Set<LocationPhoto>().FirstOrDefaultAsync(x => x.Id == photoId, ct) ?? throw AppException.NotFound("Photo");
        if (photo.TakenBy != user.UserId && !user.IsSchoolAdmin && user.Role < Role.ClassLeader) throw AppException.Forbidden();
        photo.IsUploaded = true;
        await db.SaveChangesAsync(ct);
    }

    public async Task<List<PhotoDto>> ListPhotosAsync(Guid buildingId, CancellationToken ct)
    {
        await EnsureBuildingAccessAsync(buildingId, ct);
        var photos = await db.Set<LocationPhoto>().Where(x => x.BuildingId == buildingId && x.IsUploaded)
            .OrderBy(x => x.SortOrder).ToListAsync(ct);
        return photos.Select(ToPhotoDto).ToList();
    }

    public async Task<PhotoDto> UpdatePhotoAsync(Guid photoId, UpdatePhotoDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        var photo = await db.Set<LocationPhoto>().FirstOrDefaultAsync(x => x.Id == photoId, ct) ?? throw AppException.NotFound("Photo");
        if (photo.TakenBy != user.UserId && !user.IsSchoolAdmin && user.Role < Role.ClassLeader) throw AppException.Forbidden();
        if (dto.Caption is not null) photo.Caption = dto.Caption;
        if (dto.Kind is PhotoKind kind) photo.Kind = kind;
        if (dto.HouseholdId is Guid hid && !await db.Set<Household>().AnyAsync(h => h.Id == hid && h.BuildingId == photo.BuildingId, ct))
            throw AppException.Invalid("That household is not in this building");
        if (dto.HouseholdId is not null) photo.HouseholdId = dto.HouseholdId;
        await db.SaveChangesAsync(ct);
        return ToPhotoDto(photo);
    }

    public async Task DeletePhotoAsync(Guid photoId, CancellationToken ct)
    {
        var photo = await db.Set<LocationPhoto>().FirstOrDefaultAsync(x => x.Id == photoId, ct) ?? throw AppException.NotFound("Photo");
        if (photo.TakenBy != user.UserId && !user.IsSchoolAdmin && user.Role < Role.ClassLeader) throw AppException.Forbidden();
        db.Set<LocationPhoto>().Remove(photo); // becomes a soft delete
        audit.Record("DeleteLocationPhoto", nameof(LocationPhoto), photoId);
        await db.SaveChangesAsync(ct);
    }

    public async Task ReorderPhotosAsync(Guid buildingId, List<Guid> photoIds, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureBuildingAccessAsync(buildingId, ct);
        var photos = await db.Set<LocationPhoto>().Where(x => x.BuildingId == buildingId).ToListAsync(ct);
        var order = photoIds.Select((id, index) => (id, index)).ToDictionary(x => x.id, x => x.index);
        foreach (var p in photos.Where(p => order.ContainsKey(p.Id))) p.SortOrder = order[p.Id];
        foreach (var p in photos.Where(p => !order.ContainsKey(p.Id) && order.Count > 0)) p.SortOrder = order.Count + p.SortOrder;
        await db.SaveChangesAsync(ct);
    }

    private PhotoDto ToPhotoDto(LocationPhoto x) => new(x.Id, x.BuildingId, x.HouseholdId, x.Kind, x.Caption, x.TakenAt,
        storage.DownloadUrl(x.PhotoKey, UrlTtl), x.SortOrder, x.CapturedLocation?.Y, x.CapturedLocation?.X, x.TakenBy);

    /// <summary>A teacher may use a building if any child living there is visible to them. An empty building is open to writers.</summary>
    public async Task EnsureBuildingAccessAsync(Guid buildingId, CancellationToken ct)
    {
        if (!await db.Set<Building>().AnyAsync(x => x.Id == buildingId, ct)) throw AppException.NotFound("Building");
        if (user.IsSchoolAdmin) return;
        var hasChild = await (from h in db.Set<Household>().Where(x => x.BuildingId == buildingId)
                              join c in access.Accessible() on h.Id equals c.HouseholdId
                              select c.Id).AnyAsync(ct);
        // A building with no households yet (just created by this teacher) is also usable.
        var empty = !await db.Set<Household>().AnyAsync(x => x.BuildingId == buildingId, ct);
        if (!hasChild && !empty) throw AppException.Forbidden("None of the children in this building are yours");
    }
}
