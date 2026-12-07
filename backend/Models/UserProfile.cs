using System.ComponentModel.DataAnnotations;

namespace Hark.Api.Models;

public enum Gender
{
    Male = 0,
    Female = 1,
    NonBinary = 2
}

public enum InterestedIn
{
    Male = 0,
    Female = 1,
    Everyone = 2
}

public sealed class UserProfile
{
    public Guid Id { get; set; } = Guid.NewGuid();

    [Required]
    [MaxLength(128)]
    public string FirebaseUid { get; set; } = string.Empty;

    [MaxLength(256)]
    public string Email { get; set; } = string.Empty;

    [Required]
    [MaxLength(40)]
    public string Nickname { get; set; } = string.Empty;

    public DateOnly BirthDate { get; set; }

    public Gender Gender { get; set; }

    public InterestedIn InterestedIn { get; set; } = InterestedIn.Everyone;

    public int MinAgePreference { get; set; } = 18;

    public int MaxAgePreference { get; set; } = 99;

    [MaxLength(200)]
    public string Bio { get; set; } = string.Empty;

    public List<string> Interests { get; set; } = [];

    [Required]
    [MaxLength(5)]
    public string PreferredLanguage { get; set; } = "en";

    public bool IsProfileComplete { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
