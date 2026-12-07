namespace Hark.Api.Models;

public sealed class UserBlock
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string BlockerFirebaseUid { get; set; } = string.Empty;
    public string BlockedFirebaseUid { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
