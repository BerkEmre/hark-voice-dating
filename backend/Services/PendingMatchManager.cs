using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using Hark.Api.Hubs;
using Hark.Api.Models;

namespace Hark.Api.Services;

public interface IPendingMatchManager
{
    Task CreatePendingMatchAsync(
        QueuedUser speaker,
        QueuedUser listener,
        string roomId,
        int turnDurationSeconds,
        CancellationToken ct = default);

    Task AcceptMatchAsync(string roomId, string firebaseUid, string connectionId);
    Task DeclineMatchAsync(string roomId, string firebaseUid);
    Task<(string RoomId, string CallUuid, QueuedUser Opponent, int TimeoutSeconds)?> GetPendingForUserAsync(string firebaseUid);
    bool HasPendingMatch(string firebaseUid);
}

public sealed class PendingMatchManager : IPendingMatchManager
{
    private const int RingTimeoutSeconds = 25;

    private sealed class PendingMatch
    {
        public required string RoomId { get; init; }
        public required string CallUuid { get; init; }
        public required QueuedUser Speaker { get; set; }
        public required QueuedUser Listener { get; set; }
        public required int TurnDurationSeconds { get; init; }
        public required DateTimeOffset ExpiresAt { get; init; }
        public bool SpeakerAccepted { get; set; }
        public bool ListenerAccepted { get; set; }
        public bool IsResolved { get; set; }
        public CancellationTokenSource TimeoutCts { get; } = new();
        public SemaphoreSlim Lock { get; } = new(1, 1);
    }

    private readonly ConcurrentDictionary<string, PendingMatch> _pendingByRoom = new();
    private readonly ConcurrentDictionary<string, string> _userPendingRoom = new();

    private readonly IConnectionTracker _connectionTracker;
    private readonly IPushNotificationService _pushService;
    private readonly IMatchmakingService _matchmakingService;
    private readonly ILiveKitService _liveKitService;
    private readonly IRoomManager _roomManager;
    private readonly IHubContext<MatchHub> _hubContext;
    private readonly ILogger<PendingMatchManager> _logger;

    public PendingMatchManager(
        IConnectionTracker connectionTracker,
        IPushNotificationService pushService,
        IMatchmakingService matchmakingService,
        ILiveKitService liveKitService,
        IRoomManager roomManager,
        IHubContext<MatchHub> hubContext,
        ILogger<PendingMatchManager> logger)
    {
        _connectionTracker = connectionTracker;
        _pushService = pushService;
        _matchmakingService = matchmakingService;
        _liveKitService = liveKitService;
        _roomManager = roomManager;
        _hubContext = hubContext;
        _logger = logger;
    }

    public async Task CreatePendingMatchAsync(
        QueuedUser speaker,
        QueuedUser listener,
        string roomId,
        int turnDurationSeconds,
        CancellationToken ct = default)
    {
        var callUuid = Guid.NewGuid().ToString();
        var expiresAt = DateTimeOffset.UtcNow.AddSeconds(RingTimeoutSeconds);

        var pending = new PendingMatch
        {
            RoomId = roomId,
            CallUuid = callUuid,
            Speaker = speaker,
            Listener = listener,
            TurnDurationSeconds = turnDurationSeconds,
            ExpiresAt = expiresAt,
        };

        _pendingByRoom[roomId] = pending;
        _userPendingRoom[speaker.FirebaseUid] = roomId;
        _userPendingRoom[listener.FirebaseUid] = roomId;

        await Task.WhenAll(
            NotifyUserIncomingMatchAsync(speaker, listener, pending, ct),
            NotifyUserIncomingMatchAsync(listener, speaker, pending, ct),
            _hubContext.Clients.All.SendAsync("QueueUpdated", ct));

        _ = MonitorTimeoutAsync(pending);
    }

    private async Task NotifyUserIncomingMatchAsync(
        QueuedUser target,
        QueuedUser opponent,
        PendingMatch pending,
        CancellationToken ct)
    {
        if (_connectionTracker.IsForegroundConnected(target.FirebaseUid, out var connId) &&
            !string.IsNullOrEmpty(connId))
        {
            await _hubContext.Clients.Client(connId).SendAsync(
                "IncomingMatch",
                pending.RoomId,
                pending.CallUuid,
                opponent.Nickname,
                opponent.Age,
                opponent.Bio,
                RingTimeoutSeconds,
                ct);
        }
        else
        {
            await _pushService.SendIncomingMatchCallAsync(
                target.FirebaseUid,
                pending.RoomId,
                pending.CallUuid,
                opponent.Nickname,
                pending.ExpiresAt,
                ct);
        }
    }

