using Hark.Api.Models;

namespace Hark.Api.Services;

public interface IMatchmakingService
{
    Task AddUserToQueueAsync(
        string connectionId,
        UserProfile profile,
        int age,
        string? nicknameOverride = null,
        IEnumerable<string>? interestsOverride = null,
        CancellationToken cancellationToken = default);

    Task RequeueUserAsync(
        QueuedUser user,
        CancellationToken cancellationToken = default);

    Task RemoveUserFromQueueAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default);

    Task<bool> IsUserInQueueAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default);

    Task<QueuedUser?> GetQueuedUserAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default);

    Task<List<WaitingUserDto>> GetCompatibleWaitingUsersAsync(
        UserProfile callerProfile,
        int callerAge,
        IReadOnlyCollection<string> callerInterests,
        Func<QueuedUser, bool> isUserBusy,
        CancellationToken cancellationToken = default);

    Task<bool> TryAcquireInviteLocksAsync(
        string userA,
        string userB,
        TimeSpan ttl,
        CancellationToken cancellationToken = default);

    Task ReleaseInviteLocksAsync(
        string userA,
        string userB,
        CancellationToken cancellationToken = default);

    Task<bool> TryDequeuePairAsync(
        string userA,
        string userB,
        CancellationToken cancellationToken = default);

    Task<bool> TryDequeueDirectInviteAsync(
        string senderUid,
        string targetUid,
        CancellationToken cancellationToken = default);

    Task<MatchedPair?> FindMatchAsync(CancellationToken cancellationToken = default);
}
