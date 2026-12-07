using Livekit.Server.Sdk.Dotnet;
using Microsoft.Extensions.Options;
using Hark.Api.Options;

namespace Hark.Api.Services;

public sealed class LiveKitService : ILiveKitService
{
    private readonly LiveKitOptions _options;
    private readonly Lazy<RoomServiceClient> _roomServiceClient;

    public LiveKitService(IOptions<LiveKitOptions> options)
    {
        _options = options.Value;
        _roomServiceClient = new Lazy<RoomServiceClient>(CreateRoomServiceClient);
    }

    public string LiveKitUrl => _options.Url;

    public string GenerateToken(
        string roomId,
        string participantIdentity,
        string participantName,
        bool canPublish)
    {
        EnsureCredentialsConfigured();

        var token = new AccessToken(_options.ApiKey, _options.ApiSecret)
            .WithIdentity(participantIdentity)
            .WithName(participantName)
            .WithGrants(new VideoGrants
            {
                RoomJoin = true,
                Room = roomId,
                CanPublish = canPublish,
                CanSubscribe = true
            });

        return token.ToJwt();
    }

    public async Task UpdateParticipantPublishPermissionAsync(
        string roomId,
        string participantIdentity,
        bool canPublish)
    {
        var client = _roomServiceClient.Value;
        await client.UpdateParticipant(new UpdateParticipantRequest
        {
            Room = roomId,
            Identity = participantIdentity,
            Permission = new ParticipantPermission
            {
                CanSubscribe = true,
                CanPublish = canPublish
            }
        });
    }

    public async Task DeleteRoomAsync(string roomId)
    {
        var client = _roomServiceClient.Value;
        await client.DeleteRoom(new DeleteRoomRequest
        {
            Room = roomId
        });
    }

    private RoomServiceClient CreateRoomServiceClient()
    {
        EnsureCredentialsConfigured();

        if (string.IsNullOrWhiteSpace(_options.Url))
        {
            throw new InvalidOperationException("LiveKit Url must be configured.");
        }

        var httpUrl = ConvertToHttpUrl(_options.Url);
        return new RoomServiceClient(httpUrl, _options.ApiKey, _options.ApiSecret);
    }

    private void EnsureCredentialsConfigured()
    {
        if (string.IsNullOrWhiteSpace(_options.ApiKey) || string.IsNullOrWhiteSpace(_options.ApiSecret))
        {
            throw new InvalidOperationException("LiveKit ApiKey and ApiSecret must be configured.");
        }
    }

    private static string ConvertToHttpUrl(string url)
    {
        if (url.StartsWith("wss://", StringComparison.OrdinalIgnoreCase))
        {
            return "https://" + url["wss://".Length..];
        }

        if (url.StartsWith("ws://", StringComparison.OrdinalIgnoreCase))
        {
            return "http://" + url["ws://".Length..];
        }

        return url;
    }
}
