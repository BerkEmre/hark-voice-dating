# Hark — Architecture & System Contracts

**Hark** is a real-time, turn-based voice matching application. Users enter a matchmaking queue with their nickname and interests, get paired into a 1-on-1 audio session powered by LiveKit, and take structured turns speaking and listening while exchanging live reactions.

---

## 1. Monorepo Structure

```text
/
├── ARCHITECTURE.md           # System architecture, contracts, and business rules
├── backend/                  # .NET 8 Web API (Hark.Api)
│   ├── Hubs/                 # SignalR hubs (/hubs/match)
│   ├── Workers/              # Background matchmaking & turn-timer workers
│   ├── Services/             # Redis & LiveKit integration services
│   ├── Models/               # DTOs, queue entries, and session state models
│   ├── Program.cs
│   └── appsettings.Development.json
└── web-test/                 # React + Vite + TypeScript test client
    ├── src/
    └── package.json
```

---

## 2. Technology Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Backend API & Real-Time Control** | .NET 8 Web API (`Hark.Api`) + SignalR | Matchmaking, turn state machine, timer broadcasts, reactions |
| **State & Queue Store** | Redis (`StackExchange.Redis`) | Matchmaking queue, active room/session state |
| **Real-Time Audio SFU** | LiveKit (`Livekit.Server.Sdk.Dotnet`) | WebRTC audio rooms, participant token generation, publish permission toggling |
| **Test Client** | React + Vite + TypeScript (`@microsoft/signalr`, `livekit-client`) | Lightweight two-tab browser test harness |

---

## 3. Configuration (`backend/appsettings.Development.json`)

| Key | Description | Default / Placeholder |
| :--- | :--- | :--- |
| `LiveKit:Url` | LiveKit server WebSocket/HTTP URL | `ws://localhost:7880` (placeholder) |
| `LiveKit:ApiKey` | LiveKit API key | `<LIVEKIT_API_KEY>` |
| `LiveKit:ApiSecret` | LiveKit API secret | `<LIVEKIT_API_SECRET>` |
| `Redis:ConnectionString` | Redis connection string | `localhost:6379` |
| `MatchSettings:TurnDurationSeconds` | Duration of each speaking turn in seconds | `30` |

---

## 4. Core Business Rules

### 4.1 Matchmaking
1. Users join a Redis matchmaking queue with:
   - `UserId`: SignalR `ConnectionId`
   - `Nickname`: Display name chosen by the user
   - `Interests`: `string[]` of topic tags
   - `JoinedAt`: Timestamp used to track queue wait time
2. A background worker polls the Redis queue **every 1 second** and pairs two waiting users if:
   - They share **at least one** common interest (case-insensitive match), **OR**
   - Both/either user has waited **more than 10 seconds** (`> 10s`), allowing fallback pairing for fast testing and low-traffic periods.
3. Upon pairing, both users are removed from the queue, a unique `RoomId` is generated, a LiveKit room is provisioned (or tokens are minted for it), and both clients are notified via `MatchFound`.

### 4.2 Turn-Taking Audio (LiveKit)
Each matched pair enters a unique `RoomId` with two structured turns of length `MatchSettings:TurnDurationSeconds` (default `30s`):

1. **Turn 1:**
   - **User A** is assigned `Speaker` (`canPublish: true`, `canSubscribe: true`).
   - **User B** is assigned `Listener` (`canPublish: false`, `canSubscribe: true`).
2. **Turn 2 (Role Swap):**
   - Triggered when Turn 1 timer expires **or** when the current Speaker invokes `PassTurn(roomId)`.
   - Roles swap via the LiveKit Server API (`UpdateParticipant` permissions):
     - **User B** becomes `Speaker` (`canPublish: true`).
     - **User A** becomes `Listener` (`canPublish: false`).
   - Clients receive `TurnChanged(newSpeakerUserId, turnDuration)`.
