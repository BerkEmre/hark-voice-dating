using System.Security.Claims;
using Hark.Api.Auth;
using Hark.Api.Data;
using Hark.Api.Models;
using Hark.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Hark.Api.Endpoints;

public sealed record BlockUserRequest(string TargetUserId, string? RoomId);

public sealed record ReportUserRequest(
    string TargetUserId,
    string? RoomId,
    string Reason,
    string? Details,
    bool AlsoBlock = true);

public static class ModerationEndpoints
{
    public static IEndpointRouteBuilder MapModerationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/moderation")
            .RequireAuthorization();

        group.MapPost("/block", BlockUserAsync);
        group.MapPost("/report", ReportUserAsync);
        group.MapGet("/blocks", GetBlocksAsync);

        return app;
    }

    private static async Task<IResult> BlockUserAsync(
        BlockUserRequest request,
        ClaimsPrincipal user,
        AppDbContext db,
        IBlockCacheService blockCache,
        IRoomManager roomManager,
        IConnectionTracker connectionTracker,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var targetUid = request.TargetUserId?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(targetUid) ||
            string.Equals(targetUid, firebaseUid, StringComparison.Ordinal))
        {
            return Results.BadRequest(new { error = "Invalid target user." });
        }

        await EnsureBlockSavedAsync(db, blockCache, firebaseUid, targetUid, ct);
        await EndActiveRoomIfNeededAsync(request.RoomId, firebaseUid, roomManager, connectionTracker);

        return Results.Ok(new { blocked = true });
    }

    private static async Task<IResult> ReportUserAsync(
        ReportUserRequest request,
        ClaimsPrincipal user,
        AppDbContext db,
        IBlockCacheService blockCache,
        IEmailService emailService,
        IRoomManager roomManager,
        IConnectionTracker connectionTracker,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var targetUid = request.TargetUserId?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(targetUid) ||
            string.Equals(targetUid, firebaseUid, StringComparison.Ordinal))
        {
            return Results.BadRequest(new { error = "Invalid target user." });
        }

        var reason = request.Reason?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(reason) || reason.Length > 100)
        {
            return Results.BadRequest(new { error = "Report reason is required." });
        }

        var details = request.Details?.Trim();
        if (details is { Length: > 1000 })
        {
            details = details[..1000];
        }

        var profiles = await db.UserProfiles
            .AsNoTracking()
            .Where(p => p.FirebaseUid == firebaseUid || p.FirebaseUid == targetUid)
            .Select(p => new { p.FirebaseUid, p.Nickname })
            .ToListAsync(ct);

        var reporterNickname = profiles.FirstOrDefault(p => p.FirebaseUid == firebaseUid)?.Nickname ?? firebaseUid;
        var reportedNickname = profiles.FirstOrDefault(p => p.FirebaseUid == targetUid)?.Nickname ?? targetUid;

        var emailSent = await emailService.SendReportEmailAsync(
            firebaseUid,
            reporterNickname,
            targetUid,
            reportedNickname,
            reason,
            details,
            request.RoomId,
            ct);

        var report = new UserReport
        {
            ReporterFirebaseUid = firebaseUid,
            ReportedFirebaseUid = targetUid,
            RoomId = string.IsNullOrWhiteSpace(request.RoomId) ? null : request.RoomId.Trim(),
            Reason = reason,
            Details = details,
            EmailSent = emailSent,
            CreatedAt = DateTime.UtcNow,
        };

        db.UserReports.Add(report);
        await db.SaveChangesAsync(ct);

        if (request.AlsoBlock)
        {
            await EnsureBlockSavedAsync(db, blockCache, firebaseUid, targetUid, ct);
            await EndActiveRoomIfNeededAsync(request.RoomId, firebaseUid, roomManager, connectionTracker);
        }

        return Results.Ok(new
        {
            reported = true,
            blocked = request.AlsoBlock,
            emailSent,
        });
    }

    private static async Task<IResult> GetBlocksAsync(
        ClaimsPrincipal user,
        AppDbContext db,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var blockedUids = await db.UserBlocks
            .AsNoTracking()
            .Where(b => b.BlockerFirebaseUid == firebaseUid)
            .OrderByDescending(b => b.CreatedAt)
            .Select(b => b.BlockedFirebaseUid)
            .ToListAsync(ct);

        return Results.Ok(new { blockedUserIds = blockedUids });
    }

    private static async Task EnsureBlockSavedAsync(
        AppDbContext db,
        IBlockCacheService blockCache,
        string blockerUid,
        string blockedUid,
        CancellationToken ct)
    {
        var exists = await db.UserBlocks
            .AsNoTracking()
            .AnyAsync(b => b.BlockerFirebaseUid == blockerUid && b.BlockedFirebaseUid == blockedUid, ct);

        if (!exists)
        {
            db.UserBlocks.Add(new UserBlock
            {
                BlockerFirebaseUid = blockerUid,
                BlockedFirebaseUid = blockedUid,
                CreatedAt = DateTime.UtcNow,
            });
            await db.SaveChangesAsync(ct);
        }

        await blockCache.AddBlockAsync(blockerUid, blockedUid, ct);
    }

    private static async Task EndActiveRoomIfNeededAsync(
        string? roomId,
        string firebaseUid,
        IRoomManager roomManager,
        IConnectionTracker connectionTracker)
    {
        if (string.IsNullOrWhiteSpace(roomId))
        {
            return;
        }

        var connectionId = connectionTracker.GetConnectionId(firebaseUid);
        if (string.IsNullOrWhiteSpace(connectionId))
        {
            return;
        }

        await roomManager.LeaveRoomAsync(roomId, connectionId);
        await roomManager.LeaveChatAsync(roomId, connectionId);
    }
}
