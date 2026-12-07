namespace Hark.Api.Models;

public sealed class UserReport
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string ReporterFirebaseUid { get; set; } = string.Empty;
    public string ReportedFirebaseUid { get; set; } = string.Empty;
    public string? RoomId { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? Details { get; set; }
    public bool EmailSent { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
