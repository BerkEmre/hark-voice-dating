namespace Hark.Api.Services;

public interface ILiveKitService
{
    string LiveKitUrl { get; }

    string GenerateToken(
        string roomId,
        string participantIdentity,
        string participantName,
        bool canPublish);

    Task UpdateParticipantPublishPermissionAsync(
        string roomId,
        string participantIdentity,
        bool canPublish);

    Task DeleteRoomAsync(string roomId);
}
