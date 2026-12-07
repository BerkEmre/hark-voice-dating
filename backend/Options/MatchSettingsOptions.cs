namespace Hark.Api.Options;

public sealed class MatchSettingsOptions
{
    public const string SectionName = "MatchSettings";

    public int TurnDurationSeconds { get; set; } = 30;
}
