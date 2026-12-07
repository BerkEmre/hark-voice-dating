using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using Hark.Api.Hubs;
using Hark.Api.Models;

namespace Hark.Api.Services;

public sealed class RoomManager : IRoomManager
{
    private const int VotingTimeoutSeconds = 15;

    private readonly ConcurrentDictionary<string, RoomSession> _activeRooms = new();
    private readonly ConcurrentDictionary<string, string> _userRooms = new();
    private readonly ConcurrentDictionary<string, MatchedChatSession> _chatSessions = new();
    private readonly ConcurrentDictionary<string, string> _userChats = new();

    private readonly ILiveKitService _liveKitService;
    private readonly IHubContext<MatchHub> _hubContext;
    private readonly ILogger<RoomManager> _logger;

    public RoomManager(
        ILiveKitService liveKitService,
        IHubContext<MatchHub> hubContext,
        ILogger<RoomManager> logger)
    {
        _liveKitService = liveKitService;
        _hubContext = hubContext;
        _logger = logger;
    }

    public bool IsUserInActiveRoom(string connectionId) =>
        !string.IsNullOrWhiteSpace(connectionId) &&
        (_userRooms.ContainsKey(connectionId) || _userChats.ContainsKey(connectionId));

    public Task StartRoomAsync(RoomSession session)
    {
        _activeRooms[session.RoomId] = session;
        _userRooms[session.UserA.ConnectionId] = session.RoomId;
        _userRooms[session.UserB.ConnectionId] = session.RoomId;

        _ = RunRoomLoopAsync(session);
        return Task.CompletedTask;
    }

    public async Task SendReactionAsync(string roomId, string callerConnectionId, string emoji)
    {
        if (string.IsNullOrWhiteSpace(roomId) || string.IsNullOrWhiteSpace(emoji))
        {
            return;
        }

        if (!_activeRooms.TryGetValue(roomId, out var session))
        {
            return;
        }

        string? targetSpeakerId = null;

        await session.StateLock.WaitAsync();
        try
        {
            if (session.Phase != RoomPhase.Active || !session.IsParticipant(callerConnectionId))
            {
                return;
            }

            if (string.Equals(session.CurrentSpeakerId, callerConnectionId, StringComparison.Ordinal))
            {
                return;
            }

            targetSpeakerId = session.CurrentSpeakerId;
        }
        finally
        {
            session.StateLock.Release();
        }

        if (!string.IsNullOrEmpty(targetSpeakerId))
        {
            await _hubContext.Clients.Client(targetSpeakerId).SendAsync("ReceiveReaction", emoji);
        }
    }

    public async Task PassTurnAsync(string roomId, string callerConnectionId)
    {
        if (string.IsNullOrWhiteSpace(roomId) || !_activeRooms.TryGetValue(roomId, out var session))
        {
            return;
        }

        var participants = new[] { session.UserA.ConnectionId, session.UserB.ConnectionId };

        await session.StateLock.WaitAsync();
        try
        {
            if (session.Phase != RoomPhase.Active ||
                !string.Equals(session.CurrentSpeakerId, callerConnectionId, StringComparison.Ordinal))
            {
                return;
            }

            if (session.CurrentTurn == 1)
            {
                await TransitionToTurnTwoAsync(participants, session);
            }
            else
            {
                await EnterVotingPhaseAsync(session);
            }
        }
        finally
        {
            session.StateLock.Release();
        }
    }

    public async Task LeaveRoomAsync(string roomId, string callerConnectionId)
    {
        if (string.IsNullOrWhiteSpace(roomId) || !_activeRooms.TryGetValue(roomId, out var session))
        {
            return;
        }

        await EndRoomForDepartureAsync(session, callerConnectionId, notifyCaller: true);
    }

    public async Task SubmitDecisionAsync(string roomId, string callerConnectionId, bool wantToContinue)
    {
        if (string.IsNullOrWhiteSpace(roomId) || !_activeRooms.TryGetValue(roomId, out var session))
        {
            return;
        }

        var participants = new[] { session.UserA.ConnectionId, session.UserB.ConnectionId };

        await session.StateLock.WaitAsync();
        try
        {
            if (session.Phase != RoomPhase.Voting || !session.IsParticipant(callerConnectionId))
            {
                return;
            }

            session.Decisions[callerConnectionId] = wantToContinue;

            if (!wantToContinue)
            {
                await EndSessionInternalAsync(session, participants, "declined", callerConnectionIdToNotify: null);
                return;
            }

            if (session.Decisions.Count == 2 && session.Decisions.Values.All(v => v))
            {
                await PromoteToMutualChatAsync(session);
            }
        }
        finally
        {
            session.StateLock.Release();
        }
    }

