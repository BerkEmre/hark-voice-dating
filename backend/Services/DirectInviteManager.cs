using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Options;
using Hark.Api.Hubs;
using Hark.Api.Models;
using Hark.Api.Options;

namespace Hark.Api.Services;

public interface IDirectInviteManager
{
    Task<string> SendInviteAsync(
        string senderUid,
        string senderConnectionId,
        string targetUid,
        QueuedUser? senderFallback = null);
    Task RespondToInviteAsync(string inviteId, string responderUid, string responderConnectionId, bool accepted);
    Task CancelOutgoingInvitesForUserAsync(string firebaseUid);
}

public sealed class DirectInviteManager : IDirectInviteManager
{
    private const int InviteTimeoutSeconds = 15;

    private sealed class PendingDirectInvite
    {
        public required string InviteId { get; init; }
        public required QueuedUser Sender { get; set; }
        public required QueuedUser Target { get; set; }
        public bool SenderWasQueued { get; init; }
        public required DateTimeOffset ExpiresAt { get; init; }
        public bool IsResolved { get; set; }
        public CancellationTokenSource TimeoutCts { get; } = new();
        public SemaphoreSlim Lock { get; } = new(1, 1);
    }

    private readonly ConcurrentDictionary<string, PendingDirectInvite> _invitesById = new();
    private readonly ConcurrentDictionary<string, string> _outgoingInviteBySender = new();

    private readonly IMatchmakingService _matchmakingService;
    private readonly IPendingMatchManager _pendingMatchManager;
    private readonly IConnectionTracker _connectionTracker;
    private readonly ILiveKitService _liveKitService;
    private readonly IRoomManager _roomManager;
    private readonly IBlockCacheService _blockCache;
    private readonly MatchSettingsOptions _matchSettings;
    private readonly IHubContext<MatchHub> _hubContext;
    private readonly ILogger<DirectInviteManager> _logger;

    public DirectInviteManager(
        IMatchmakingService matchmakingService,
        IPendingMatchManager pendingMatchManager,
        IConnectionTracker connectionTracker,
        ILiveKitService liveKitService,
        IRoomManager roomManager,
        IBlockCacheService blockCache,
        IOptions<MatchSettingsOptions> matchSettings,
        IHubContext<MatchHub> hubContext,
        ILogger<DirectInviteManager> logger)
    {
        _matchmakingService = matchmakingService;
        _pendingMatchManager = pendingMatchManager;
        _connectionTracker = connectionTracker;
        _liveKitService = liveKitService;
        _roomManager = roomManager;
        _blockCache = blockCache;
        _matchSettings = matchSettings.Value;
        _hubContext = hubContext;
        _logger = logger;
    }

