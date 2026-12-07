using System.Text.Json;
using Hark.Api.Models;
using StackExchange.Redis;

namespace Hark.Api.Services;

public sealed class RedisMatchmakingService : IMatchmakingService
{
    private const string QueueKey = "hark:matchmaking:queue";
    private const string InviteLockPrefix = "hark:matchmaking:invite_lock:";
    private static readonly TimeSpan FallbackWaitThreshold = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan QueueExpirationThreshold = TimeSpan.FromMinutes(20);

    // Atomically verifies both users are still queued before removing both to prevent double-matching.
    private static readonly LuaScript AtomicDequeuePairScript = LuaScript.Prepare(
        """
        if redis.call('HEXISTS', @queueKey, @userA) == 1 and redis.call('HEXISTS', @queueKey, @userB) == 1 then
            redis.call('HDEL', @queueKey, @userA, @userB)
            return 1
        end
        return 0
        """);

    private static readonly LuaScript AtomicDequeueDirectInviteScript = LuaScript.Prepare(
        """
        if redis.call('HEXISTS', @queueKey, @targetUid) == 1 then
            redis.call('HDEL', @queueKey, @targetUid, @senderUid)
            return 1
        end
        return 0
        """);

    // Atomically locks both users for a pending direct invite if neither is already locked.
    private static readonly LuaScript AtomicAcquireInviteLockScript = LuaScript.Prepare(
        """
        if redis.call('EXISTS', @lockA) == 0 and redis.call('EXISTS', @lockB) == 0 then
            redis.call('SET', @lockA, '1', 'PX', @ttlMs)
            redis.call('SET', @lockB, '1', 'PX', @ttlMs)
            return 1
        end
        return 0
        """);

    private readonly IConnectionMultiplexer _redis;
    private readonly IBlockCacheService _blockCache;
    private readonly ILogger<RedisMatchmakingService> _logger;

    public RedisMatchmakingService(
        IConnectionMultiplexer redis,
        IBlockCacheService blockCache,
        ILogger<RedisMatchmakingService> logger)
    {
        _redis = redis;
        _blockCache = blockCache;
        _logger = logger;
    }

    public async Task AddUserToQueueAsync(
        string connectionId,
        UserProfile profile,
        int age,
        string? nicknameOverride = null,
        IEnumerable<string>? interestsOverride = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var sourceInterests = interestsOverride is not null && interestsOverride.Any()
            ? interestsOverride
            : profile.Interests;

        var normalizedInterests = sourceInterests
            .Where(i => !string.IsNullOrWhiteSpace(i))
            .Select(i => i.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var nickname = string.IsNullOrWhiteSpace(nicknameOverride)
            ? profile.Nickname
            : nicknameOverride.Trim();

        var entry = new QueuedUser(
            ConnectionId: connectionId,
            FirebaseUid: profile.FirebaseUid,
            Nickname: nickname,
            Age: age,
            Gender: profile.Gender,
            InterestedIn: profile.InterestedIn,
            MinAgePreference: profile.MinAgePreference,
            MaxAgePreference: profile.MaxAgePreference,
            Bio: profile.Bio ?? string.Empty,
            Interests: normalizedInterests,
            PreferredLanguage: string.IsNullOrWhiteSpace(profile.PreferredLanguage)
                ? "en"
                : profile.PreferredLanguage.Trim().ToLowerInvariant(),
            JoinedAt: DateTimeOffset.UtcNow);

        var db = _redis.GetDatabase();
        var payload = JsonSerializer.Serialize(entry);

        await db.HashSetAsync(QueueKey, profile.FirebaseUid, payload);
        _logger.LogInformation(
            "User {FirebaseUid} ({ConnectionId}, {Nickname}, {Age}, {Gender}->{InterestedIn}, {Lang}) joined matchmaking queue.",
            profile.FirebaseUid,
            connectionId,
            entry.Nickname,
            entry.Age,
            entry.Gender,
            entry.InterestedIn,
            entry.PreferredLanguage);
    }

    public async Task RequeueUserAsync(
        QueuedUser user,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var db = _redis.GetDatabase();
        var payload = JsonSerializer.Serialize(user);
        await db.HashSetAsync(QueueKey, user.FirebaseUid, payload);
        _logger.LogInformation(
            "User {FirebaseUid} ({Nickname}) re-queued after partner declined or timed out.",
            user.FirebaseUid,
            user.Nickname);
    }

    public async Task RemoveUserFromQueueAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return;
        }

