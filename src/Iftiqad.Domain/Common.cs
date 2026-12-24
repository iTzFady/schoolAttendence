namespace Iftiqad.Domain;

public abstract class BaseEntity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>Owned by one school. SchoolId is filled and filtered automatically by the DbContext.</summary>
public abstract class TenantEntity : BaseEntity
{
    public Guid SchoolId { get; set; }
    public DateTime? DeletedAt { get; set; }
    public uint RowVersion { get; set; } // Postgres xmin
}
