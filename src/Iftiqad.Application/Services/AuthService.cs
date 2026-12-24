using System.Security.Cryptography;
using System.Text;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record LoginRequest(string Email, string Password, string? DeviceId);
public record RefreshRequest(string RefreshToken, string? DeviceId);
public record MembershipDto(Guid SchoolId, string SchoolName, Role Role);
public record UserDto(Guid Id, string Email, string FullName, string? Phone, string PreferredLanguage, List<MembershipDto> Memberships);
public record AuthResponse(string AccessToken, string RefreshToken, int ExpiresInSeconds, UserDto User);
public record DeviceDto(string Platform, string PushToken);
public record UpdateMeDto(string FullName, string? Phone, string PreferredLanguage);
public record ForgotPasswordRequest(string Email);
public record ResetPasswordRequest(string Token, string NewPassword);
public record AcceptInviteRequest(string Token, string NewPassword, string? FullName);
public record ChangePasswordRequest(string CurrentPassword, string NewPassword);

public class AuthService(IAppDbContext db, IPasswordService passwords, ITokenService tokens)
{
    private static readonly TimeSpan AccessTtl = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan RefreshTtl = TimeSpan.FromDays(60);
    public static readonly TimeSpan ResetTtl = TimeSpan.FromHours(1);
    public static readonly TimeSpan InviteTtl = TimeSpan.FromDays(7);

    public async Task<AuthResponse> LoginAsync(LoginRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var account = await db.Set<User>().FirstOrDefaultAsync(x => x.Email == email, ct);
        if (account is null || !account.IsActive || !passwords.Verify(account.PasswordHash, req.Password))
            throw new AppException(401, "invalid_credentials", "Wrong email or password");
        account.LastLoginAt = DateTime.UtcNow;
        return await IssueAsync(account, req.DeviceId, ct);
    }

    public async Task<AuthResponse> RefreshAsync(RefreshRequest req, CancellationToken ct)
    {
        var hash = Hash(req.RefreshToken);
        var token = await db.Set<RefreshToken>().FirstOrDefaultAsync(x => x.TokenHash == hash, ct)
                    ?? throw new AppException(401, "invalid_token", "Sign in again");
        if (token.RevokedAt is not null)
        {   // a used token came back: someone may have copied it, so end every session of this user
            foreach (var t in await db.Set<RefreshToken>().Where(x => x.UserId == token.UserId && x.RevokedAt == null).ToListAsync(ct))
                t.RevokedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            throw new AppException(401, "token_reuse", "Sign in again");
        }
        if (token.ExpiresAt < DateTime.UtcNow) throw new AppException(401, "expired", "Sign in again");
        var account = await db.Set<User>().FirstAsync(x => x.Id == token.UserId, ct);
        if (!account.IsActive) throw new AppException(401, "inactive", "Account disabled");
        token.RevokedAt = DateTime.UtcNow;
        return await IssueAsync(account, req.DeviceId ?? token.DeviceId, ct);
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken ct)
    {
        var hash = Hash(refreshToken);
        var token = await db.Set<RefreshToken>().FirstOrDefaultAsync(x => x.TokenHash == hash, ct);
        if (token is not null) { token.RevokedAt ??= DateTime.UtcNow; await db.SaveChangesAsync(ct); }
    }

    /// <summary>Creates a single-use token (password reset or staff invite) and returns the raw value to send out of band.</summary>
    public async Task<string> CreateTokenAsync(Guid userId, TokenPurpose purpose, TimeSpan ttl, CancellationToken ct)
    {
        var raw = NewSecret();
        db.Set<PasswordToken>().Add(new PasswordToken
        {
            UserId = userId,
            TokenHash = Hash(raw),
            Purpose = purpose,
            ExpiresAt = DateTime.UtcNow.Add(ttl)
        });
        await db.SaveChangesAsync(ct);
        return raw;
    }

    /// <summary>Returns a reset token for an existing active user, or null. Callers must not reveal which case happened.</summary>
    public async Task<(string Token, string FullName, string PreferredLanguage)?> ForgotPasswordAsync(string email, CancellationToken ct)
    {
        var normalized = (email ?? "").Trim().ToLowerInvariant();
        if (normalized.Length == 0) return null;
        var account = await db.Set<User>().FirstOrDefaultAsync(x => x.Email == normalized && x.IsActive, ct);
        if (account is null) return null;
        var raw = await CreateTokenAsync(account.Id, TokenPurpose.PasswordReset, ResetTtl, ct);
        return (raw, account.FullName, account.PreferredLanguage);
    }

