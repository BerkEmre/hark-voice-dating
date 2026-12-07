using System.Net;
using System.Net.Mail;
using Hark.Api.Options;
using Microsoft.Extensions.Options;

namespace Hark.Api.Services;

public interface IEmailService
{
    Task<bool> SendReportEmailAsync(
        string reporterUid,
        string reporterNickname,
        string reportedUid,
        string reportedNickname,
        string reason,
        string? details,
        string? roomId,
        CancellationToken ct = default);
}

public sealed class SmtpEmailService : IEmailService
{
    private readonly SmtpOptions _options;
    private readonly ILogger<SmtpEmailService> _logger;

    public SmtpEmailService(IOptions<SmtpOptions> options, ILogger<SmtpEmailService> logger)
    {
        _options = options.Value;
        _logger = logger;
    }

    public async Task<bool> SendReportEmailAsync(
        string reporterUid,
        string reporterNickname,
        string reportedUid,
        string reportedNickname,
        string reason,
        string? details,
        string? roomId,
        CancellationToken ct = default)
    {
        var supportEmail = string.IsNullOrWhiteSpace(_options.SupportEmail)
            ? "berkemrealtan@gmail.com"
            : _options.SupportEmail.Trim();

        if (string.IsNullOrWhiteSpace(_options.Host) ||
            string.IsNullOrWhiteSpace(_options.Username) ||
            string.IsNullOrWhiteSpace(_options.Password))
        {
            _logger.LogWarning(
                "SMTP is not configured. Report from {ReporterUid} against {ReportedUid} saved to DB without email.",
                reporterUid,
                reportedUid);
            return false;
        }

        var fromAddress = string.IsNullOrWhiteSpace(_options.FromEmail)
            ? _options.Username.Trim()
            : _options.FromEmail.Trim();

        var subject = $"[Hark Support] Kullanıcı Şikayeti: {reportedNickname} ({reason})";
        var body =
            $"Hark uygulaması üzerinden yeni bir kullanıcı şikayeti alındı.\n\n" +
            $"Tarih (UTC): {DateTime.UtcNow:yyyy-MM-dd HH:mm:ss}\n" +
            $"Şikayet Eden: {reporterNickname} (UID: {reporterUid})\n" +
            $"Şikayet Edilen: {reportedNickname} (UID: {reportedUid})\n" +
            $"Sebep: {reason}\n" +
            $"Oda ID: {(string.IsNullOrWhiteSpace(roomId) ? "-" : roomId)}\n" +
            $"Açıklama:\n{(string.IsNullOrWhiteSpace(details) ? "(Açıklama girilmedi)" : details)}\n";

        try
        {
            using var client = new SmtpClient(_options.Host.Trim(), _options.Port)
            {
                EnableSsl = _options.UseSsl,
                DeliveryMethod = SmtpDeliveryMethod.Network,
                UseDefaultCredentials = false,
                Credentials = new NetworkCredential(_options.Username.Trim(), _options.Password),
                Timeout = 10000,
            };

            using var message = new MailMessage(fromAddress, supportEmail, subject, body);
            await client.SendMailAsync(message, ct);
            _logger.LogInformation(
                "Report email sent to {SupportEmail} for reported user {ReportedUid}.",
                supportEmail,
                reportedUid);
            return true;
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed to send report email to {SupportEmail} for reported user {ReportedUid}.",
                supportEmail,
                reportedUid);
            return false;
        }
    }
}
