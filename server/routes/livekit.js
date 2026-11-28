import express from "express";
import { randomUUID } from "crypto";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import verifyToken from "../middleware/authMiddleware.js";
import users from "../Modals/Auth.js";

const routes = express.Router();

const getConfig = () => {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;

  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    throw new Error("LiveKit configuration is missing");
  }

  const host = LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:");

  return {
    LIVEKIT_URL,
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
    roomService: new RoomServiceClient(
      host,
      LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET
    )
  };
};

const generateToken = async (
  identity,
  roomName,
  isHost = false,
  participantName = "User",
  allowChat = true,
  allowScreenShare = true
) => {
  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = getConfig();

  const accessToken = new AccessToken(
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
    {
      identity,
      name: participantName,
      ttl: "15m"
    }
  );

  accessToken.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: isHost || allowChat,
    canPublishSources: allowScreenShare || isHost
      ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO
      ]
      : [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE
      ],
    canUpdateOwnMetadata: !isHost,
    ...(isHost ? { roomAdmin: true } : {})
  });

  return await accessToken.toJwt();
};

routes.post("/create", verifyToken, async (req, res) => {
  try {
    const { LIVEKIT_URL, roomService } = getConfig();
    const invitedUserIds = req.body.invitedUserIds ?? [];

    if (
      !Array.isArray(invitedUserIds) ||
      invitedUserIds.length > 9 ||
      invitedUserIds.some(
        id => typeof id !== "string" || !/^[0-9a-f]{24}$/i.test(id)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid invited users"
      });
    }

    const uniqueInvitedIds = [...new Set(invitedUserIds)].filter(
      id => id !== String(req.user.id)
    );

    const existingUsers = await users.find({
      _id: { $in: uniqueInvitedIds }
    }).select("_id");

    if (existingUsers.length !== uniqueInvitedIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more invited users do not exist"
      });
    }

    const user = await users.findById(req.user.id).select("name channelname");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const participantName = user.channelname || user.name || "User";
    const roomName = `yt-${randomUUID()}`;

    await roomService.createRoom({
      name: roomName,
      emptyTimeout: 600,
      departureTimeout: 30,
      maxParticipants: 10,
      metadata: JSON.stringify({
        hostId: String(req.user.id),
        invitedUserIds: uniqueInvitedIds,
        permissions: {
          allowChat: true,
          allowScreenShare: true
        },
        createdAt: new Date().toISOString()
      })
    });

    const token = await generateToken(
      req.user.id,
      roomName,
      true,
      participantName
    );

    return res.status(201).json({
      success: true,
      roomName,
      token,
      serverUrl: LIVEKIT_URL,
      role: "host"
    });
  } catch (error) {
    console.error("LiveKit room creation error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to create meeting"
    });
  }
});


routes.post("/token", verifyToken, async (req, res) => {
  try {
    const { roomName } = req.body;

    if (
      typeof roomName !== "string" ||
      !/^yt-[0-9a-f-]{36}$/i.test(roomName)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid meeting room"
      });
    }

    const { LIVEKIT_URL, roomService } = getConfig();
    const rooms = await roomService.listRooms([roomName]);

    if (!rooms.length) {
      return res.status(404).json({
        success: false,
        message: "Meeting does not exist or has expired"
      });
    }

    let metadata;

    try {
      metadata = JSON.parse(rooms[0].metadata || "{}");
    } catch {
      return res.status(403).json({
        success: false,
        message: "Meeting authorization failed"
      });
    }

    if (!metadata.hostId) {
      return res.status(403).json({
        success: false,
        message: "Meeting authorization failed"
      });
    }

    const isHost = String(metadata.hostId) === String(req.user.id);

    const invitedUserIds = Array.isArray(metadata.invitedUserIds)
      ? metadata.invitedUserIds.map(String)
      : [];

    const isInvited = invitedUserIds.includes(String(req.user.id));

    if (!isHost && !isInvited) {
      return res.status(403).json({
        success: false,
        message: "You are not invited to this meeting"
      });
    }

    if (metadata.locked && !isHost) {
      return res.status(403).json({
        success: false,
        message: "This meeting is locked by the host"
      });
    }

    const participants = await roomService.listParticipants(roomName);

    if (
      participants.some(
        (participant) => participant.identity === String(req.user.id)
      )
    ) {
      return res.status(409).json({
        success: false,
        message: "You are already connected to this meeting"
      });
    }

    if (participants.length >= 10) {
      return res.status(409).json({
        success: false,
        message: "Meeting is full"
      });
    }

    const user = await users.findById(req.user.id).select("name channelname");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const participantName = user.channelname || user.name || "User";

    const permissions = metadata.permissions || {};
    const allowChat = permissions.allowChat !== false;
    const allowScreenShare = permissions.allowScreenShare !== false;

    const token = await generateToken(
      req.user.id,
      roomName,
      isHost,
      participantName,
      allowChat,
      allowScreenShare
    );

    res.json({
      success: true,
      roomName,
      token,
      serverUrl: LIVEKIT_URL,
      role: isHost ? "host" : "participant"
    });
  } catch (error) {
    console.error("LiveKit token error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to join meeting"
    });
  }
});


