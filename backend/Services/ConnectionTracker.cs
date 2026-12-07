using System.Collections.Concurrent;

namespace Hark.Api.Services;

public interface IConnectionTracker
{
    void SetConnection(string firebaseUid, string connectionId);
    void RemoveConnection(string connectionId, out string? firebaseUid);
    void SetBackground(string firebaseUid, bool isBackground);
    bool IsForegroundConnected(string firebaseUid, out string? connectionId);
    string? GetConnectionId(string firebaseUid);
    string? GetFirebaseUid(string connectionId);
}

public sealed class ConnectionTracker : IConnectionTracker
{
    private readonly ConcurrentDictionary<string, string> _uidToConn = new();
    private readonly ConcurrentDictionary<string, string> _connToUid = new();
    private readonly ConcurrentDictionary<string, bool> _uidBackground = new();

    public void SetConnection(string firebaseUid, string connectionId)
    {
        if (string.IsNullOrWhiteSpace(firebaseUid) || string.IsNullOrWhiteSpace(connectionId))
        {
            return;
        }

        _uidToConn[firebaseUid] = connectionId;
        _connToUid[connectionId] = firebaseUid;
        _uidBackground[firebaseUid] = false;
    }

    public void RemoveConnection(string connectionId, out string? firebaseUid)
    {
        if (_connToUid.TryRemove(connectionId, out firebaseUid))
        {
            if (_uidToConn.TryGetValue(firebaseUid, out var currentConnId) &&
                string.Equals(currentConnId, connectionId, StringComparison.Ordinal))
            {
                _uidToConn.TryRemove(firebaseUid, out _);
                _uidBackground.TryRemove(firebaseUid, out _);
            }
        }
        else
        {
            firebaseUid = null;
        }
    }

    public void SetBackground(string firebaseUid, bool isBackground)
    {
        if (!string.IsNullOrWhiteSpace(firebaseUid))
        {
            _uidBackground[firebaseUid] = isBackground;
        }
    }

    public bool IsForegroundConnected(string firebaseUid, out string? connectionId)
    {
        if (_uidToConn.TryGetValue(firebaseUid, out connectionId) &&
            !(_uidBackground.TryGetValue(firebaseUid, out var bg) && bg))
        {
            return true;
        }

        connectionId = null;
        return false;
    }

    public string? GetConnectionId(string firebaseUid) =>
        _uidToConn.TryGetValue(firebaseUid, out var connId) ? connId : null;

    public string? GetFirebaseUid(string connectionId) =>
        _connToUid.TryGetValue(connectionId, out var uid) ? uid : null;
}