    public async Task ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken ct)
    {
        var account = await db.Set<User>().FirstOrDefaultAsync(x => x.Id == userId, ct) ?? throw AppException.NotFound("User");
        if (!passwords.Verify(account.PasswordHash, request.CurrentPassword ?? ""))
            throw AppException.Invalid("Current password is incorrect");
        EnsurePassword(request.NewPassword);
        account.PasswordHash = passwords.Hash(request.NewPassword);
        // Rotate sessions: revoke every refresh token so a stolen session cannot keep using the old credentials.
        foreach (var token in await db.Set<RefreshToken>().Where(x => x.UserId == userId && x.RevokedAt == null).ToListAsync(ct))
            token.RevokedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    public async Task ResetPasswordAsync(string token, string newPassword, CancellationToken ct)
    {
        EnsurePassword(newPassword);
        var account = await ConsumeTokenAsync(token, TokenPurpose.PasswordReset, ct);
        account.PasswordHash = passwords.Hash(newPassword);
        foreach (var t in await db.Set<RefreshToken>().Where(x => x.UserId == account.Id && x.RevokedAt == null).ToListAsync(ct))
            t.RevokedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    public async Task<AuthResponse> AcceptInviteAsync(string token, string newPassword, string? fullName, string? deviceId, CancellationToken ct)
    {
        EnsurePassword(newPassword);
        var account = await ConsumeTokenAsync(token, TokenPurpose.Invite, ct);
        account.PasswordHash = passwords.Hash(newPassword);
        if (!string.IsNullOrWhiteSpace(fullName)) account.FullName = fullName.Trim();
        await db.SaveChangesAsync(ct);
        return await IssueAsync(account, deviceId, ct);
    }

    private async Task<User> ConsumeTokenAsync(string rawToken, TokenPurpose purpose, CancellationToken ct)
    {
        var hash = Hash(rawToken ?? "");
        var token = await db.Set<PasswordToken>().FirstOrDefaultAsync(x => x.TokenHash == hash && x.Purpose == purpose, ct);
        if (token is null || token.UsedAt is not null || token.ExpiresAt < DateTime.UtcNow)
            throw new AppException(400, "invalid_token", "This link is invalid or has expired");
        token.UsedAt = DateTime.UtcNow;
        return await db.Set<User>().FirstAsync(x => x.Id == token.UserId, ct);
    }

    private static void EnsurePassword(string password)
    {
        if (string.IsNullOrEmpty(password) || password.Length < 8)
            throw new AppException(400, "weak_password", "Password must be at least 8 characters");
        if (!password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            throw new AppException(400, "weak_password", "Password must contain at least one letter and one digit");
    }

    public async Task<UserDto> MeAsync(Guid userId, CancellationToken ct) =>
        await BuildUserAsync(await db.Set<User>().FirstAsync(x => x.Id == userId, ct), ct);

    public async Task<UserDto> UpdateMeAsync(Guid userId, UpdateMeDto dto, CancellationToken ct)
    {
        var account = await db.Set<User>().FirstAsync(x => x.Id == userId, ct);
        if (string.IsNullOrWhiteSpace(dto.FullName)) throw AppException.Invalid("Name is required");
        account.FullName = dto.FullName.Trim();
        account.Phone = string.IsNullOrWhiteSpace(dto.Phone) ? null : dto.Phone.Trim();
        if (!string.IsNullOrWhiteSpace(dto.PreferredLanguage)) account.PreferredLanguage = dto.PreferredLanguage.Trim().ToLowerInvariant();
        await db.SaveChangesAsync(ct);
        return await BuildUserAsync(account, ct);
    }

    public async Task<Guid> RegisterDeviceAsync(Guid userId, DeviceDto dto, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(dto.PushToken)) throw AppException.Invalid("Push token is required");
        var token = dto.PushToken.Trim();
        var device = await db.Set<Device>().FirstOrDefaultAsync(x => x.PushToken == token, ct);
        if (device is null)
        {
            device = new Device { UserId = userId, Platform = dto.Platform ?? "", PushToken = token, LastSeenAt = DateTime.UtcNow };
            db.Set<Device>().Add(device);
        }
        else { device.UserId = userId; device.Platform = dto.Platform ?? ""; device.LastSeenAt = DateTime.UtcNow; }
        await db.SaveChangesAsync(ct);
        return device.Id;
    }

    /// <summary>Accepts either the device id or the Expo push token, so older app builds keep working.</summary>
    public async Task RemoveDeviceAsync(Guid userId, string idOrToken, CancellationToken ct)
    {
        var device = Guid.TryParse(idOrToken, out var id)
            ? await db.Set<Device>().FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId, ct)
            : await db.Set<Device>().FirstOrDefaultAsync(x => x.PushToken == idOrToken && x.UserId == userId, ct);
        if (device is not null) { db.Set<Device>().Remove(device); await db.SaveChangesAsync(ct); }
    }

    private async Task<AuthResponse> IssueAsync(User account, string? deviceId, CancellationToken ct)
    {
        var raw = NewSecret();
        db.Set<RefreshToken>().Add(new RefreshToken
        {
            UserId = account.Id,
            TokenHash = Hash(raw),
            DeviceId = deviceId,
            ExpiresAt = DateTime.UtcNow.Add(RefreshTtl)
        });
        await db.SaveChangesAsync(ct);
        return new AuthResponse(tokens.CreateAccessToken(account, AccessTtl), raw, (int)AccessTtl.TotalSeconds, await BuildUserAsync(account, ct));
    }

    private async Task<UserDto> BuildUserAsync(User account, CancellationToken ct)
    {
        var memberships = await (from m in db.Set<SchoolMembership>().Where(x => x.UserId == account.Id && x.IsActive)
                                 join s in db.Set<School>() on m.SchoolId equals s.Id
                                 where s.IsActive
                                 orderby s.Name
                                 select new MembershipDto(s.Id, s.Name, m.Role)).ToListAsync(ct);
        return new UserDto(account.Id, account.Email, account.FullName, account.Phone, account.PreferredLanguage, memberships);
    }

    private static string NewSecret() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)).Replace('+', '-').Replace('/', '_').TrimEnd('=');

    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}
