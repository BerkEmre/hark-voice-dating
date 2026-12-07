using Hark.Api.Models;

namespace Hark.Api.Services;

public interface IRoomManager
{
    Task StartRoomAsync(RoomSession session);

    Task SendReactionAsync(string roomId, string callerConnectionId, string emoji);

    Task PassTurnAsync(string roomId, string callerConnectionId);

    Task LeaveRoomAsync(string roomId, string callerConnectionId);

    Task SubmitDecisionAsync(string roomId, string callerConnectionId, bool wantToContinue);

    Task SendChatMessageAsync(string roomId, string callerConnectionId, string message);

    Task LeaveChatAsync(string roomId, string callerConnectionId);

    Task HandleUserDisconnectedAsync(string connectionId);

    bool IsUserInActiveRoom(string connectionId);
}
