namespace Hark.Api.Models;

public sealed record QueuedUser(
    string ConnectionId,
    string FirebaseUid,
    string Nickname,
    int Age,
    Gender Gender,
    InterestedIn InterestedIn,
    int MinAgePreference,
    int MaxAgePreference,
    string Bio,
    List<string> Interests,
    string PreferredLanguage,
    DateTimeOffset JoinedAt);
