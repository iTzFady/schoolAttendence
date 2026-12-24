using Iftiqad.Application;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MimeKit;

namespace Iftiqad.Infrastructure.Services;

public class EmailOptions
{
    /// <summary>"Log" (default, writes to the log and optionally a pickup folder), "Smtp".</summary>
    public string Mode { get; set; } = "Log";
    public string From { get; set; } = "no-reply@iftiqad.local";
    public string FromName { get; set; } = "Iftiqad";
    public string? Host { get; set; }
    public int Port { get; set; } = 587;
    public string? User { get; set; }
    public string? Password { get; set; }
    public bool UseStartTls { get; set; } = true;
    /// <summary>Log mode: when set, every outgoing email is also written here as an .eml file (handy in development).</summary>
    public string? PickupDirectory { get; set; }
}

public interface IEmailSender
{
    Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default);
}

public class LogEmailSender(ILogger<LogEmailSender> log, IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
    {
        var o = options.Value;
        log.LogInformation("Email to {To}: {Subject}\n{Body}", to, subject, htmlBody);
        if (string.IsNullOrWhiteSpace(o.PickupDirectory)) return;
        try
        {
            var dir = Path.GetFullPath(o.PickupDirectory);
            Directory.CreateDirectory(dir);
            var message = new MimeMessage();
            message.From.Add(new MailboxAddress(o.FromName, o.From));
            message.To.Add(MailboxAddress.Parse(to));
            message.Subject = subject;
            message.Body = new TextPart("html") { Text = htmlBody };
            var file = Path.Combine(dir, $"{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}.eml");
            await message.WriteToAsync(file, ct);
        }
        catch (Exception ex) { log.LogWarning(ex, "Could not write email to the pickup directory"); }
    }
}

public class SmtpEmailSender(IOptions<EmailOptions> options) : IEmailSender
{
    public async Task SendAsync(string to, string subject, string htmlBody, CancellationToken ct = default)
    {
        var o = options.Value;
        if (string.IsNullOrWhiteSpace(o.Host)) throw new InvalidOperationException("Email:Host is not configured");
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(o.FromName, o.From));
        message.To.Add(MailboxAddress.Parse(to));
        message.Subject = subject;
        message.Body = new TextPart("html") { Text = htmlBody };
        using var client = new MailKit.Net.Smtp.SmtpClient();
        await client.ConnectAsync(o.Host, o.Port, MailKit.Security.SecureSocketOptions.StartTlsWhenAvailable, ct);
        if (!string.IsNullOrEmpty(o.User)) await client.AuthenticateAsync(o.User, o.Password ?? "", ct);
        await client.SendAsync(FormatOptions.Default, new MailKit.Net.Smtp.SmtpSendRequest(message), ct);
        await client.DisconnectAsync(true, ct);
    }
}
