using Microsoft.Extensions.Options;
using Hark.Api.Options;
using Hark.Api.Services;

namespace Hark.Api.Workers;

public sealed class MatchmakingWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(1);

    private readonly IMatchmakingService _matchmakingService;
    private readonly IPendingMatchManager _pendingMatchManager;
    private readonly MatchSettingsOptions _matchSettings;
    private readonly ILogger<MatchmakingWorker> _logger;

    public MatchmakingWorker(
        IMatchmakingService matchmakingService,
        IPendingMatchManager pendingMatchManager,
        IOptions<MatchSettingsOptions> matchSettings,
        ILogger<MatchmakingWorker> logger)
    {
        _matchmakingService = matchmakingService;
        _pendingMatchManager = pendingMatchManager;
        _matchSettings = matchSettings.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(PollInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await ProcessQueueAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error occurred during matchmaking tick.");
            }
        }
    }

    private async Task ProcessQueueAsync(CancellationToken stoppingToken)
    {
        while (await _matchmakingService.FindMatchAsync(stoppingToken) is { } pair)
        {
            var roomId = $"hark-{Guid.NewGuid():N}";
            var userAIsSpeaker = Random.Shared.Next(2) == 0;

            var speaker = userAIsSpeaker ? pair.UserA : pair.UserB;
            var listener = userAIsSpeaker ? pair.UserB : pair.UserA;

            await _pendingMatchManager.CreatePendingMatchAsync(
                speaker,
                listener,
                roomId,
                _matchSettings.TurnDurationSeconds,
                stoppingToken);

            _logger.LogInformation(
                "Pending match created for {SpeakerUid} ({SpeakerName}) and {ListenerUid} ({ListenerName}) in room {RoomId}.",
                speaker.FirebaseUid,
                speaker.Nickname,
                listener.FirebaseUid,
                listener.Nickname,
                roomId);
        }
    }
}
