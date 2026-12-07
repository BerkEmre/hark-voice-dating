using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Hark.Api.Auth;
using Hark.Api.Data;
using Hark.Api.Models;
using Hark.Api.Services;

namespace Hark.Api.Hubs;

[Authorize]
public sealed class MatchHub : Hub
{
    private readonly IMatchmakingService _matchmakingService;
    private readonly IPendingMatchManager _pendingMatchManager;
    private readonly IDirectInviteManager _directInviteManager;
    private readonly IConnectionTracker _connectionTracker;
    private readonly IRoomManager _roomManager;
    private readonly AppDbContext _db;
    private readonly ILogger<MatchHub> _logger;

    public MatchHub(
        IMatchmakingService matchmakingService,
        IPendingMatchManager pendingMatchManager,
        IDirectInviteManager directInviteManager,
        IConnectionTracker connectionTracker,
        IRoomManager roomManager,
        AppDbContext db,
        ILogger<MatchHub> logger)
    {
        _matchmakingService = matchmakingService;
        _pendingMatchManager = pendingMatchManager;
        _directInviteManager = directInviteManager;
        _connectionTracker = connectionTracker;
        _roomManager = roomManager;
        _db = db;
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (!string.IsNullOrWhiteSpace(firebaseUid))
        {
            _connectionTracker.SetConnection(firebaseUid, Context.ConnectionId);

            var pending = await _pendingMatchManager.GetPendingForUserAsync(firebaseUid);
            if (pending is { } match)
            {
                await Clients.Caller.SendAsync(
                    "IncomingMatch",
                    match.RoomId,
                    match.CallUuid,
                    match.Opponent.Nickname,
                    match.Opponent.Age,
                    match.Opponent.Bio,
                    match.TimeoutSeconds);
            }
            else if (await _matchmakingService.IsUserInQueueAsync(firebaseUid))
            {
                await Clients.Caller.SendAsync("QueueJoined");
            }
        }

        await base.OnConnectedAsync();
    }

    public Task SetBackgroundState(bool isBackground)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (!string.IsNullOrWhiteSpace(firebaseUid))
        {
            _connectionTracker.SetBackground(firebaseUid, isBackground);
        }

