namespace Hark.Api.Models;

public enum RoomPhase
{
    Active = 0,
    Voting = 1,
    Ended = 2
}

public sealed record RoomParticipant(string ConnectionId, string Nickname);

public sealed class RoomSession
{
    public required string RoomId { get; init; }
    public required RoomParticipant UserA { get; init; }
    public required RoomParticipant UserB { get; init; }
    public required int TurnDurationSeconds { get; init; }

    public int CurrentTurn { get; set; } = 1;
    public string CurrentSpeakerId { get; set; } = string.Empty;
    public int RemainingSeconds { get; set; }
    public RoomPhase Phase { get; set; } = RoomPhase.Active;
    public bool IsEnded => Phase == RoomPhase.Ended;

    public Dictionary<string, bool> Decisions { get; } = new(StringComparer.Ordinal);
    public CancellationTokenSource TimerCts { get; } = new();
    public SemaphoreSlim StateLock { get; } = new(1, 1);

    public bool IsParticipant(string userId) =>
        string.Equals(UserA.ConnectionId, userId, StringComparison.Ordinal) ||
        string.Equals(UserB.ConnectionId, userId, StringComparison.Ordinal);

    public string GetOtherUserId(string userId) =>
        string.Equals(UserA.ConnectionId, userId, StringComparison.Ordinal)
            ? UserB.ConnectionId
            : UserA.ConnectionId;
}
