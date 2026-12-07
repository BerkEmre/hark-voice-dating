using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Hark.Api.Auth;
using Hark.Api.Data;
using Hark.Api.Models;

namespace Hark.Api.Endpoints;

public sealed record UpsertDeviceTokenRequest(
    string Platform,
    string? FcmToken,
    string? VoipToken);

public static class DeviceEndpoints
{
    private static readonly HashSet<string> AllowedPlatforms = ["ios", "android"];

    public static IEndpointRouteBuilder MapDeviceEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/devices")
            .RequireAuthorization();

        group.MapPut("/token", UpsertTokenAsync);
        group.MapDelete("/token", DeleteTokenAsync);

        return app;
    }

    private static async Task<IResult> UpsertTokenAsync(
        UpsertDeviceTokenRequest request,
        ClaimsPrincipal user,
        AppDbContext db,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var platform = request.Platform?.Trim().ToLowerInvariant() ?? string.Empty;
        if (!AllowedPlatforms.Contains(platform))
        {
            return Results.BadRequest(new { error = "Platform must be 'ios' or 'android'." });
        }

        var fcmToken = string.IsNullOrWhiteSpace(request.FcmToken) ? null : request.FcmToken.Trim();
        var voipToken = string.IsNullOrWhiteSpace(request.VoipToken) ? null : request.VoipToken.Trim();

        if (fcmToken is null && voipToken is null)
        {
            return Results.BadRequest(new { error = "At least one of FcmToken or VoipToken must be provided." });
        }

        var existing = await db.DeviceTokens
            .FirstOrDefaultAsync(d => d.FirebaseUid == firebaseUid, ct);

        if (existing is null)
        {
            existing = new DeviceToken
            {
                FirebaseUid = firebaseUid,
                Platform = platform,
                FcmToken = fcmToken,
                VoipToken = voipToken,
                UpdatedAt = DateTime.UtcNow,
            };
            db.DeviceTokens.Add(existing);
        }
        else
        {
            existing.Platform = platform;
            if (fcmToken is not null)
            {
                existing.FcmToken = fcmToken;
            }
            if (voipToken is not null)
            {
                existing.VoipToken = voipToken;
            }
            existing.UpdatedAt = DateTime.UtcNow;
        }

        await db.SaveChangesAsync(ct);

        return Results.Ok(new
        {
            platform = existing.Platform,
            hasFcmToken = !string.IsNullOrEmpty(existing.FcmToken),
            hasVoipToken = !string.IsNullOrEmpty(existing.VoipToken),
            updatedAt = existing.UpdatedAt,
        });
    }

    private static async Task<IResult> DeleteTokenAsync(
        ClaimsPrincipal user,
        AppDbContext db,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var existing = await db.DeviceTokens
            .FirstOrDefaultAsync(d => d.FirebaseUid == firebaseUid, ct);

        if (existing is not null)
        {
            db.DeviceTokens.Remove(existing);
            await db.SaveChangesAsync(ct);
        }

        return Results.NoContent();
    }
}