        var db = _redis.GetDatabase();
        var removed = await db.HashDeleteAsync(QueueKey, firebaseUid);

        if (removed)
        {
            _logger.LogInformation("User {FirebaseUid} removed from matchmaking queue.", firebaseUid);
        }
    }

    public async Task<bool> IsUserInQueueAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return false;
        }

        var db = _redis.GetDatabase();
        return await db.HashExistsAsync(QueueKey, firebaseUid);
    }

    public async Task<QueuedUser?> GetQueuedUserAsync(
        string firebaseUid,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return null;
        }

        var db = _redis.GetDatabase();
        var value = await db.HashGetAsync(QueueKey, firebaseUid);
        if (!value.HasValue)
        {
            return null;
        }

        try
        {
            return JsonSerializer.Deserialize<QueuedUser>(value.ToString());
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Failed to deserialize queued user for {FirebaseUid}.", firebaseUid);
            return null;
        }
    }

    public async Task<List<WaitingUserDto>> GetCompatibleWaitingUsersAsync(
        UserProfile callerProfile,
        int callerAge,
        IReadOnlyCollection<string> callerInterests,
        Func<QueuedUser, bool> isUserBusy,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var db = _redis.GetDatabase();
        var availableUsers = await LoadAvailableQueueUsersAsync(db, DateTimeOffset.UtcNow);
        if (availableUsers.Count == 0)
        {
            return [];
        }

        var normalizedCallerInterests = callerInterests
            .Where(i => !string.IsNullOrWhiteSpace(i))
            .Select(i => i.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var callerInterestSet = new HashSet<string>(normalizedCallerInterests, StringComparer.OrdinalIgnoreCase);

        var callerAsQueued = new QueuedUser(
            ConnectionId: string.Empty,
            FirebaseUid: callerProfile.FirebaseUid,
            Nickname: callerProfile.Nickname,
            Age: callerAge,
            Gender: callerProfile.Gender,
            InterestedIn: callerProfile.InterestedIn,
            MinAgePreference: callerProfile.MinAgePreference,
            MaxAgePreference: callerProfile.MaxAgePreference,
            Bio: callerProfile.Bio ?? string.Empty,
            Interests: normalizedCallerInterests,
            PreferredLanguage: string.IsNullOrWhiteSpace(callerProfile.PreferredLanguage)
                ? "en"
                : callerProfile.PreferredLanguage.Trim().ToLowerInvariant(),
            JoinedAt: DateTimeOffset.UtcNow);

        var blockedPeerIds = await _blockCache.GetBlockedPeerIdsAsync(callerProfile.FirebaseUid, cancellationToken);
        var results = new List<WaitingUserDto>();

        foreach (var candidate in availableUsers)
        {
            if (string.Equals(candidate.FirebaseUid, callerProfile.FirebaseUid, StringComparison.Ordinal))
            {
                continue;
            }

            if (blockedPeerIds.Contains(candidate.FirebaseUid))
            {
                continue;
            }

            if (isUserBusy(candidate))
            {
                continue;
            }

            if (!AreMutuallyCompatible(callerAsQueued, candidate))
            {
                continue;
            }

            var sharedCount = candidate.Interests.Count(callerInterestSet.Contains);
            results.Add(new WaitingUserDto(
                UserId: candidate.FirebaseUid,
                Nickname: candidate.Nickname,
                Age: candidate.Age,
                Bio: candidate.Bio,
                Interests: candidate.Interests,
                SharedInterestsCount: sharedCount));
        }

        return results
            .OrderByDescending(u => u.SharedInterestsCount)
            .ThenBy(u => u.Nickname, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public async Task<bool> TryAcquireInviteLocksAsync(
        string userA,
        string userB,
        TimeSpan ttl,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(userA) || string.IsNullOrWhiteSpace(userB))
        {
            return false;
        }

        var db = _redis.GetDatabase();
        var result = (int)await db.ScriptEvaluateAsync(
            AtomicAcquireInviteLockScript,
            new
            {
                lockA = (RedisKey)GetInviteLockKey(userA),
                lockB = (RedisKey)GetInviteLockKey(userB),
                ttlMs = (long)Math.Max(1000, ttl.TotalMilliseconds)
            });

        return result == 1;
    }

    public async Task ReleaseInviteLocksAsync(
        string userA,
        string userB,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var db = _redis.GetDatabase();
        var keys = new List<RedisKey>(2);
        if (!string.IsNullOrWhiteSpace(userA))
        {
            keys.Add(GetInviteLockKey(userA));
        }
        if (!string.IsNullOrWhiteSpace(userB))
        {
            keys.Add(GetInviteLockKey(userB));
        }

        if (keys.Count > 0)
        {
            await db.KeyDeleteAsync(keys.ToArray());
        }
    }

    public async Task<bool> TryDequeuePairAsync(
        string userA,
        string userB,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(userA) || string.IsNullOrWhiteSpace(userB))
        {
            return false;
        }

        var db = _redis.GetDatabase();
        var result = (int)await db.ScriptEvaluateAsync(
            AtomicDequeuePairScript,
            new
            {
                queueKey = (RedisKey)QueueKey,
                userA = (RedisValue)userA,
                userB = (RedisValue)userB
            });

        return result == 1;
    }

    public async Task<bool> TryDequeueDirectInviteAsync(
        string senderUid,
        string targetUid,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (string.IsNullOrWhiteSpace(senderUid) || string.IsNullOrWhiteSpace(targetUid))
        {
            return false;
        }

        var db = _redis.GetDatabase();
        var result = (int)await db.ScriptEvaluateAsync(
            AtomicDequeueDirectInviteScript,
            new
            {
                queueKey = (RedisKey)QueueKey,
                senderUid = (RedisValue)senderUid,
                targetUid = (RedisValue)targetUid
            });

        return result == 1;
    }

    public async Task<MatchedPair?> FindMatchAsync(CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var db = _redis.GetDatabase();
        var now = DateTimeOffset.UtcNow;
        var waitingUsers = await LoadAvailableQueueUsersAsync(db, now);

        if (waitingUsers.Count < 2)
        {
            return null;
        }

        waitingUsers.Sort((a, b) => a.JoinedAt.CompareTo(b.JoinedAt));

        // Pass 1: Prioritize compatible pairs that share at least one interest
        var interestMatch = await TryMatchPassAsync(db, waitingUsers, now, requireSharedInterest: true);
        if (interestMatch is not null)
        {
            return interestMatch;
        }

        // Pass 2: Fallback for users waiting > 15s (still strictly enforces Gender, Age, Language)
        return await TryMatchPassAsync(db, waitingUsers, now, requireSharedInterest: false);
    }

    private async Task<List<QueuedUser>> LoadAvailableQueueUsersAsync(IDatabase db, DateTimeOffset now)
    {
        var entries = await db.HashGetAllAsync(QueueKey);
        if (entries.Length == 0)
        {
            return [];
        }

        var parsedUsers = new List<QueuedUser>(entries.Length);
        foreach (var entry in entries)
        {
            if (!entry.Value.HasValue)
            {
                continue;
            }

            try
            {
                var user = JsonSerializer.Deserialize<QueuedUser>(entry.Value.ToString());
                if (user is not null && !string.IsNullOrWhiteSpace(user.FirebaseUid))
                {
                    if (now - user.JoinedAt > QueueExpirationThreshold)
                    {
                        _logger.LogInformation("Expiring stale queue entry for {FirebaseUid}.", user.FirebaseUid);
                        await db.HashDeleteAsync(QueueKey, entry.Name);
                        continue;
                    }
                    parsedUsers.Add(user);
                }
            }
            catch (JsonException ex)
            {
                _logger.LogWarning(ex, "Failed to deserialize queued user for key {Field}; removing.", entry.Name);
                await db.HashDeleteAsync(QueueKey, entry.Name);
            }
        }

        if (parsedUsers.Count == 0)
        {
            return [];
        }

        // Exclude users who currently have an active direct invite lock
        var lockKeys = parsedUsers.Select(u => (RedisKey)GetInviteLockKey(u.FirebaseUid)).ToArray();
        var lockValues = await db.StringGetAsync(lockKeys);

        var available = new List<QueuedUser>(parsedUsers.Count);
        for (var i = 0; i < parsedUsers.Count; i++)
        {
            if (!lockValues[i].HasValue)
            {
                available.Add(parsedUsers[i]);
            }
        }

        return available;
    }

    private static string GetInviteLockKey(string firebaseUid) => $"{InviteLockPrefix}{firebaseUid}";

    private async Task<MatchedPair?> TryMatchPassAsync(
        IDatabase db,
        List<QueuedUser> waitingUsers,
        DateTimeOffset now,
        bool requireSharedInterest)
    {
        for (var i = 0; i < waitingUsers.Count; i++)
        {
            var userA = waitingUsers[i];
            var userAWaitedLongEnough = (now - userA.JoinedAt) > FallbackWaitThreshold;
            var blockedByOrForA = await _blockCache.GetBlockedPeerIdsAsync(userA.FirebaseUid);

            for (var j = i + 1; j < waitingUsers.Count; j++)
            {
                var userB = waitingUsers[j];
                if (string.Equals(userA.ConnectionId, userB.ConnectionId, StringComparison.Ordinal))
                {
                    continue;
                }

                // Never match the same Firebase account with itself
                if (!string.IsNullOrWhiteSpace(userA.FirebaseUid) &&
                    string.Equals(userA.FirebaseUid, userB.FirebaseUid, StringComparison.Ordinal))
                {
                    continue;
                }

                if (blockedByOrForA.Contains(userB.FirebaseUid))
                {
                    continue;
                }

                if (!AreMutuallyCompatible(userA, userB))
                {
                    continue;
                }

                if (requireSharedInterest)
                {
                    if (!HasSharedInterest(userA.Interests, userB.Interests))
                    {
                        continue;
                    }
                }
                else
                {
                    var userBWaitedLongEnough = (now - userB.JoinedAt) > FallbackWaitThreshold;
                    if (!userAWaitedLongEnough && !userBWaitedLongEnough)
                    {
                        continue;
                    }
                }

                var result = (int)await db.ScriptEvaluateAsync(
                    AtomicDequeuePairScript,
                    new
                    {
                        queueKey = (RedisKey)QueueKey,
                        userA = (RedisValue)userA.FirebaseUid,
                        userB = (RedisValue)userB.FirebaseUid
                    });

                if (result == 1)
                {
                    return new MatchedPair(userA, userB);
                }
            }
        }

        return null;
    }

    private static bool AreMutuallyCompatible(QueuedUser userA, QueuedUser userB)
    {
        // 1. Mutual Gender Fit
        if (!MatchesInterest(userA.Gender, userB.InterestedIn) ||
            !MatchesInterest(userB.Gender, userA.InterestedIn))
        {
            return false;
        }

        // 2. Mutual Age Fit
        if (userA.Age < userB.MinAgePreference || userA.Age > userB.MaxAgePreference ||
            userB.Age < userA.MinAgePreference || userB.Age > userA.MaxAgePreference)
        {
            return false;
        }

        // 3. Language Compatibility
        if (!IsLanguageCompatible(userA.PreferredLanguage, userB.PreferredLanguage))
        {
            return false;
        }

        return true;
    }

    private static bool MatchesInterest(Gender gender, InterestedIn interestedIn) =>
        interestedIn switch
        {
            InterestedIn.Everyone => true,
            InterestedIn.Male => gender == Gender.Male,
            InterestedIn.Female => gender == Gender.Female,
            _ => false
        };

    private static bool IsLanguageCompatible(string langA, string langB)
    {
        if (string.Equals(langA, "any", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(langB, "any", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return string.Equals(langA, langB, StringComparison.OrdinalIgnoreCase);
    }

    private static bool HasSharedInterest(List<string> interestsA, List<string> interestsB)
    {
        if (interestsA.Count == 0 || interestsB.Count == 0)
        {
            return false;
        }

        var setA = new HashSet<string>(interestsA, StringComparer.OrdinalIgnoreCase);
        return interestsB.Any(setA.Contains);
    }
}