3. **Voting Phase (`15s` Blind Mutual Decision):**
   - Triggered when Turn 2 timer expires or when the Turn 2 Speaker invokes `PassTurn(roomId)`.
   - Both participants are muted via LiveKit (`UpdateParticipant` with `canPublish: false`).
   - Server emits `SessionVotingStarted(roomId, opponentNickname, timeoutSeconds: 15)` to both users.
   - Users respond with `SubmitDecision(roomId, wantToContinue)`:
     - **Either votes `false`:** Timer is cancelled, LiveKit room is deleted, and `SessionEnded("declined")` is emitted to both users (without revealing who declined).
     - **Both vote `true`:** Timer is cancelled, LiveKit voice room is deleted, a `MatchedChatSession` is created in memory, and `MutualMatchSuccess(roomId, opponentNickname)` is emitted to both users.
     - **15-second timeout expires:** LiveKit room is deleted and `SessionEnded("vote_timeout")` is emitted to both users.
4. **Post-Match Text Chat:**
   - Available after `MutualMatchSuccess` for the matched pair keyed by `roomId`.
   - Participants exchange messages via `SendChatMessage(roomId, message)` -> `ReceiveChatMessage(senderNickname, message, timestamp)` and exit via `LeaveChat(roomId)`.
5. **Early Departure:**
   - If either participant invokes `LeaveRoom(roomId)` or disconnects during an active room/voting/chat session, the room/chat is closed and the remaining participant receives `SessionEnded("opponent_disconnected")`.

---

## 5. SignalR Hub Contract (`/hubs/match`)

### 5.1 Client -> Server Methods

| Method | Parameters | Description |
| :--- | :--- | :--- |
| `JoinQueue` | `nickname: string`, `interests: string[]` | Enqueues the caller into the Redis matchmaking queue. |
| `LeaveQueue` | *(none)* | Removes the caller from the matchmaking queue. |
| `SendReaction` | `roomId: string`, `emoji: string` | Forwards an emoji reaction to the active Speaker in the room. |
| `PassTurn` | `roomId: string` | Ends the current speaker's turn early (Turn 1 -> Turn 2, or Turn 2 -> Voting). |
| `LeaveRoom` | `roomId: string` | Leaves the active match room and ends the session for both participants. |
| `SubmitDecision` | `roomId: string`, `wantToContinue: boolean` | Submits the caller's blind match vote during the 15s Voting phase. |
| `SendChatMessage` | `roomId: string`, `message: string` | Sends a text message to the matched partner in post-match chat. |
| `LeaveChat` | `roomId: string` | Leaves the post-match text chat and ends the chat session. |

### 5.2 Server -> Client Events

| Event | Payload | Description |
| :--- | :--- | :--- |
| `QueueJoined` | *(none)* | Confirms the client has been added to the matchmaking queue. |
| `MatchFound` | `roomId: string`, `livekitUrl: string`, `token: string`, `role: "speaker" \| "listener"`, `opponentNickname: string`, `turnDuration: number` | Sent to both matched users with their LiveKit connection details and initial turn role. |
| `TimerTick` | `remainingSeconds: number`, `currentTurn: number`, `speakerUserId: string` | Broadcast every second during an active turn to keep client countdowns synchronized. |
| `TurnChanged` | `newSpeakerUserId: string`, `turnDuration: number` | Sent when Turn 1 transitions to Turn 2 and LiveKit publish permissions are swapped. |
| `ReceiveReaction` | `emoji: string` | Delivers an emoji reaction sent by the opponent. |
| `SessionVotingStarted` | `roomId: string`, `opponentNickname: string`, `timeoutSeconds: number` | Notifies both users that Turn 2 ended and the 15s blind decision phase has started. |
| `MutualMatchSuccess` | `roomId: string`, `opponentNickname: string` | Sent to both users when both vote `true`, unlocking post-match text chat. |
| `ReceiveChatMessage` | `senderNickname: string`, `message: string`, `timestamp: string` | Delivers a post-match chat message from the matched partner. |
| `SessionEnded` | `reason: string` | Notifies participants that the match/voting/chat has ended (`completed`, `declined`, `vote_timeout`, `opponent_disconnected`, `left`). |