        return Task.CompletedTask;
    }

    public async Task JoinQueue(string? nickname, string[]? interests)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            throw new HubException("Unauthorized.");
        }

        var profile = await _db.UserProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.FirebaseUid == firebaseUid, Context.ConnectionAborted);

        if (profile is null || !profile.IsProfileComplete)
        {
            throw new HubException("Please complete your profile before joining matchmaking.");
        }

        var age = CalculateAge(profile.BirthDate);

        if (age < 18)
        {
            throw new HubException("You must be at least 18 years old to join matchmaking.");
        }

        _connectionTracker.SetConnection(firebaseUid, Context.ConnectionId);

        _logger.LogInformation(
            "Authenticated user {FirebaseUid} joining queue as {Nickname} (Age: {Age}).",
            firebaseUid,
            profile.Nickname,
            age);

        await _matchmakingService.AddUserToQueueAsync(
            Context.ConnectionId,
            profile,
            age,
            nickname,
            interests,
            Context.ConnectionAborted);

        await Clients.Caller.SendAsync("QueueJoined");
        await Clients.Others.SendAsync("QueueUpdated");
    }

    public async Task LeaveQueue()
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (!string.IsNullOrWhiteSpace(firebaseUid))
        {
            await _directInviteManager.CancelOutgoingInvitesForUserAsync(firebaseUid);
            await _matchmakingService.RemoveUserFromQueueAsync(firebaseUid);
            await Clients.Others.SendAsync("QueueUpdated");
        }
    }

    public async Task<List<WaitingUserDto>> GetCompatibleWaitingUsers()
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            throw new HubException("Unauthorized.");
        }

        var profile = await _db.UserProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.FirebaseUid == firebaseUid, Context.ConnectionAborted);

        if (profile is null || !profile.IsProfileComplete)
        {
            return [];
        }

        var age = CalculateAge(profile.BirthDate);

        if (age < 18)
        {
            return [];
        }

        var queuedSelf = await _matchmakingService.GetQueuedUserAsync(firebaseUid, Context.ConnectionAborted);
        var callerInterests = queuedSelf is not null && queuedSelf.Interests.Count > 0
            ? queuedSelf.Interests
            : profile.Interests;

        return await _matchmakingService.GetCompatibleWaitingUsersAsync(
            profile,
            age,
            callerInterests,
            user =>
            {
                if (_pendingMatchManager.HasPendingMatch(user.FirebaseUid))
                {
                    return true;
                }

                if (_roomManager.IsUserInActiveRoom(user.ConnectionId))
                {
                    return true;
                }

                var activeConnId = _connectionTracker.GetConnectionId(user.FirebaseUid);
                return !string.IsNullOrWhiteSpace(activeConnId) && _roomManager.IsUserInActiveRoom(activeConnId);
            },
            Context.ConnectionAborted);
    }

    public async Task<string> SendDirectInvite(string targetUserId)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            throw new HubException("Unauthorized.");
        }

        _connectionTracker.SetConnection(firebaseUid, Context.ConnectionId);

        QueuedUser? senderFallback = null;
        var queuedSender = await _matchmakingService.GetQueuedUserAsync(firebaseUid, Context.ConnectionAborted);
        if (queuedSender is null)
        {
            var profile = await _db.UserProfiles
                .AsNoTracking()
                .FirstOrDefaultAsync(p => p.FirebaseUid == firebaseUid, Context.ConnectionAborted);

            if (profile is null || !profile.IsProfileComplete)
            {
                throw new HubException("Please complete your profile before sending an invite.");
            }

            var age = CalculateAge(profile.BirthDate);
            if (age < 18)
            {
                throw new HubException("You must be at least 18 years old to send an invite.");
            }

            senderFallback = new QueuedUser(
                ConnectionId: Context.ConnectionId,
                FirebaseUid: profile.FirebaseUid,
                Nickname: profile.Nickname,
                Age: age,
                Gender: profile.Gender,
                InterestedIn: profile.InterestedIn,
                MinAgePreference: profile.MinAgePreference,
                MaxAgePreference: profile.MaxAgePreference,
                Bio: profile.Bio ?? string.Empty,
                Interests: profile.Interests,
                PreferredLanguage: string.IsNullOrWhiteSpace(profile.PreferredLanguage)
                    ? "en"
                    : profile.PreferredLanguage.Trim().ToLowerInvariant(),
                JoinedAt: DateTimeOffset.UtcNow);
        }

        return await _directInviteManager.SendInviteAsync(
            firebaseUid,
            Context.ConnectionId,
            targetUserId,
            senderFallback);
    }

    public async Task RespondToDirectInvite(string inviteId, bool accepted)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid) || string.IsNullOrWhiteSpace(inviteId))
        {
            return;
        }

        _connectionTracker.SetConnection(firebaseUid, Context.ConnectionId);
        await _directInviteManager.RespondToInviteAsync(inviteId, firebaseUid, Context.ConnectionId, accepted);
    }

    public async Task AcceptMatch(string roomId)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid) || string.IsNullOrWhiteSpace(roomId))
        {
            return;
        }

        _connectionTracker.SetConnection(firebaseUid, Context.ConnectionId);
        await _pendingMatchManager.AcceptMatchAsync(roomId, firebaseUid, Context.ConnectionId);
    }

    public async Task DeclineMatch(string roomId)
    {
        var firebaseUid = Context.User?.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid) || string.IsNullOrWhiteSpace(roomId))
        {
            return;
        }

        await _pendingMatchManager.DeclineMatchAsync(roomId, firebaseUid);
    }

    public async Task SendReaction(string roomId, string emoji)
    {
        await _roomManager.SendReactionAsync(roomId, Context.ConnectionId, emoji);
    }

    public async Task PassTurn(string roomId)
    {
        await _roomManager.PassTurnAsync(roomId, Context.ConnectionId);
    }

    public async Task LeaveRoom(string roomId)
    {
        await _roomManager.LeaveRoomAsync(roomId, Context.ConnectionId);
    }

    public async Task SubmitDecision(string roomId, bool wantToContinue)
    {
        await _roomManager.SubmitDecisionAsync(roomId, Context.ConnectionId, wantToContinue);
    }

    public async Task SendChatMessage(string roomId, string message)
    {
        await _roomManager.SendChatMessageAsync(roomId, Context.ConnectionId, message);
    }

    public async Task LeaveChat(string roomId)
    {
        await _roomManager.LeaveChatAsync(roomId, Context.ConnectionId);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (exception is not null)
        {
            _logger.LogWarning(exception, "Client {ConnectionId} disconnected with error.", Context.ConnectionId);
        }

        _connectionTracker.RemoveConnection(Context.ConnectionId, out _);

        // Intentionally do NOT remove the user from the Redis matchmaking queue on disconnect,
        // so mobile clients can remain in the queue while backgrounded and be woken up by push.
        await _roomManager.HandleUserDisconnectedAsync(Context.ConnectionId);
        await base.OnDisconnectedAsync(exception);
    }

    private static int CalculateAge(DateOnly birthDate)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var age = today.Year - birthDate.Year;
        if (birthDate > today.AddYears(-age))
        {
            age--;
        }

        return age;
    }
}