routes.post("/end", verifyToken, async (req, res) => {
  try {
    const { roomName } = req.body;

    if (
      typeof roomName !== "string" ||
      !/^yt-[0-9a-f-]{36}$/i.test(roomName)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid meeting room"
      });
    }

    const { roomService } = getConfig();
    const rooms = await roomService.listRooms([roomName]);

    if (!rooms.length) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found or already ended"
      });
    }

    let metadata;

    try {
      metadata = JSON.parse(rooms[0].metadata || "{}");
    } catch {
      return res.status(403).json({
        success: false,
        message: "Meeting authorization failed"
      });
    }

    if (String(metadata.hostId) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "Only the host can end this meeting"
      });
    }

    await roomService.deleteRoom(roomName);

    return res.json({
      success: true,
      message: "Meeting ended for everyone"
    });
  } catch (error) {
    console.error("LiveKit meeting end error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to end meeting"
    });
  }
});

routes.post("/moderate", verifyToken, async (req, res) => {
  try {
    const { roomName, action, identity } = req.body;

    if (
      typeof roomName !== "string" ||
      !/^yt-[0-9a-f-]{36}$/i.test(roomName)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid meeting room"
      });
    }

    const allowedActions = [
      "mute",
      "unmute",
      "remove",
      "lock",
      "unlock",
      "promote",
      "demote"
    ];

    if (!allowedActions.includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid moderation action"
      });
    }

    const { roomService } = getConfig();
    const rooms = await roomService.listRooms([roomName]);

    if (!rooms.length) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found"
      });
    }

    let metadata;

    try {
      metadata = JSON.parse(rooms[0].metadata || "{}");
    } catch {
      return res.status(403).json({
        success: false,
        message: "Meeting authorization failed"
      });
    }

    const isHost = String(metadata.hostId) === String(req.user.id);
    const coHosts = Array.isArray(metadata.coHosts)
      ? metadata.coHosts.map(String)
      : [];
    const isCoHost = coHosts.includes(String(req.user.id));

    if (!isHost && !isCoHost) {
      return res.status(403).json({
        success: false,
        message: "You do not have moderation permission"
      });
    }
    if (action === "promote" || action === "demote") {
      if (!isHost) {
        return res.status(403).json({
          success: false,
          message: "Only the host can manage co-hosts"
        });
      }

      if (
        typeof identity !== "string" ||
        !identity.trim() ||
        identity === String(metadata.hostId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid participant"
        });
      }

      const participants = await roomService.listParticipants(roomName);
      const participantExists = participants.some(
        item => item.identity === identity
      );

      if (!participantExists) {
        return res.status(404).json({
          success: false,
          message: "Participant not found"
        });
      }

      const updatedCoHosts = new Set(coHosts);

      if (action === "promote") {
        updatedCoHosts.add(identity);
      } else {
        updatedCoHosts.delete(identity);
      }

      metadata.coHosts = Array.from(updatedCoHosts);

      await roomService.updateRoomMetadata(
        roomName,
        JSON.stringify(metadata)
      );

      return res.json({
        success: true,
        coHosts: metadata.coHosts,
        message: action === "promote"
          ? "Participant promoted to co-host"
          : "Co-host privileges removed"
      });
    }

    if ((action === "lock" || action === "unlock") && !isHost) {
      return res.status(403).json({
        success: false,
        message: "Only the host can lock or unlock the meeting"
      });
    }
    if (action === "lock" || action === "unlock") {
      metadata.locked = action === "lock";

      await roomService.updateRoomMetadata(
        roomName,
        JSON.stringify(metadata)
      );

      return res.json({
        success: true,
        locked: metadata.locked,
        message: metadata.locked
          ? "Meeting locked"
          : "Meeting unlocked"
      });
    }

    if (
      typeof identity !== "string" ||
      !identity.trim() ||
      identity === String(req.user.id)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid participant"
      });
    }

    const participants = await roomService.listParticipants(roomName);
    const participant = participants.find(
      item => item.identity === identity
    );

    if (!participant) {
      return res.status(404).json({
        success: false,
        message: "Participant not found"
      });
    }

    if (action === "remove") {
      await roomService.removeParticipant(roomName, identity);

      return res.json({
        success: true,
        message: "Participant removed"
      });
    }

    const audioTracks = (participant.tracks || []).filter(
      track =>
        track.type === "AUDIO" ||
        Number(track.type) === 0
    );

    if (!audioTracks.length) {
      return res.status(400).json({
        success: false,
        message: "Participant has no published microphone track"
      });
    }

    for (const track of audioTracks) {
      await roomService.mutePublishedTrack(
        roomName,
        identity,
        track.sid,
        action === "mute"
      );
    }

    return res.json({
      success: true,
      message: action === "mute"
        ? "Participant muted"
        : "Participant unmuted"
    });
  } catch (error) {
    console.error("Meeting moderation error:", {
      message: error.message,
      code: error.code,
      status: error.status,
      response: error.response
    });

    return res.status(500).json({
      success: false,
      message: "Moderation action failed"
    });
  }
});