    public bool HasPendingMatch(string firebaseUid) =>
        !string.IsNullOrWhiteSpace(firebaseUid) && _userPendingRoom.ContainsKey(firebaseUid);

    public Task<(string RoomId, string CallUuid, QueuedUser Opponent, int TimeoutSeconds)?> GetPendingForUserAsync(string firebaseUid)
    {
        if (!_userPendingRoom.TryGetValue(firebaseUid, out var roomId) ||
            !_pendingByRoom.TryGetValue(roomId, out var pending) ||
            pending.IsResolved)
        {
            return Task.FromResult<(string, string, QueuedUser, int)?>(null);
        }

        var remaining = Math.Max(1, (int)Math.Ceiling((pending.ExpiresAt - DateTimeOffset.UtcNow).TotalSeconds));
        var opponent = string.Equals(pending.Speaker.FirebaseUid, firebaseUid, StringComparison.Ordinal)
            ? pending.Listener
            : pending.Speaker;

        return Task.FromResult<(string, string, QueuedUser, int)?>((pending.RoomId, pending.CallUuid, opponent, remaining));
    }

    public async Task AcceptMatchAsync(string roomId, string firebaseUid, string connectionId)
    {
        if (!_pendingByRoom.TryGetValue(roomId, out var pending))
        {
            await _hubContext.Clients.Client(connectionId).SendAsync("MatchCancelled", roomId, "expired");
            return;
        }

        QueuedUser? speaker = null;
        QueuedUser? listener = null;
        QueuedUser? opponentForWaiting = null;
        var shouldStartRoom = false;

        await pending.Lock.WaitAsync();
        try
        {
            if (pending.IsResolved)
            {
                await _hubContext.Clients.Client(connectionId).SendAsync("MatchCancelled", roomId, "expired");
                return;
            }

            if (string.Equals(pending.Speaker.FirebaseUid, firebaseUid, StringComparison.Ordinal))
            {
                pending.Speaker = pending.Speaker with { ConnectionId = connectionId };
                pending.SpeakerAccepted = true;
                opponentForWaiting = pending.Listener;
            }
            else if (string.Equals(pending.Listener.FirebaseUid, firebaseUid, StringComparison.Ordinal))
            {
                pending.Listener = pending.Listener with { ConnectionId = connectionId };
                pending.ListenerAccepted = true;
                opponentForWaiting = pending.Speaker;
            }
            else
            {
                return;
            }

            if (pending.SpeakerAccepted && pending.ListenerAccepted)
            {
                pending.IsResolved = true;
                pending.TimeoutCts.Cancel();
                shouldStartRoom = true;
                speaker = pending.Speaker;
                listener = pending.Listener;
            }
        }
        finally
        {
            pending.Lock.Release();
        }

        if (!shouldStartRoom)
        {
            if (opponentForWaiting is not null)
            {
                await _hubContext.Clients.Client(connectionId).SendAsync(
                    "MatchAcceptWaiting",
                    roomId,
                    opponentForWaiting.Nickname);
            }
            return;
        }

        CleanupPending(pending);

        if (speaker is null || listener is null)
        {
            return;
        }

        var speakerToken = _liveKitService.GenerateToken(
            roomId,
            speaker.ConnectionId,
            speaker.Nickname,
            canPublish: true);

        var listenerToken = _liveKitService.GenerateToken(
            roomId,
            listener.ConnectionId,
            listener.Nickname,
            canPublish: false);

        var turnDuration = pending.TurnDurationSeconds;
        var livekitUrl = _liveKitService.LiveKitUrl;

        await Task.WhenAll(
            _hubContext.Clients.Client(speaker.ConnectionId).SendAsync(
                "MatchFound",
                roomId,
                livekitUrl,
                speakerToken,
                "speaker",
                listener.Nickname,
                turnDuration,
                listener.Age,
                listener.Bio,
                listener.FirebaseUid),
            _hubContext.Clients.Client(listener.ConnectionId).SendAsync(
                "MatchFound",
                roomId,
                livekitUrl,
                listenerToken,
                "listener",
                speaker.Nickname,
                turnDuration,
                speaker.Age,
                speaker.Bio,
                speaker.FirebaseUid));

        _logger.LogInformation(
            "Matched {SpeakerId} ({SpeakerName}) [speaker] and {ListenerId} ({ListenerName}) [listener] in room {RoomId} after both accepted.",
            speaker.ConnectionId,
            speaker.Nickname,
            listener.ConnectionId,
            listener.Nickname,
            roomId);

        var session = new RoomSession
        {
            RoomId = roomId,
            UserA = new RoomParticipant(speaker.ConnectionId, speaker.Nickname),
            UserB = new RoomParticipant(listener.ConnectionId, listener.Nickname),
            TurnDurationSeconds = turnDuration,
            CurrentTurn = 1,
            CurrentSpeakerId = speaker.ConnectionId,
            RemainingSeconds = turnDuration,
        };

        await _roomManager.StartRoomAsync(session);
    }

