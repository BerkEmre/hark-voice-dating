namespace Hark.Api.Models;

public sealed record MatchedChatSession(
    string RoomId,
    RoomParticipant UserA,
    RoomParticipant UserB)
{
    public bool IsParticipant(string userId) =>
        string.Equals(UserA.ConnectionId, userId, StringComparison.Ordinal) ||
        string.Equals(UserB.ConnectionId, userId, StringComparison.Ordinal);

    public RoomParticipant? GetParticipant(string userId)
    {
        if (string.Equals(UserA.ConnectionId, userId, StringComparison.Ordinal))
        {
            return UserA;
        }

        if (string.Equals(UserB.ConnectionId, userId, StringComparison.Ordinal))
        {
            return UserB;
        }

        return null;
    }

    public RoomParticipant GetOtherParticipant(string userId) =>
        string.Equals(UserA.ConnectionId, userId, StringComparison.Ordinal)
            ? UserB
            : UserA;
}