    public async Task<string> SendInviteAsync(
        string senderUid,
        string senderConnectionId,
        string targetUid,
        QueuedUser? senderFallback = null)
    {
        if (string.IsNullOrWhiteSpace(senderUid) ||
            string.IsNullOrWhiteSpace(targetUid) ||
            string.Equals(senderUid, targetUid, StringComparison.Ordinal))
        {
            throw new HubException("Invalid invite target.");
        }

        if (await _blockCache.AreUsersBlockedAsync(senderUid, targetUid))
        {
            throw new HubException("User is currently unavailable.");
        }

        var queuedSender = await _matchmakingService.GetQueuedUserAsync(senderUid);
        var sender = queuedSender ?? senderFallback;
        var target = await _matchmakingService.GetQueuedUserAsync(targetUid);
        if (sender is null || target is null)
        {
            throw new HubException("User is no longer available in the waiting list.");
        }

        if (_pendingMatchManager.HasPendingMatch(senderUid) ||
            _pendingMatchManager.HasPendingMatch(targetUid))
        {
            throw new HubException("User is currently in another match.");
        }

        var targetConnId = _connectionTracker.GetConnectionId(targetUid) ?? target.ConnectionId;
        if (string.IsNullOrWhiteSpace(targetConnId) ||
            _roomManager.IsUserInActiveRoom(senderConnectionId) ||
            _roomManager.IsUserInActiveRoom(targetConnId))
        {
            throw new HubException("User is currently unavailable.");
        }

        var locked = await _matchmakingService.TryAcquireInviteLocksAsync(
            senderUid,
            targetUid,
            TimeSpan.FromSeconds(InviteTimeoutSeconds + 2));

        if (!locked)
        {
            throw new HubException("User is currently responding to another invite.");
        }

        var inviteId = Guid.NewGuid().ToString("N");
        var updatedSender = sender with { ConnectionId = senderConnectionId };
        var updatedTarget = target with { ConnectionId = targetConnId };

        var invite = new PendingDirectInvite
        {
            InviteId = inviteId,
            Sender = updatedSender,
            Target = updatedTarget,
            SenderWasQueued = queuedSender is not null,
            ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(InviteTimeoutSeconds),
        };

        _invitesById[inviteId] = invite;
        _outgoingInviteBySender[senderUid] = inviteId;

        var senderInterestSet = new HashSet<string>(updatedSender.Interests, StringComparer.OrdinalIgnoreCase);
        var sharedInterests = updatedTarget.Interests
            .Where(senderInterestSet.Contains)
            .ToList();

        try
        {
            await _hubContext.Clients.Client(targetConnId).SendAsync(
                "ReceiveDirectInvite",
                inviteId,
                updatedSender.Nickname,
                updatedSender.Age,
                updatedSender.Bio,
                sharedInterests);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to deliver direct invite {InviteId} to {TargetUid}.", inviteId, targetUid);
            CleanupInvite(invite);
            await _matchmakingService.ReleaseInviteLocksAsync(senderUid, targetUid);
            throw new HubException("User is currently unavailable.");
        }

        _logger.LogInformation(
            "Direct invite {InviteId} sent from {SenderUid} ({SenderName}) to {TargetUid} ({TargetName}).",
            inviteId,
            senderUid,
            updatedSender.Nickname,
            targetUid,
            updatedTarget.Nickname);

        await _hubContext.Clients.All.SendAsync("QueueUpdated");
        _ = MonitorTimeoutAsync(invite);

        return inviteId;
    }