routes.post("/permissions", verifyToken, async (req, res) => {
  try {
    const { roomName, allowChat, allowScreenShare } = req.body;

    if (
      typeof roomName !== "string" ||
      !/^yt-[0-9a-f-]{36}$/i.test(roomName) ||
      typeof allowChat !== "boolean" ||
      typeof allowScreenShare !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid meeting permissions"
      });
    }

    const { roomService } = getConfig();
    const rooms = await roomService.listRooms([roomName]);

    if (!rooms.length) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found"
      });
    }

    let metadata;

    try {
      metadata = JSON.parse(rooms[0].metadata || "{}");
    } catch {
      return res.status(403).json({
        success: false,
        message: "Meeting authorization failed"
      });
    }

    if (String(metadata.hostId) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "Only the host can change meeting permissions"
      });
    }

    metadata.permissions = {
      allowChat,
      allowScreenShare
    };

    await roomService.updateRoomMetadata(
      roomName,
      JSON.stringify(metadata)
    );

    const participants = await roomService.listParticipants(roomName);

    const canPublishSources = allowScreenShare
      ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO
      ]
      : [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE
      ];

    await Promise.all(
      participants
        .filter(participant => participant.identity !== String(metadata.hostId))
        .map(participant =>
          roomService.updateParticipant(
            roomName,
            participant.identity,
            {
              permission: {
                canPublish: true,
                canSubscribe: true,
                canPublishData: allowChat,
                canPublishSources
              }
            }
          )
        )
    );

    return res.json({
      success: true,
      permissions: metadata.permissions,
      message: "Meeting permissions updated successfully"
    });
  } catch (error) {
    console.error("Meeting permissions error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update meeting permissions"
    });
  }
});

export default routes;