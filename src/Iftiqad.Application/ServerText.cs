using System.Net;

namespace Iftiqad.Application;

/// <summary>Server-side bilingual copy for notifications, push payloads and transactional emails.</summary>
public static class ServerText
{
    public static bool IsEnglish(string? language) =>
        !string.IsNullOrWhiteSpace(language) &&
        (language.StartsWith("en", StringComparison.OrdinalIgnoreCase) || language.Equals("english", StringComparison.OrdinalIgnoreCase));

    public static string Normalize(string? language) => IsEnglish(language) ? "en" : "ar";

    public static (string Subject, string Html) ResetPasswordEmail(string? language, string name, string link)
    {
        var safeName = WebUtility.HtmlEncode(name);
        var safeLink = WebUtility.HtmlEncode(link);
        if (IsEnglish(language))
            return ("Reset your password — Iftiqad",
                "<div dir=\"ltr\" style=\"font-family:Arial,sans-serif;line-height:1.6\">" +
                $"<p>Hello {safeName},</p>" +
                "<p>We received a request to reset the password of your Iftiqad account. This link is valid for one hour:</p>" +
                $"<p><a href=\"{safeLink}\">{safeLink}</a></p>" +
                "<p>If you did not request this, you can ignore this email.</p></div>");
        return ("إعادة تعيين كلمة المرور - الافتقاد",
            "<div dir=\"rtl\" style=\"font-family:Arial,sans-serif;line-height:1.6\">" +
            $"<p>مرحبًا {safeName}،</p>" +
            "<p>وصلنا طلب لإعادة تعيين كلمة المرور الخاصة بك على تطبيق الافتقاد. الرابط صالح لمدة ساعة واحدة:</p>" +
            $"<p><a href=\"{safeLink}\">{safeLink}</a></p>" +
            "<p>إذا لم تطلب ذلك، تجاهل هذه الرسالة.</p></div>");
    }

    public static (string Subject, string Html) InviteEmail(string? language, string name, string schoolName, string link, string? temporaryPassword = null)
    {
        var safeName = WebUtility.HtmlEncode(name);
        var safeSchool = WebUtility.HtmlEncode(schoolName);
        var safeLink = WebUtility.HtmlEncode(link);
        if (IsEnglish(language))
        {
            var temp = string.IsNullOrEmpty(temporaryPassword) ? "" : $"<p>Your temporary password is: <strong>{WebUtility.HtmlEncode(temporaryPassword)}</strong></p>";
            return ($"You are invited to {schoolName} — Iftiqad",
                "<div dir=\"ltr\" style=\"font-family:Arial,sans-serif;line-height:1.6\">" +
                $"<p>Hello {safeName},</p>" +
                $"<p>You have been invited to join <strong>{safeSchool}</strong> on Iftiqad. Set your password using this link (valid for 7 days):</p>" +
                $"<p><a href=\"{safeLink}\">{safeLink}</a></p>{temp}</div>");
        }
        var tempAr = string.IsNullOrEmpty(temporaryPassword) ? "" : $"<p>كلمة المرور المؤقتة: <strong>{WebUtility.HtmlEncode(temporaryPassword)}</strong></p>";
        return ($"دعوة للانضمام إلى {schoolName} - الافتقاد",
            "<div dir=\"rtl\" style=\"font-family:Arial,sans-serif;line-height:1.6\">" +
            $"<p>مرحبًا {safeName}،</p>" +
            $"<p>تمت دعوتك للانضمام إلى <strong>{safeSchool}</strong> على تطبيق الافتقاد. اختر كلمة المرور من خلال هذا الرابط (صالح لمدة 7 أيام):</p>" +
            $"<p><a href=\"{safeLink}\">{safeLink}</a></p>{tempAr}</div>");
    }

    public static (string Title, string Body) VisitNotification(string? language, string actorName, string familyLabel)
    {
        if (IsEnglish(language))
            return ("A family was visited", $"{actorName} recorded a visit for the {familyLabel} household.");
        return ("تمت زيارة أسرة", $"سجّل {actorName} زيارة لأسرة {familyLabel}.");
    }

    public static (string Title, string Body) AbsenceAlert(string? language, string childName, int count, bool admins)
    {
        if (IsEnglish(language))
            return ("Absence alert", admins
                ? $"{childName} has missed {count} sessions in a row. Please follow up."
                : $"{childName} has missed {count} sessions in a row.");
        return ("تنبيه غياب", admins
            ? $"{childName} غاب {count} مرات متتالية. يرجى المتابعة."
            : $"{childName} غاب {count} مرات متتالية");
    }
}