    public async Task DeclineMatchAsync(string roomId, string firebaseUid)
    {
        if (!_pendingByRoom.TryGetValue(roomId, out var pending))
        {
            return;
        }

        QueuedUser? requeueUser = null;
        QueuedUser? otherUser = null;

        await pending.Lock.WaitAsync();
        try
        {
            if (pending.IsResolved)
            {
                return;
            }

            pending.IsResolved = true;
            pending.TimeoutCts.Cancel();

            var isSpeaker = string.Equals(pending.Speaker.FirebaseUid, firebaseUid, StringComparison.Ordinal);
            var isListener = string.Equals(pending.Listener.FirebaseUid, firebaseUid, StringComparison.Ordinal);
            if (!isSpeaker && !isListener)
            {
                return;
            }

            otherUser = isSpeaker ? pending.Listener : pending.Speaker;
            var otherAccepted = isSpeaker ? pending.ListenerAccepted : pending.SpeakerAccepted;
            if (otherAccepted || _connectionTracker.IsForegroundConnected(otherUser.FirebaseUid, out _))
            {
                requeueUser = otherUser;
            }
        }
        finally
        {
            pending.Lock.Release();
        }

        CleanupPending(pending);

        if (requeueUser is not null)
        {
            await _matchmakingService.RequeueUserAsync(requeueUser);
            await _hubContext.Clients.All.SendAsync("QueueUpdated");
        }

        await NotifyCancelledAsync(pending, "declined");
    }

    private async Task MonitorTimeoutAsync(PendingMatch pending)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(RingTimeoutSeconds), pending.TimeoutCts.Token);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        var requeueUsers = new List<QueuedUser>();

        await pending.Lock.WaitAsync();
        try
        {
            if (pending.IsResolved)
            {
                return;
            }

            pending.IsResolved = true;

            if (pending.SpeakerAccepted)
            {
                requeueUsers.Add(pending.Speaker);
            }
            if (pending.ListenerAccepted)
            {
                requeueUsers.Add(pending.Listener);
            }
        }
        finally
        {
            pending.Lock.Release();
        }

        CleanupPending(pending);

        foreach (var user in requeueUsers)
        {
            await _matchmakingService.RequeueUserAsync(user);
        }

        if (requeueUsers.Count > 0)
        {
            await _hubContext.Clients.All.SendAsync("QueueUpdated");
        }

        await NotifyCancelledAsync(pending, "timeout");
    }

    private async Task NotifyCancelledAsync(PendingMatch pending, string reason)
    {
        var tasks = new List<Task>();

        foreach (var user in new[] { pending.Speaker, pending.Listener })
        {
            var connId = _connectionTracker.GetConnectionId(user.FirebaseUid);
            if (!string.IsNullOrEmpty(connId))
            {
                tasks.Add(_hubContext.Clients.Client(connId).SendAsync("MatchCancelled", pending.RoomId, reason));
            }
            tasks.Add(_pushService.SendMatchCancelledAsync(user.FirebaseUid, pending.RoomId, pending.CallUuid));
        }

        await Task.WhenAll(tasks);
    }

    private void CleanupPending(PendingMatch pending)
    {
        _pendingByRoom.TryRemove(pending.RoomId, out _);
        _userPendingRoom.TryRemove(pending.Speaker.FirebaseUid, out _);
        _userPendingRoom.TryRemove(pending.Listener.FirebaseUid, out _);
    }
}
