using System.ComponentModel.DataAnnotations;

namespace Hark.Api.Models;

public sealed class DeviceToken
{
    public Guid Id { get; set; } = Guid.NewGuid();

    [Required]
    [MaxLength(128)]
    public string FirebaseUid { get; set; } = string.Empty;

    [Required]
    [MaxLength(16)]
    public string Platform { get; set; } = string.Empty;

    [MaxLength(512)]
    public string? FcmToken { get; set; }

    [MaxLength(512)]
    public string? VoipToken { get; set; }

    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
