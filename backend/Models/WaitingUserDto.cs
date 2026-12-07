namespace Hark.Api.Models;

public sealed record WaitingUserDto(
    string UserId,
    string Nickname,
    int Age,
    string Bio,
    List<string> Interests,
    int SharedInterestsCount);
