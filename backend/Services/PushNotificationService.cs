using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FirebaseAdmin;
using FirebaseAdmin.Messaging;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Hark.Api.Data;
using Hark.Api.Options;

namespace Hark.Api.Services;

public interface IPushNotificationService
{
    Task SendIncomingMatchCallAsync(
        string firebaseUid,
        string roomId,
        string callUuid,
        string opponentNickname,
        DateTimeOffset expiresAt,
        CancellationToken ct = default);

    Task SendMatchCancelledAsync(
        string firebaseUid,
        string roomId,
        string callUuid,
        CancellationToken ct = default);
}

public sealed class PushNotificationService : IPushNotificationService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ApnsOptions _apnsOptions;
    private readonly ILogger<PushNotificationService> _logger;
    private readonly HttpClient _httpClient;

    private string? _cachedJwt;
    private DateTimeOffset _cachedJwtExpiresAt = DateTimeOffset.MinValue;
    private readonly object _jwtLock = new();

    public PushNotificationService(
        IServiceScopeFactory scopeFactory,
        IOptions<ApnsOptions> apnsOptions,
        ILogger<PushNotificationService> logger)
    {
        _scopeFactory = scopeFactory;
        _apnsOptions = apnsOptions.Value;
        _logger = logger;
        _httpClient = new HttpClient
        {
            DefaultRequestVersion = HttpVersion.Version20,
            DefaultVersionPolicy = HttpVersionPolicy.RequestVersionExact,
        };
    }

    public async Task SendIncomingMatchCallAsync(
        string firebaseUid,
        string roomId,
        string callUuid,
        string opponentNickname,
        DateTimeOffset expiresAt,
        CancellationToken ct = default)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var device = await db.DeviceTokens
            .AsNoTracking()
            .FirstOrDefaultAsync(d => d.FirebaseUid == firebaseUid, ct);

        if (device is null)
        {
            _logger.LogDebug("No device token registered for {FirebaseUid}; skipping push.", firebaseUid);
            return;
        }

        if (string.Equals(device.Platform, "ios", StringComparison.OrdinalIgnoreCase) &&
            !string.IsNullOrWhiteSpace(device.VoipToken))
        {
            await SendApnsVoipPushAsync(device.VoipToken, roomId, callUuid, opponentNickname, expiresAt, ct);
        }
        else if (string.Equals(device.Platform, "android", StringComparison.OrdinalIgnoreCase) &&
                 !string.IsNullOrWhiteSpace(device.FcmToken))
        {
            await SendFcmDataAsync(
                device.FcmToken,
                new Dictionary<string, string>
                {
                    ["type"] = "incoming_match",
                    ["roomId"] = roomId,
                    ["callUuid"] = callUuid,
                    ["opponentNickname"] = opponentNickname,
                    ["expiresAt"] = expiresAt.ToUnixTimeMilliseconds().ToString(),
                },
                ct);
        }
    }

    public async Task SendMatchCancelledAsync(
        string firebaseUid,
        string roomId,
        string callUuid,
        CancellationToken ct = default)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var device = await db.DeviceTokens
            .AsNoTracking()
            .FirstOrDefaultAsync(d => d.FirebaseUid == firebaseUid, ct);

        if (device is null)
        {
            return;
        }

        // Only send data-only cancel push to Android FCM.
        // Apple forbids sending PushKit VoIP pushes that do not report a new incoming call.
        if (string.Equals(device.Platform, "android", StringComparison.OrdinalIgnoreCase) &&
            !string.IsNullOrWhiteSpace(device.FcmToken))
        {
            await SendFcmDataAsync(
                device.FcmToken,
                new Dictionary<string, string>
                {
                    ["type"] = "cancel_match",
                    ["roomId"] = roomId,
                    ["callUuid"] = callUuid,
                },
                ct);
        }
    }

    private async Task SendFcmDataAsync(
        string fcmToken,
        Dictionary<string, string> data,
        CancellationToken ct)
    {
        if (FirebaseApp.DefaultInstance is null)
        {
            _logger.LogWarning("FirebaseApp is not initialized; cannot send FCM push.");
            return;
        }

        try
        {
            var message = new Message
            {
                Token = fcmToken,
                Data = data,
                Android = new AndroidConfig
                {
                    Priority = Priority.High,
                    TimeToLive = TimeSpan.FromSeconds(30),
                },
            };

            var messageId = await FirebaseMessaging.DefaultInstance.SendAsync(message, ct);
            _logger.LogInformation("Sent FCM data push ({Type}): {MessageId}", data["type"], messageId);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to send FCM data push.");
        }
    }

    private async Task SendApnsVoipPushAsync(
        string voipToken,
        string roomId,
        string callUuid,
        string opponentNickname,
        DateTimeOffset expiresAt,
        CancellationToken ct)
    {
        var jwt = GetOrCreateApnsJwt();
        if (jwt is null)
        {
            _logger.LogWarning("APNs VoIP credentials are not configured; cannot send iOS VoIP push.");
            return;
        }

        var host = _apnsOptions.UseSandbox
            ? "api.sandbox.push.apple.com"
            : "api.push.apple.com";

        var url = $"https://{host}/3/device/{voipToken}";
        var payload = JsonSerializer.Serialize(new
        {
            type = "incoming_match",
            roomId,
            callUuid,
            opponentNickname,
            expiresAt = expiresAt.ToUnixTimeMilliseconds(),
        });

        using var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Version = HttpVersion.Version20,
            VersionPolicy = HttpVersionPolicy.RequestVersionExact,
            Content = new StringContent(payload, Encoding.UTF8, "application/json"),
        };

        request.Headers.Authorization = new AuthenticationHeaderValue("bearer", jwt);
        request.Headers.TryAddWithoutValidation("apns-push-type", "voip");
        request.Headers.TryAddWithoutValidation("apns-topic", $"{_apnsOptions.BundleId}.voip");
        request.Headers.TryAddWithoutValidation("apns-priority", "10");
        request.Headers.TryAddWithoutValidation("apns-expiration", "0");

        try
        {
            using var response = await _httpClient.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync(ct);
                _logger.LogWarning("APNs VoIP push failed ({StatusCode}): {Body}", response.StatusCode, body);
            }
            else
            {
                _logger.LogInformation("Sent APNs VoIP push for room {RoomId}.", roomId);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Exception while sending APNs VoIP push.");
        }
    }

    private string? GetOrCreateApnsJwt()
    {
        if (string.IsNullOrWhiteSpace(_apnsOptions.TeamId) ||
            string.IsNullOrWhiteSpace(_apnsOptions.KeyId))
        {
            return null;
        }

        var pem = _apnsOptions.PrivateKeyPem;
        if (string.IsNullOrWhiteSpace(pem) &&
            !string.IsNullOrWhiteSpace(_apnsOptions.PrivateKeyPath) &&
            File.Exists(_apnsOptions.PrivateKeyPath))
        {
            pem = File.ReadAllText(_apnsOptions.PrivateKeyPath);
        }

        if (string.IsNullOrWhiteSpace(pem))
        {
            return null;
        }

        lock (_jwtLock)
        {
            var now = DateTimeOffset.UtcNow;
            if (_cachedJwt is not null && now < _cachedJwtExpiresAt)
            {
                return _cachedJwt;
            }

            var header = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(new
            {
                alg = "ES256",
                kid = _apnsOptions.KeyId,
            }));

            var claims = Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(new
            {
                iss = _apnsOptions.TeamId,
                iat = now.ToUnixTimeSeconds(),
            }));

            var unsigned = $"{header}.{claims}";
            using var ecdsa = ECDsa.Create();
            ecdsa.ImportFromPem(pem);
            var signature = ecdsa.SignData(Encoding.UTF8.GetBytes(unsigned), HashAlgorithmName.SHA256);

            _cachedJwt = $"{unsigned}.{Base64UrlEncode(signature)}";
            _cachedJwtExpiresAt = now.AddMinutes(45);
            return _cachedJwt;
        }
    }

    private static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
}
