using Hark.Api.Data;
using Microsoft.EntityFrameworkCore;
using StackExchange.Redis;

namespace Hark.Api.Services;

public interface IBlockCacheService
{
    Task AddBlockAsync(string blockerUid, string blockedUid, CancellationToken ct = default);
    Task RemoveAllBlocksForUserAsync(string firebaseUid, CancellationToken ct = default);
    Task<bool> AreUsersBlockedAsync(string userA, string userB, CancellationToken ct = default);
    Task<HashSet<string>> GetBlockedPeerIdsAsync(string firebaseUid, CancellationToken ct = default);
}

public sealed class BlockCacheService : IBlockCacheService
{
    private const string BlockedKeyPrefix = "hark:blocks:";
    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(30);

    private readonly IConnectionMultiplexer _redis;
    private readonly IServiceScopeFactory _scopeFactory;

    public BlockCacheService(
        IConnectionMultiplexer redis,
        IServiceScopeFactory scopeFactory)
    {
        _redis = redis;
        _scopeFactory = scopeFactory;
    }

    public async Task AddBlockAsync(string blockerUid, string blockedUid, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(blockerUid) || string.IsNullOrWhiteSpace(blockedUid))
        {
            return;
        }

        // Store bidirectional block in Redis sets for O(1) matchmaking/waiting list lookup
        var db = _redis.GetDatabase();
        var keyA = GetBlockKey(blockerUid);
        var keyB = GetBlockKey(blockedUid);

        await Task.WhenAll(
            db.SetAddAsync(keyA, blockedUid),
            db.SetAddAsync(keyB, blockerUid));
        await Task.WhenAll(
            db.KeyExpireAsync(keyA, CacheTtl),
            db.KeyExpireAsync(keyB, CacheTtl));
    }

    public async Task RemoveAllBlocksForUserAsync(string firebaseUid, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return;
        }

        var db = _redis.GetDatabase();
        var peerIds = await GetBlockedPeerIdsAsync(firebaseUid, ct);
        foreach (var peerId in peerIds)
        {
            await db.SetRemoveAsync(GetBlockKey(peerId), firebaseUid);
        }
        await db.KeyDeleteAsync(GetBlockKey(firebaseUid));
    }

    public async Task<bool> AreUsersBlockedAsync(string userA, string userB, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(userA) || string.IsNullOrWhiteSpace(userB))
        {
            return false;
        }

        if (string.Equals(userA, userB, StringComparison.Ordinal))
        {
            return false;
        }

        var peers = await GetBlockedPeerIdsAsync(userA, ct);
        return peers.Contains(userB);
    }

    public async Task<HashSet<string>> GetBlockedPeerIdsAsync(string firebaseUid, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return [];
        }

        var db = _redis.GetDatabase();
        var key = GetBlockKey(firebaseUid);

        if (await db.KeyExistsAsync(key))
        {
            var members = await db.SetMembersAsync(key);
            var set = new HashSet<string>(StringComparer.Ordinal);
            foreach (var m in members)
            {
                if (m.HasValue)
                {
                    var val = m.ToString();
                    if (!string.IsNullOrWhiteSpace(val) && val != "__empty__")
                    {
                        set.Add(val);
                    }
                }
            }
            return set;
        }

        using var scope = _scopeFactory.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var rows = await dbContext.UserBlocks
            .AsNoTracking()
            .Where(b => b.BlockerFirebaseUid == firebaseUid || b.BlockedFirebaseUid == firebaseUid)
            .Select(b => new { b.BlockerFirebaseUid, b.BlockedFirebaseUid })
            .ToListAsync(ct);

        var result = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in rows)
        {
            var peer = row.BlockerFirebaseUid == firebaseUid
                ? row.BlockedFirebaseUid
                : row.BlockerFirebaseUid;
            if (!string.IsNullOrWhiteSpace(peer))
            {
                result.Add(peer);
            }
        }

        if (result.Count > 0)
        {
            await db.SetAddAsync(key, result.Select(x => (RedisValue)x).ToArray());
        }
        else
        {
            await db.SetAddAsync(key, "__empty__");
        }
        await db.KeyExpireAsync(key, CacheTtl);

        return result;
    }

    private static string GetBlockKey(string firebaseUid) => $"{BlockedKeyPrefix}{firebaseUid}";
}