    public async Task SendChatMessageAsync(string roomId, string callerConnectionId, string message)
    {
        if (string.IsNullOrWhiteSpace(roomId) || string.IsNullOrWhiteSpace(message))
        {
            return;
        }

        if (!_chatSessions.TryGetValue(roomId, out var chat))
        {
            return;
        }

        var sender = chat.GetParticipant(callerConnectionId);
        if (sender is null)
        {
            return;
        }

        var partner = chat.GetOtherParticipant(callerConnectionId);
        await _hubContext.Clients.Client(partner.ConnectionId).SendAsync(
            "ReceiveChatMessage",
            sender.Nickname,
            message.Trim(),
            DateTimeOffset.UtcNow);
    }

    public async Task LeaveChatAsync(string roomId, string callerConnectionId)
    {
        if (string.IsNullOrWhiteSpace(roomId) || !_chatSessions.TryGetValue(roomId, out var chat))
        {
            return;
        }

        if (!chat.IsParticipant(callerConnectionId))
        {
            return;
        }

        CleanupChatTracking(chat);

        var partner = chat.GetOtherParticipant(callerConnectionId);
        await Task.WhenAll(
            _hubContext.Clients.Client(partner.ConnectionId).SendAsync("SessionEnded", "opponent_disconnected"),
            _hubContext.Clients.Client(callerConnectionId).SendAsync("SessionEnded", "left"));
    }

    public async Task HandleUserDisconnectedAsync(string connectionId)
    {
        if (_userRooms.TryGetValue(connectionId, out var roomId))
        {
            if (_activeRooms.TryGetValue(roomId, out var session))
            {
                await EndRoomForDepartureAsync(session, connectionId, notifyCaller: false);
            }
            else
            {
                _userRooms.TryRemove(connectionId, out _);
            }
        }

        if (_userChats.TryGetValue(connectionId, out var chatRoomId))
        {
            if (_chatSessions.TryGetValue(chatRoomId, out var chat))
            {
                CleanupChatTracking(chat);
                var partner = chat.GetOtherParticipant(connectionId);
                await _hubContext.Clients.Client(partner.ConnectionId).SendAsync("SessionEnded", "opponent_disconnected");
            }
            else
            {
                _userChats.TryRemove(connectionId, out _);
            }
        }
    }

    private async Task EndRoomForDepartureAsync(RoomSession session, string departingUserId, bool notifyCaller)
    {
        await session.StateLock.WaitAsync();
        try
        {
            if (session.IsEnded || !session.IsParticipant(departingUserId))
            {
                return;
            }

            var remainingUserId = session.GetOtherUserId(departingUserId);
            await EndSessionInternalAsync(
                session,
                recipientsForEndReason: [remainingUserId],
                endReason: "opponent_disconnected",
                callerConnectionIdToNotify: notifyCaller ? departingUserId : null);
        }
        finally
        {
            session.StateLock.Release();
        }
    }

    private async Task RunRoomLoopAsync(RoomSession session)
    {
        var participants = new[] { session.UserA.ConnectionId, session.UserB.ConnectionId };

        try
        {
            await BroadcastTimerTickAsync(participants, session);

            using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
            while (await timer.WaitForNextTickAsync(session.TimerCts.Token))
            {
                await session.StateLock.WaitAsync(session.TimerCts.Token);
                try
                {
                    if (session.IsEnded)
                    {
                        break;
                    }

                    session.RemainingSeconds--;

                    if (session.Phase == RoomPhase.Voting)
                    {
                        if (session.RemainingSeconds <= 0)
                        {
                            await EndSessionInternalAsync(session, participants, "vote_timeout", callerConnectionIdToNotify: null);
                            break;
                        }

                        continue;
                    }

                    if (session.RemainingSeconds > 0)
                    {
                        await BroadcastTimerTickAsync(participants, session);
                        continue;
                    }

                    if (session.CurrentTurn == 1)
                    {
                        await TransitionToTurnTwoAsync(participants, session);
                    }
                    else
                    {
                        await EnterVotingPhaseAsync(session);
                    }
                }
                finally
                {
                    session.StateLock.Release();
                }
            }
        }
        catch (OperationCanceledException) when (session.TimerCts.IsCancellationRequested)
        {
            _logger.LogInformation("Timer loop cancelled for room {RoomId}.", session.RoomId);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error in room timer loop for {RoomId}.", session.RoomId);
        }
        finally
        {
            CleanupRoomTracking(session);
            session.TimerCts.Dispose();
        }
    }

    private async Task TransitionToTurnTwoAsync(string[] participants, RoomSession session)
    {
        var previousSpeaker = session.CurrentSpeakerId;
        var newSpeaker = session.GetOtherUserId(previousSpeaker);

        session.CurrentTurn = 2;
        session.CurrentSpeakerId = newSpeaker;
        session.RemainingSeconds = session.TurnDurationSeconds;

        try
        {
            await Task.WhenAll(
                _liveKitService.UpdateParticipantPublishPermissionAsync(session.RoomId, previousSpeaker, canPublish: false),
                _liveKitService.UpdateParticipantPublishPermissionAsync(session.RoomId, newSpeaker, canPublish: true));
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed to swap LiveKit publish permissions in room {RoomId} ({Prev} -> {Next}).",
                session.RoomId,
                previousSpeaker,
                newSpeaker);
        }

