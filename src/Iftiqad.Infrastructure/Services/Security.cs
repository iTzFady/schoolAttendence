using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Iftiqad.Application;
using Iftiqad.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Iftiqad.Infrastructure.Services;

public class JwtOptions { public string Key { get; set; } = ""; public string Issuer { get; set; } = "iftiqad"; public string Audience { get; set; } = "iftiqad-app"; }

public class PasswordService : IPasswordService
{
    private readonly PasswordHasher<User> _hasher = new();
    public string Hash(string password) => _hasher.HashPassword(new User(), password);
    public bool Verify(string hash, string password) =>
        _hasher.VerifyHashedPassword(new User(), hash, password) != PasswordVerificationResult.Failed;
}

public class TokenService(IOptions<JwtOptions> options) : ITokenService
{
    public string CreateAccessToken(User user, TimeSpan ttl)
    {
        var o = options.Value;
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key));
        var claims = new[]
        {
            new Claim("sub", user.Id.ToString()), new Claim("email", user.Email),
            new Claim("name", user.FullName), new Claim("jti", Guid.NewGuid().ToString())
        };
        var token = new JwtSecurityToken(o.Issuer, o.Audience, claims, DateTime.UtcNow, DateTime.UtcNow.Add(ttl),
            new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
