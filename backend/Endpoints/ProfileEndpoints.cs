using System.Security.Claims;
using FirebaseAdmin.Auth;
using Microsoft.EntityFrameworkCore;
using Hark.Api.Auth;
using Hark.Api.Data;
using Hark.Api.Models;
using Hark.Api.Services;

namespace Hark.Api.Endpoints;

public sealed record UpsertProfileRequest(
    string Nickname,
    DateOnly BirthDate,
    Gender Gender,
    InterestedIn InterestedIn,
    int? MinAgePreference,
    int? MaxAgePreference,
    string? Bio,
    List<string>? Interests,
    string? PreferredLanguage);

public static class ProfileEndpoints
{
    private static readonly HashSet<string> AllowedLanguages = ["tr", "en", "es", "any"];

    public static IEndpointRouteBuilder MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/profile")
            .RequireAuthorization();

        group.MapGet("/me", GetMyProfileAsync);
        group.MapPut("/me", UpsertMyProfileAsync);
        group.MapDelete("/me", DeleteMyAccountAsync);

        return app;
    }

    private static async Task<IResult> GetMyProfileAsync(
        ClaimsPrincipal user,
        AppDbContext db,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var profile = await db.UserProfiles
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.FirebaseUid == firebaseUid, ct);

        if (profile is null)
        {
            return Results.Ok(new { isProfileComplete = false });
        }

        return Results.Ok(ToResponse(profile));
    }

    private static async Task<IResult> UpsertMyProfileAsync(
        UpsertProfileRequest request,
        ClaimsPrincipal user,
        AppDbContext db,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var nickname = request.Nickname?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(nickname) || nickname.Length > 40)
        {
            return Results.BadRequest(new { error = "Nickname must be between 1 and 40 characters." });
        }

        var age = CalculateAge(request.BirthDate, DateOnly.FromDateTime(DateTime.UtcNow));
        if (age < 18)
        {
            return Results.BadRequest(new { error = "You must be at least 18 years old." });
        }

        var minAge = request.MinAgePreference ?? 18;
        var maxAge = request.MaxAgePreference ?? 99;
        if (minAge < 18 || maxAge < minAge || maxAge > 120)
        {
            return Results.BadRequest(new { error = "Age preference must be between 18 and 120 with min <= max." });
        }

        var bio = request.Bio?.Trim() ?? string.Empty;
        if (bio.Length > 200)
        {
            return Results.BadRequest(new { error = "Bio cannot exceed 200 characters." });
        }

        var language = request.PreferredLanguage?.Trim().ToLowerInvariant() ?? "en";
        if (!AllowedLanguages.Contains(language))
        {
            return Results.BadRequest(new { error = "PreferredLanguage must be 'tr', 'en', 'es', or 'any'." });
        }

        var email = user.FindFirstValue(ClaimTypes.Email) ?? string.Empty;
        var interests = (request.Interests ?? [])
            .Select(i => i.Trim())
            .Where(i => !string.IsNullOrWhiteSpace(i))
            .Distinct()
            .ToList();

        var profile = await db.UserProfiles
            .FirstOrDefaultAsync(p => p.FirebaseUid == firebaseUid, ct);

        if (profile is null)
        {
            profile = new UserProfile
            {
                FirebaseUid = firebaseUid,
                Email = email,
                CreatedAt = DateTime.UtcNow,
            };
            db.UserProfiles.Add(profile);
        }
        else if (!string.IsNullOrWhiteSpace(email))
        {
            profile.Email = email;
        }

        profile.Nickname = nickname;
        profile.BirthDate = request.BirthDate;
        profile.Gender = request.Gender;
        profile.InterestedIn = request.InterestedIn;
        profile.MinAgePreference = minAge;
        profile.MaxAgePreference = maxAge;
        profile.Bio = bio;
        profile.Interests = interests;
        profile.PreferredLanguage = language;
        profile.IsProfileComplete = true;

        await db.SaveChangesAsync(ct);

        return Results.Ok(ToResponse(profile));
    }

    private static async Task<IResult> DeleteMyAccountAsync(
        ClaimsPrincipal user,
        AppDbContext db,
        IMatchmakingService matchmakingService,
        IDirectInviteManager directInviteManager,
        IBlockCacheService blockCache,
        IConnectionTracker connectionTracker,
        IRoomManager roomManager,
        ILoggerFactory loggerFactory,
        CancellationToken ct)
    {
        var firebaseUid = user.FindFirstValue(FirebaseAuthenticationHandler.FirebaseUidClaimType);
        if (string.IsNullOrWhiteSpace(firebaseUid))
        {
            return Results.Unauthorized();
        }

        var logger = loggerFactory.CreateLogger("ProfileEndpoints");

        // Clean up active room/queue/invites/block cache first
        var connectionId = connectionTracker.GetConnectionId(firebaseUid);
        if (!string.IsNullOrWhiteSpace(connectionId))
        {
            await roomManager.HandleUserDisconnectedAsync(connectionId);
        }

        await directInviteManager.CancelOutgoingInvitesForUserAsync(firebaseUid);
        await matchmakingService.RemoveUserFromQueueAsync(firebaseUid, ct);
        await blockCache.RemoveAllBlocksForUserAsync(firebaseUid, ct);

        // Remove database records for this user
        await db.DeviceTokens
            .Where(d => d.FirebaseUid == firebaseUid)
            .ExecuteDeleteAsync(ct);

        await db.UserBlocks
            .Where(b => b.BlockerFirebaseUid == firebaseUid || b.BlockedFirebaseUid == firebaseUid)
            .ExecuteDeleteAsync(ct);

        await db.UserProfiles
            .Where(p => p.FirebaseUid == firebaseUid)
            .ExecuteDeleteAsync(ct);

        // Delete Firebase Auth user if Firebase Admin SDK is initialized
        if (FirebaseAuth.DefaultInstance is not null)
        {
            try
            {
                await FirebaseAuth.DefaultInstance.DeleteUserAsync(firebaseUid, ct);
            }
            catch (FirebaseAuthException ex) when (ex.AuthErrorCode == AuthErrorCode.UserNotFound)
            {
                logger.LogInformation("Firebase user {FirebaseUid} already deleted.", firebaseUid);
            }
        }
        else
        {
            logger.LogWarning(
                "FirebaseAuth.DefaultInstance is null; skipped Firebase Auth deletion for {FirebaseUid}.",
                firebaseUid);
        }

        return Results.Ok(new { deleted = true });
    }

    private static int CalculateAge(DateOnly birthDate, DateOnly today)
    {
        var age = today.Year - birthDate.Year;
        if (birthDate > today.AddYears(-age))
        {
            age--;
        }
        return age;
    }

    private static object ToResponse(UserProfile profile) => new
    {
        id = profile.Id,
        firebaseUid = profile.FirebaseUid,
        email = profile.Email,
        nickname = profile.Nickname,
        birthDate = profile.BirthDate,
        gender = profile.Gender.ToString(),
        interestedIn = profile.InterestedIn.ToString(),
        minAgePreference = profile.MinAgePreference,
        maxAgePreference = profile.MaxAgePreference,
        bio = profile.Bio,
        interests = profile.Interests,
        preferredLanguage = profile.PreferredLanguage,
        isProfileComplete = profile.IsProfileComplete,
        createdAt = profile.CreatedAt,
    };
}