    public async Task RespondToInviteAsync(
        string inviteId,
        string responderUid,
        string responderConnectionId,
        bool accepted)
    {
        if (string.IsNullOrWhiteSpace(inviteId) || !_invitesById.TryGetValue(inviteId, out var invite))
        {
            if (accepted)
            {
                await _hubContext.Clients.Client(responderConnectionId).SendAsync("DirectInviteDeclined", inviteId);
            }
            return;
        }

        PendingDirectInvite? resolvedInvite = null;

        await invite.Lock.WaitAsync();
        try
        {
            if (invite.IsResolved ||
                !string.Equals(invite.Target.FirebaseUid, responderUid, StringComparison.Ordinal))
            {
                return;
            }

            invite.IsResolved = true;
            invite.TimeoutCts.Cancel();
            invite.Target = invite.Target with { ConnectionId = responderConnectionId };
            resolvedInvite = invite;
        }
        finally
        {
            invite.Lock.Release();
        }

        if (resolvedInvite is null)
        {
            return;
        }

        CleanupInvite(resolvedInvite);

        if (!accepted)
        {
            await _matchmakingService.ReleaseInviteLocksAsync(
                resolvedInvite.Sender.FirebaseUid,
                resolvedInvite.Target.FirebaseUid);

            await NotifyInviteDeclinedAsync(resolvedInvite);
            await _hubContext.Clients.All.SendAsync("QueueUpdated");
            return;
        }

        var dequeued = resolvedInvite.SenderWasQueued
            ? await _matchmakingService.TryDequeuePairAsync(
                resolvedInvite.Sender.FirebaseUid,
                resolvedInvite.Target.FirebaseUid)
            : await _matchmakingService.TryDequeueDirectInviteAsync(
                resolvedInvite.Sender.FirebaseUid,
                resolvedInvite.Target.FirebaseUid);

        await _matchmakingService.ReleaseInviteLocksAsync(
            resolvedInvite.Sender.FirebaseUid,
            resolvedInvite.Target.FirebaseUid);

        if (!dequeued)
        {
            await NotifyInviteDeclinedAsync(resolvedInvite);
            await _hubContext.Clients.Client(responderConnectionId).SendAsync("DirectInviteDeclined", inviteId);
            await _hubContext.Clients.All.SendAsync("QueueUpdated");
            return;
        }

        await _hubContext.Clients.All.SendAsync("QueueUpdated");

        var senderConnId = _connectionTracker.GetConnectionId(resolvedInvite.Sender.FirebaseUid)
            ?? resolvedInvite.Sender.ConnectionId;
        var targetConnId = responderConnectionId;

        var speaker = resolvedInvite.Sender with { ConnectionId = senderConnId };
        var listener = resolvedInvite.Target with { ConnectionId = targetConnId };

        var roomId = $"hark-{Guid.NewGuid():N}";
        var turnDuration = _matchSettings.TurnDurationSeconds;
        var livekitUrl = _liveKitService.LiveKitUrl;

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
            "Direct invite {InviteId} accepted: {SpeakerUid} [speaker] and {ListenerUid} [listener] matched in room {RoomId}.",
            inviteId,
            speaker.FirebaseUid,
            listener.FirebaseUid,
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

    public async Task CancelOutgoingInvitesForUserAsync(string firebaseUid)
    {
        if (string.IsNullOrWhiteSpace(firebaseUid) ||
            !_outgoingInviteBySender.TryGetValue(firebaseUid, out var inviteId) ||
            !_invitesById.TryGetValue(inviteId, out var invite))
        {
            return;
        }

        await invite.Lock.WaitAsync();
        try
        {
            if (invite.IsResolved)
            {
                return;
            }

            invite.IsResolved = true;
            invite.TimeoutCts.Cancel();
        }
        finally
        {
            invite.Lock.Release();
        }

        CleanupInvite(invite);
        await _matchmakingService.ReleaseInviteLocksAsync(invite.Sender.FirebaseUid, invite.Target.FirebaseUid);

        var targetConnId = _connectionTracker.GetConnectionId(invite.Target.FirebaseUid) ?? invite.Target.ConnectionId;
        if (!string.IsNullOrWhiteSpace(targetConnId))
        {
            await _hubContext.Clients.Client(targetConnId).SendAsync("DirectInviteDeclined", invite.InviteId);
        }
    }

    private async Task MonitorTimeoutAsync(PendingDirectInvite invite)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(InviteTimeoutSeconds), invite.TimeoutCts.Token);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        await invite.Lock.WaitAsync();
        try
        {
            if (invite.IsResolved)
            {
                return;
            }

            invite.IsResolved = true;
        }
        finally
        {
            invite.Lock.Release();
        }

        CleanupInvite(invite);
        await _matchmakingService.ReleaseInviteLocksAsync(invite.Sender.FirebaseUid, invite.Target.FirebaseUid);
        await NotifyInviteDeclinedAsync(invite);

        var targetConnId = _connectionTracker.GetConnectionId(invite.Target.FirebaseUid) ?? invite.Target.ConnectionId;
        if (!string.IsNullOrWhiteSpace(targetConnId))
        {
            await _hubContext.Clients.Client(targetConnId).SendAsync("DirectInviteDeclined", invite.InviteId);
        }

        await _hubContext.Clients.All.SendAsync("QueueUpdated");
    }

    private async Task NotifyInviteDeclinedAsync(PendingDirectInvite invite)
    {
        var senderConnId = _connectionTracker.GetConnectionId(invite.Sender.FirebaseUid) ?? invite.Sender.ConnectionId;
        if (!string.IsNullOrWhiteSpace(senderConnId))
        {
            await _hubContext.Clients.Client(senderConnId).SendAsync("DirectInviteDeclined", invite.InviteId);
        }
    }

    private void CleanupInvite(PendingDirectInvite invite)
    {
        _invitesById.TryRemove(invite.InviteId, out _);
        _outgoingInviteBySender.TryRemove(invite.Sender.FirebaseUid, out _);
    }
}