        await _hubContext.Clients.Clients(participants).SendAsync(
            "TurnChanged",
            newSpeaker,
            session.TurnDurationSeconds);

        await BroadcastTimerTickAsync(participants, session);

        _logger.LogInformation(
            "Room {RoomId} transitioned to Turn 2. New speaker: {SpeakerId}.",
            session.RoomId,
            newSpeaker);
    }

    private async Task EnterVotingPhaseAsync(RoomSession session)
    {
        session.Phase = RoomPhase.Voting;
        session.RemainingSeconds = VotingTimeoutSeconds;
        session.Decisions.Clear();

        try
        {
            await Task.WhenAll(
                _liveKitService.UpdateParticipantPublishPermissionAsync(session.RoomId, session.UserA.ConnectionId, canPublish: false),
                _liveKitService.UpdateParticipantPublishPermissionAsync(session.RoomId, session.UserB.ConnectionId, canPublish: false));
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to mute participants in LiveKit when entering voting for room {RoomId}.", session.RoomId);
        }

        await Task.WhenAll(
            _hubContext.Clients.Client(session.UserA.ConnectionId).SendAsync(
                "SessionVotingStarted",
                session.RoomId,
                session.UserB.Nickname,
                VotingTimeoutSeconds),
            _hubContext.Clients.Client(session.UserB.ConnectionId).SendAsync(
                "SessionVotingStarted",
                session.RoomId,
                session.UserA.Nickname,
                VotingTimeoutSeconds));

        _logger.LogInformation("Room {RoomId} entered 15s Voting phase.", session.RoomId);
    }

    private async Task PromoteToMutualChatAsync(RoomSession session)
    {
        session.Phase = RoomPhase.Ended;
        session.TimerCts.Cancel();
        CleanupRoomTracking(session);

        var chatSession = new MatchedChatSession(session.RoomId, session.UserA, session.UserB);
        _chatSessions[session.RoomId] = chatSession;
        _userChats[session.UserA.ConnectionId] = session.RoomId;
        _userChats[session.UserB.ConnectionId] = session.RoomId;

        await Task.WhenAll(
            _hubContext.Clients.Client(session.UserA.ConnectionId).SendAsync(
                "MutualMatchSuccess",
                session.RoomId,
                session.UserB.Nickname),
            _hubContext.Clients.Client(session.UserB.ConnectionId).SendAsync(
                "MutualMatchSuccess",
                session.RoomId,
                session.UserA.Nickname));

        try
        {
            await _liveKitService.DeleteRoomAsync(session.RoomId);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to delete LiveKit room {RoomId} after mutual match.", session.RoomId);
        }

        _logger.LogInformation("Room {RoomId} promoted to MutualMatchSuccess text chat.", session.RoomId);
    }

    private async Task EndSessionInternalAsync(
        RoomSession session,
        string[] recipientsForEndReason,
        string endReason,
        string? callerConnectionIdToNotify)
    {
        session.Phase = RoomPhase.Ended;
        session.TimerCts.Cancel();
        CleanupRoomTracking(session);

        var notifyTasks = new List<Task>(2);

        if (recipientsForEndReason.Length > 0)
        {
            notifyTasks.Add(_hubContext.Clients.Clients(recipientsForEndReason).SendAsync("SessionEnded", endReason));
        }

        if (!string.IsNullOrEmpty(callerConnectionIdToNotify))
        {
            notifyTasks.Add(_hubContext.Clients.Client(callerConnectionIdToNotify).SendAsync("SessionEnded", "left"));
        }

        await Task.WhenAll(notifyTasks);

        try
        {
            await _liveKitService.DeleteRoomAsync(session.RoomId);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to delete LiveKit room {RoomId}.", session.RoomId);
        }

        _logger.LogInformation("Room {RoomId} ended ({Reason}).", session.RoomId, endReason);
    }

    private void CleanupRoomTracking(RoomSession session)
    {
        _activeRooms.TryRemove(session.RoomId, out _);
        _userRooms.TryRemove(session.UserA.ConnectionId, out _);
        _userRooms.TryRemove(session.UserB.ConnectionId, out _);
    }

    private void CleanupChatTracking(MatchedChatSession chat)
    {
        _chatSessions.TryRemove(chat.RoomId, out _);
        _userChats.TryRemove(chat.UserA.ConnectionId, out _);
        _userChats.TryRemove(chat.UserB.ConnectionId, out _);
    }

    private Task BroadcastTimerTickAsync(string[] participants, RoomSession session)
    {
        return _hubContext.Clients.Clients(participants).SendAsync(
            "TimerTick",
            session.RemainingSeconds,
            session.CurrentTurn,
            session.CurrentSpeakerId);
    }
}
