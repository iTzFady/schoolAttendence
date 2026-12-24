using Iftiqad.Application;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Infrastructure.Persistence;

/// <summary>
/// Production bootstrap: creates the first organization, school and admin from Seed__Admin* environment variables
/// only when the database has no users yet. Never creates demo children or demo passwords.
/// </summary>
public class ProductionSeeder(AppDbContext db, IPasswordService passwords)
{
    public async Task<bool> TryBootstrapAdminAsync(string email, string password, string? schoolName, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password)) return false;
        if (await db.Set<User>().AnyAsync(ct)) return false;
        if (!email.Contains('@')) throw new InvalidOperationException("Seed__AdminEmail is not a valid email");
        if (password.Length < 10 || !password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            throw new InvalidOperationException("Seed__AdminPassword must be at least 10 characters and include a letter and a digit");

        var org = new Organization { Name = string.IsNullOrWhiteSpace(schoolName) ? "Iftiqad" : schoolName!.Trim() };
        var school = new School
        {
            OrganizationId = org.Id,
            Name = string.IsNullOrWhiteSpace(schoolName) ? "Iftiqad School" : schoolName!.Trim(),
            Timezone = "Africa/Cairo",
            DefaultLanguage = "ar",
            SettingsJson = """{"radarRadiusM":800,"absenceAlert":3,"adminAlert":5}"""
        };
        var admin = new User
        {
            Email = email.Trim().ToLowerInvariant(),
            FullName = "School Admin",
            PasswordHash = passwords.Hash(password),
            PreferredLanguage = "ar"
        };
        db.AddRange(org, school, admin);
        db.Add(new SchoolMembership { UserId = admin.Id, SchoolId = school.Id, Role = Role.SchoolAdmin, SyncResetAt = DateTime.UtcNow });
        await db.SaveChangesAsync(ct);
        return true;
    }
}
