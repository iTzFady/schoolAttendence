using System.Net;
using Iftiqad.Application;
using Iftiqad.Infrastructure.Services;
using Microsoft.AspNetCore.RateLimiting;

namespace Iftiqad.Api.Endpoints;

public record DeviceRemovedBody(string? PushToken);

public static class AuthEndpoints
{
    public static void MapAuth(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth").AllowAnonymous().RequireRateLimiting("auth");
        auth.MapPost("/login", (LoginRequest r, AuthService s, CancellationToken ct) => s.LoginAsync(r, ct));
        auth.MapPost("/refresh", (RefreshRequest r, AuthService s, CancellationToken ct) => s.RefreshAsync(r, ct));
        auth.MapPost("/logout", async (RefreshRequest r, AuthService s, CancellationToken ct) =>
        { await s.LogoutAsync(r.RefreshToken, ct); return Results.NoContent(); });

        auth.MapPost("/forgot-password", async (ForgotPasswordRequest r, AuthService s, IEmailSender email, IConfiguration config,
            ILoggerFactory logs, CancellationToken ct) =>
        {
            var log = logs.CreateLogger("AuthEndpoints");
            var found = await s.ForgotPasswordAsync(r.Email ?? "", ct);
            if (found is { } f)
            {
                var template = config["App:ResetPasswordUrl"] ?? "iftiqad://reset-password?token={token}";
                var link = template.Replace("{token}", Uri.EscapeDataString(f.Token));
                var name = WebUtility.HtmlEncode(f.FullName);
                var html = $"<div dir=\"rtl\" style=\"font-family:Arial,sans-serif\"><p>مرحبًا {name}،</p>" +
                           $"<p>وصلنا طلب لإعادة تعيين كلمة المرور الخاصة بك على تطبيق الافتقاد. الرابط صالح لمدة ساعة واحدة:</p>" +
                           $"<p><a href=\"{WebUtility.HtmlEncode(link)}\">{WebUtility.HtmlEncode(link)}</a></p>" +
                           "<p>إذا لم تطلب ذلك، تجاهل هذه الرسالة.</p></div>";
                try { await email.SendAsync((r.Email ?? "").Trim().ToLowerInvariant(), "إعادة تعيين كلمة المرور - الافتقاد", html, ct); }
                catch (Exception ex) { log.LogWarning(ex, "Could not send the password reset email"); }
            }
            // Same answer whether or not the email exists, so the endpoint cannot be used to discover accounts.
            return Results.Ok(new { sent = true });
        });
        auth.MapPost("/reset-password", async (ResetPasswordRequest r, AuthService s, CancellationToken ct) =>
        { await s.ResetPasswordAsync(r.Token, r.NewPassword, ct); return Results.NoContent(); });
        auth.MapPost("/accept-invite", (AcceptInviteRequest r, AuthService s, CancellationToken ct) =>
            s.AcceptInviteAsync(r.Token, r.NewPassword, r.FullName, null, ct));

        api.MapGet("/me", (ICurrentUser user, AuthService s, CancellationToken ct) => s.MeAsync(user.UserId, ct));
        api.MapPatch("/me", (UpdateMeDto d, ICurrentUser user, AuthService s, CancellationToken ct) => s.UpdateMeAsync(user.UserId, d, ct));
        api.MapPost("/me/devices", async (DeviceDto d, ICurrentUser user, AuthService s, CancellationToken ct) =>
        {
            var id = await s.RegisterDeviceAsync(user.UserId, d, ct);
            return Results.Ok(new { id });
        });
        api.MapDelete("/me/devices/{idOrToken}", async (string idOrToken, ICurrentUser user, AuthService s, CancellationToken ct) =>
        { await s.RemoveDeviceAsync(user.UserId, idOrToken, ct); return Results.NoContent(); });
        api.MapDelete("/me/devices", async (string? pushToken, ICurrentUser user, AuthService s, CancellationToken ct) =>
        {
            if (!string.IsNullOrWhiteSpace(pushToken)) await s.RemoveDeviceAsync(user.UserId, pushToken, ct);
            return Results.NoContent();
        });
    }
}
