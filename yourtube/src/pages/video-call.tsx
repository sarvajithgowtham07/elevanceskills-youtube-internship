"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import {
  LiveKitRoom,
  VideoConference,
  useRoomContext,
  useParticipants,
  useSpeakingParticipants
} from "@livekit/components-react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { RoomEvent, ConnectionState } from "livekit-client";

interface SearchUser {
  _id: string;
  name: string;
  channelname?: string;
  image?: string;
}

interface IncomingCall {
  roomId: string;
  callerId: string;
  callerSocketId: string;
}

interface MeetingConnection {
  roomName: string;
  token: string;
  serverUrl: string;
  role: string;
}
function CameraSwitchButton() {
  const room = useRoomContext();
  const [switching, setSwitching] = useState(false);

  const switchCamera = async () => {
    if (switching) return;

    try {
      setSwitching(true);

      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter(
        device => device.kind === "videoinput"
      );

      if (cameras.length < 2) return;

      const activeDevice = await room.getActiveDevice("videoinput");
      const currentIndex = cameras.findIndex(
        device => device.deviceId === activeDevice
      );

      const nextIndex = (currentIndex + 1) % cameras.length;

      await room.switchActiveDevice(
        "videoinput",
        cameras[nextIndex].deviceId
      );
    } catch (error) {
      console.error("Camera switch error:", error);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <button
      type="button"
      onClick={switchCamera}
      disabled={switching}
      aria-label="Switch camera"
      title="Switch front/rear camera"
      className="absolute bottom-24 right-4 z-50 flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-gray-800/90 text-white shadow-lg backdrop-blur transition hover:bg-gray-700 active:scale-95 disabled:opacity-50 md:hidden"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M23 7l-7 5 7 5V7z" />
        <rect x="1" y="5" width="15" height="14" rx="2" />
        <path d="M8 2l3 3-3 3" />
      </svg>
    </button>
  );
}
function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map(value => String(value).padStart(2, "0"))
    .join(":");
}
function ConnectionStatusBanner() {
  const room = useRoomContext();
  const [connectionState, setConnectionState] = useState<ConnectionState>(room.state);
  const [showRestored, setShowRestored] = useState(false);

  useEffect(() => {
    const updateState = (state: ConnectionState) => {
      setConnectionState(state);
    };

    const handleReconnecting = () => {
      setConnectionState(ConnectionState.Reconnecting);
    };

    const handleReconnected = () => {
      setConnectionState(ConnectionState.Connected);
      setShowRestored(true);
      window.setTimeout(() => setShowRestored(false), 3000);
    };

    const handleDisconnected = () => {
      setConnectionState(ConnectionState.Disconnected);
    };

    room.on(RoomEvent.ConnectionStateChanged, updateState);
    room.on(RoomEvent.Reconnecting, handleReconnecting);
    room.on(RoomEvent.Reconnected, handleReconnected);
    room.on(RoomEvent.Disconnected, handleDisconnected);

    return () => {
      room.off(RoomEvent.ConnectionStateChanged, updateState);
      room.off(RoomEvent.Reconnecting, handleReconnecting);
      room.off(RoomEvent.Reconnected, handleReconnected);
      room.off(RoomEvent.Disconnected, handleDisconnected);
    };
  }, [room]);

  if (
    connectionState !== ConnectionState.Reconnecting &&
    !showRestored
  ) {
    return null;
  }

  return (
    <div
      className={`absolute left-1/2 top-3 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg ${connectionState === ConnectionState.Reconnecting
          ? "bg-yellow-600 text-black"
          : "bg-green-700 text-white"
        }`}
      role="status"
    >
      {connectionState === ConnectionState.Reconnecting
        ? "Connection interrupted. Reconnecting..."
        : "Connection restored"}
    </div>
  );
}

function ParticipantList({
  isHost,
  roomName
}: {
  isHost: boolean;
  roomName: string;
}) {
  const participants = useParticipants();
  const activeSpeakers = useSpeakingParticipants();
  const room = useRoomContext();
  const [isRecording, setIsRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const [callDuration, setCallDuration] = useState(0);
  const elapsedRef = useRef(0);
  const connectedAtRef = useRef<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [allowScreenShare, setAllowScreenShare] = useState(true);
  const [allowChat, setAllowChat] = useState(true);
  const [permissionBusy, setPermissionBusy] = useState(false);
  const [coHosts, setCoHosts] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState("");
  const [raisedHands, setRaisedHands] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;

    const updateDuration = () => {
      if (connectedAtRef.current !== null) {
        setCallDuration(
          elapsedRef.current +
          Math.floor((Date.now() - connectedAtRef.current) / 1000)
        );
      }
    };

    const startTimer = () => {
      if (connectedAtRef.current !== null) return;

      connectedAtRef.current = Date.now();
      interval = setInterval(updateDuration, 1000);
      updateDuration();
    };

    const stopTimer = () => {
      if (connectedAtRef.current !== null) {
        elapsedRef.current += Math.floor(
          (Date.now() - connectedAtRef.current) / 1000
        );
        connectedAtRef.current = null;
      }

      if (interval) {
        clearInterval(interval);
        interval = null;
      }

      setCallDuration(elapsedRef.current);
    };

    if (room.state === ConnectionState.Connected) {
      startTimer();
    }

    room.on(RoomEvent.Connected, startTimer);
    room.on(RoomEvent.Disconnected, stopTimer);

    return () => {
      stopTimer();
      room.off(RoomEvent.Connected, startTimer);
      room.off(RoomEvent.Disconnected, stopTimer);
    };
  }, [room]);
  useEffect(() => {
    const readLocked = () => {
      try {
        const metadata = JSON.parse(room.metadata || "{}");

        setLocked(Boolean(metadata.locked));
        setAllowScreenShare(
          metadata.permissions?.allowScreenShare !== false
        );
        setAllowChat(
          metadata.permissions?.allowChat !== false
        );
        setCoHosts(
          Array.isArray(metadata.coHosts)
            ? metadata.coHosts.map(String)
            : []
        );
      } catch {
        setLocked(false);
        setAllowScreenShare(true);
        setAllowChat(true);
        setCoHosts([]);
      }
    };

    readLocked();
    room.on(RoomEvent.RoomMetadataChanged, readLocked);

    return () => {
      room.off(RoomEvent.RoomMetadataChanged, readLocked);
    };
  }, [room]);



  useEffect(() => {
    const syncRaisedHands = () => {
      const updated: Record<string, boolean> = {};

      room.remoteParticipants.forEach(participant => {
        updated[participant.identity] =
          participant.attributes.handRaised === "true";
      });

      updated[room.localParticipant.identity] =
        room.localParticipant.attributes.handRaised === "true";

      setRaisedHands(updated);
    };

    const handleAttributesChanged = (
      changedAttributes: Record<string, string>,
      participant: any
    ) => {
      console.log("RAISE HAND DEBUG:", {
        identity: participant.identity,
        changedAttributes: JSON.stringify(changedAttributes),
        allAttributes: JSON.stringify(participant.attributes)
      });

      if (typeof changedAttributes.handRaised === "undefined") return;

      setRaisedHands(prev => ({
        ...prev,
        [participant.identity]: changedAttributes.handRaised === "true"
      }));
    };

    syncRaisedHands();

    room.on(RoomEvent.ParticipantAttributesChanged, handleAttributesChanged);
    room.on(RoomEvent.ParticipantConnected, syncRaisedHands);
    room.on(RoomEvent.ParticipantDisconnected, syncRaisedHands);

    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, handleAttributesChanged);
      room.off(RoomEvent.ParticipantConnected, syncRaisedHands);
      room.off(RoomEvent.ParticipantDisconnected, syncRaisedHands);
    };
  }, [room]);



  const toggleRaiseHand = async () => {
    const identity = room.localParticipant.identity;
    const next = !raisedHands[identity];

    try {
      await room.localParticipant.setAttributes({
        handRaised: next ? "true" : "false"
      });

      setRaisedHands(prev => ({
        ...prev,
        [identity]: next
      }));
    } catch (error) {
      console.error("Raise hand error:", error);
      setNotice({
        type: "error",
        text: "Unable to update your raised hand status."
      });
    }
  };

  const startRecording = async () => {
    if (!isHost || recordingBusy || isRecording) return;

    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
      setNotice({
        type: "error",
        text: "Meeting recording is not supported by this browser."
      });
      return;
    }

    try {
      setRecordingBusy(true);
      setNotice(null);

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: "browser" },
        audio: true
      });

      const mimeType = [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm"
      ].find(type => MediaRecorder.isTypeSupported(type));

      if (!mimeType) {
        stream.getTracks().forEach(track => track.stop());
        throw new Error("WebM recording is not supported by this browser.");
      }

      recordingChunksRef.current = [];
      recordingStreamRef.current = stream;

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = event => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        setNotice({
          type: "error",
          text: "A recording error occurred. Please try again."
        });
      };

      recorder.onstop = () => {
        const blob = new Blob(recordingChunksRef.current, { type: mimeType });
        recordingChunksRef.current = [];

        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
          link.href = url;
          link.download = `yourtube-meeting-${roomName}-${timestamp}.webm`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          setNotice({
            type: "success",
            text: "Recording stopped. Your WebM file has been downloaded."
          });
        } else {
          setNotice({
            type: "error",
            text: "The recording was empty. Please check tab audio sharing and try again."
          });
        }

        stream.getTracks().forEach(track => track.stop());
        recordingStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingBusy(false);
      };

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener("ended", () => {
          if (recorder.state !== "inactive") recorder.stop();
        }, { once: true });
      }

      recorder.start(1000);
      setIsRecording(true);
      setNotice({
        type: "success",
        text: stream.getAudioTracks().length > 0
          ? "Recording started with tab audio."
          : "Recording started without audio. Stop and restart with Share tab audio enabled to capture meeting sound."
      });
    } catch (error: any) {
      recordingStreamRef.current?.getTracks().forEach(track => track.stop());
      recordingStreamRef.current = null;
      mediaRecorderRef.current = null;
      setRecordingBusy(false);
      setIsRecording(false);
      setNotice({
        type: "error",
        text: error?.message || "Unable to start meeting recording."
      });
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      setRecordingBusy(true);
      recorder.stop();
    }
  };

  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      } else {
        recordingStreamRef.current?.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const updateMeetingPermission = async (
    permission: "screenShare" | "chat",
    enabled: boolean
  ) => {
    try {
      setPermissionBusy(true);
      setNotice(null);

      const response = await axiosInstance.post("/livekit/permissions", {
        roomName,
        allowScreenShare:
          permission === "screenShare" ? enabled : allowScreenShare,
        allowChat:
          permission === "chat" ? enabled : allowChat
      });

      setAllowScreenShare(response.data.permissions.allowScreenShare);
      setAllowChat(response.data.permissions.allowChat);

      setNotice({
        type: "success",
        text: response.data.message
      });
    } catch (error: any) {
      setNotice({
        type: "error",
        text:
          error?.response?.data?.message ||
          "Unable to update meeting permissions"
      });
    } finally {
      setPermissionBusy(false);
    }
  };

  const moderate = async (
    action:
      | "mute"
      | "unmute"
      | "remove"
      | "lock"
      | "unlock"
      | "promote"
      | "demote",
    identity?: string
  ) => {
    const key = `${action}:${identity || "room"}`;

    setBusyKey(key);
    setNotice(null);

    try {
      const response = await axiosInstance.post("/livekit/moderate", {
        roomName,
        action,
        identity
      });

      if (typeof response.data?.locked === "boolean") {
        setLocked(response.data.locked);
      }

      setNotice({
        type: "success",
        text: response.data?.message || "Action completed"
      });
    } catch (error: any) {
      setNotice({
        type: "error",
        text: error?.response?.data?.message || "Moderation action failed"
      });
    } finally {
      setBusyKey("");
    }
  };

  return (
    <aside className="w-full rounded-xl border border-gray-700 bg-gray-900 p-4 lg:w-[280px] lg:shrink-0">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-white">Participants</h3>
          <p className="mt-1 text-xs text-gray-400 tabular-nums">
            ⏱ {formatDuration(callDuration)}
          </p>
        </div>
        <span className="rounded-full bg-blue-600/20 px-3 py-1 text-sm text-blue-400">
          {participants.length}
        </span>
      </div>

      {isHost ? (
        <button
          type="button"
          onClick={() => moderate(locked ? "unlock" : "lock")}
          disabled={busyKey !== ""}
          className="mb-4 w-full rounded-lg bg-gray-700 px-3 py-2 text-sm font-medium text-white hover:bg-gray-600 disabled:opacity-50"
        >
          {locked ? "🔒 Meeting locked - Unlock" : "🔓 Lock meeting"}
        </button>
      ) : (
        locked && (
          <p className="mb-4 rounded-lg bg-gray-800 px-3 py-2 text-center text-xs text-yellow-400">
            🔒 Meeting is locked by the host
          </p>
        )
      )}

      {isHost && (
        <div className="mb-4 space-y-2 rounded-lg border border-gray-700 bg-gray-800 p-3">
          <h4 className="text-sm font-semibold text-white">
            Participant Permissions
          </h4>

          <button
            type="button"
            onClick={() =>
              updateMeetingPermission("screenShare", !allowScreenShare)
            }
            disabled={permissionBusy}
            className={`w-full rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${allowScreenShare
                ? "bg-green-700 hover:bg-green-600"
                : "bg-red-700 hover:bg-red-600"
              }`}
          >
            {allowScreenShare
              ? "✓ Screen Sharing Allowed"
              : "✕ Screen Sharing Disabled"}
          </button>

          <button
            type="button"
            onClick={() =>
              updateMeetingPermission("chat", !allowChat)
            }
            disabled={permissionBusy}
            className={`w-full rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${allowChat
                ? "bg-green-700 hover:bg-green-600"
                : "bg-red-700 hover:bg-red-600"
              }`}
          >
            {allowChat
              ? "✓ Participant Chat Allowed"
              : "✕ Participant Chat Disabled"}
          </button>
        </div>
      )}

      {!isHost && (
        <button
          type="button"
          onClick={toggleRaiseHand}
          className={`mb-4 w-full rounded-lg px-3 py-2 text-sm font-medium text-white ${raisedHands[room.localParticipant.identity]
            ? "bg-yellow-600 hover:bg-yellow-700"
            : "bg-blue-600 hover:bg-blue-700"
            }`}
        >
          {raisedHands[room.localParticipant.identity]
            ? "✋ Lower Hand"
            : "✋ Raise Hand"}
        </button>
      )}

      {isHost && (
        <div className="mb-4 space-y-2 rounded-lg border border-gray-700 bg-gray-800 p-3">
          <h4 className="text-sm font-semibold text-white">Meeting Recording</h4>
          <p className="text-xs text-gray-400">
            Record this browser tab and download the meeting as a WebM file.
          </p>
          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              disabled={recordingBusy}
              className="w-full rounded-lg bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-50"
            >
              {recordingBusy ? "Saving recording..." : "■ Stop Recording"}
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              disabled={recordingBusy}
              className="w-full rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
            >
              {recordingBusy ? "Starting..." : "● Start Recording"}
            </button>
          )}
          {isRecording && (
            <p className="text-xs font-medium text-red-400" role="status">
              ● Recording in progress
            </p>
          )}
        </div>
      )}

      {notice && (
        <p
          className={`mb-3 text-xs ${notice.type === "success" ? "text-green-400" : "text-red-400"
            }`}
          role="status"
        >
          {notice.text}
        </p>
      )}

      <div className="space-y-3">
        {participants.map((participant) => {
          const isYou =
            participant.identity === room.localParticipant.identity;
          const isCoHost = coHosts.includes(participant.identity);
          const canModerate =
            isHost || coHosts.includes(room.localParticipant.identity);
          const isSpeaking = activeSpeakers.some(
            speaker => speaker.identity === participant.identity
          );
          console.log("RENDER HAND:", {
            identity: participant.identity,
            raisedHand: raisedHands[participant.identity],
            attributes: participant.attributes
          });

          return (
            <div
              key={participant.identity}
              className="flex items-center justify-between gap-2 rounded-lg bg-gray-800 p-3"
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium text-white">
                    {participant.name || participant.identity}
                  </span>

                  {isCoHost && (
                    <span className="shrink-0 rounded bg-purple-600/20 px-2 py-0.5 text-xs text-purple-400">
                      Co-host
                    </span>
                  )}

                  {raisedHands[participant.identity] && (
                    <span
                      className="shrink-0 text-yellow-400"
                      title="Hand raised"
                    >
                      ✋
                    </span>
                  )}

                  {isYou && (
                    <span className="shrink-0 text-xs text-blue-400">
                      You
                    </span>
                  )}
                </div>

                <p
                  className={`mt-1 text-xs ${isSpeaking ? "text-green-400" : "text-gray-400"
                    }`}
                >
                  {isSpeaking ? "Speaking" : "Not speaking"}
                </p>
                {(() => {
                  const quality = String(participant.connectionQuality).toLowerCase();

                  const qualityInfo: Record<string, { label: string; color: string }> = {
                    excellent: { label: "Excellent", color: "text-green-400" },
                    good: { label: "Good", color: "text-green-400" },
                    poor: { label: "Poor", color: "text-yellow-400" },
                    lost: { label: "Disconnected", color: "text-red-400" },
                    unknown: { label: "Checking...", color: "text-gray-400" }
                  };

                  const info = qualityInfo[quality] || qualityInfo.unknown;

                  return (
                    <p className={`mt-1 text-xs ${info.color}`}>
                      ● Connection: {info.label}
                    </p>
                  );
                })()}
                {canModerate && !isYou && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        moderate(
                          participant.isMicrophoneEnabled ? "mute" : "unmute",
                          participant.identity
                        )
                      }
                      disabled={busyKey !== ""}
                      className="rounded bg-yellow-600 px-2 py-1 text-xs font-medium text-white hover:bg-yellow-700 disabled:opacity-50"
                    >
                      {participant.isMicrophoneEnabled ? "Mute" : "Unmute"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove ${participant.name || "this participant"} from the meeting?`
                          )
                        ) {
                          void moderate("remove", participant.identity);
                        }
                      }}
                      disabled={busyKey !== ""}
                      className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Remove
                    </button>

                    {isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          moderate(
                            isCoHost ? "demote" : "promote",
                            participant.identity
                          )
                        }
                        disabled={busyKey !== ""}
                        className="rounded bg-purple-600 px-2 py-1 text-xs font-medium text-white hover:bg-purple-700 disabled:opacity-50"
                      >
                        {isCoHost ? "Remove Co-host" : "Make Co-host"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span
                  title={
                    participant.isMicrophoneEnabled
                      ? "Microphone on"
                      : "Microphone muted"
                  }
                  className={
                    participant.isMicrophoneEnabled
                      ? "text-green-400"
                      : "text-red-400"
                  }
                >
                  {participant.isMicrophoneEnabled ? "🎙️" : "🔇"}
                </span>

                <span
                  title={
                    participant.isCameraEnabled
                      ? "Camera on"
                      : "Camera off"
                  }
                  className={
                    participant.isCameraEnabled
                      ? "text-green-400"
                      : "text-red-400"
                  }
                >
                  {participant.isCameraEnabled ? "📹" : "🚫"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
export default function VideoCall() {
  const { user } = useUser();

  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<SearchUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<SearchUser[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [status, setStatus] = useState("Search for a user or create a meeting.");
  const [loading, setLoading] = useState(false);
  const [meetingId, setMeetingId] = useState("");
  const [connection, setConnection] = useState<MeetingConnection | null>(null);
  const [shareUrl, setShareUrl] = useState("");

  const socketRef = useRef<Socket | null>(null);
  const incomingRef = useRef<IncomingCall | null>(null);
  const pendingMeetingRef = useRef<MeetingConnection | null>(null);
  const roomRef = useRef("");

  const getMeetingLink = useCallback((roomName: string) => {
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomName)}`;
  }, []);

  const createMeeting = async (invitedUserIds: string[] = []) => {
    try {
      setLoading(true);
      setStatus("Creating meeting...");

      const response = await axiosInstance.post("/livekit/create", {
        invitedUserIds
      });

      const data = response.data;

      const meeting: MeetingConnection = {
        roomName: data.roomName,
        token: data.token,
        serverUrl: data.serverUrl,
        role: data.role
      };

      setConnection(meeting);
      setMeetingId(data.roomName);
      setShareUrl(getMeetingLink(data.roomName));
      roomRef.current = data.roomName;
      setSelectedUsers([]);

      window.history.replaceState(
        {},
        "",
        `?room=${encodeURIComponent(data.roomName)}`
      );

      setStatus("Meeting created successfully.");
    } catch (error: any) {
      console.error("Meeting creation error:", error);
      setStatus(
        error.response?.data?.message || "Unable to create meeting."
      );
    } finally {
      setLoading(false);
    }
  };

  const extractRoomName = (value: string) => {
    const input = value.trim();

    if (!input) return "";

    try {
      if (
        input.startsWith("http://") ||
        input.startsWith("https://")
      ) {
        const url = new URL(input);
        return url.searchParams.get("room") || "";
      }
    } catch {
      return "";
    }

    return input;
  };

  const joinMeeting = async (roomValue = meetingId) => {
    const roomName = extractRoomName(roomValue);

    if (!/^yt-[0-9a-f-]{36}$/i.test(roomName)) {
      setStatus("Enter a valid YourTube meeting ID or link.");
      return;
    }

    try {
      setLoading(true);
      setStatus("Joining meeting...");

      const response = await axiosInstance.post("/livekit/token", {
        roomName
      });

      const data = response.data;

      const meeting: MeetingConnection = {
        roomName: data.roomName,
        token: data.token,
        serverUrl: data.serverUrl,
        role: data.role
      };

      setConnection(meeting);
      setMeetingId(data.roomName);
      setShareUrl(getMeetingLink(data.roomName));
      roomRef.current = data.roomName;

      window.history.replaceState(
        {},
        "",
        `?room=${encodeURIComponent(data.roomName)}`
      );

      setStatus("Connecting to YourTube meeting...");
    } catch (error: any) {
      console.error("Meeting join error:", error);
      setStatus(
        error.response?.data?.message || "Unable to join meeting."
      );
    } finally {
      setLoading(false);
    }
  };

  const copyMeetingLink = async () => {
    if (!shareUrl) return;

    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatus("Meeting link copied successfully.");
    } catch (error) {
      console.error("Copy link error:", error);
      setStatus("Unable to copy meeting link.");
    }
  };

  const leaveMeeting = useCallback(() => {
    const roomName = roomRef.current;

    if (roomName && socketRef.current?.connected) {
      socketRef.current.emit("end-call", {
        roomId: roomName
      });
    }

    roomRef.current = "";
    pendingMeetingRef.current = null;

    setConnection(null);
    setShareUrl("");
    setStatus("You left the meeting.");

    window.history.replaceState(
      {},
      "",
      window.location.pathname
    );
  }, []);


  const closeCall = useCallback(async () => {
    const roomName = roomRef.current;

    if (!roomName) return;

    try {
      setLoading(true);
      setStatus("Ending meeting for everyone...");

      await axiosInstance.post("/livekit/end", {
        roomName
      });

      if (socketRef.current?.connected) {
        socketRef.current.emit("end-call", {
          roomId: roomName
        });
      }

      roomRef.current = "";
      pendingMeetingRef.current = null;

      setConnection(null);
      setShareUrl("");
      setStatus("Meeting ended for everyone.");

      window.history.replaceState(
        {},
        "",
        window.location.pathname
      );
    } catch (error: any) {
      console.error("End meeting error:", error);

      setStatus(
        error.response?.data?.message || "Unable to end meeting."
      );
    } finally {
      setLoading(false);
    }
  }, []);


  useEffect(() => {
    if (!user) return;

    const token = localStorage.getItem("token");

    if (!token) {
      setStatus("Please log in again.");
      return;
    }

    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;

    if (!backendUrl) {
      setStatus("Backend URL is not configured.");
      return;
    }

    const socket = io(backendUrl, {
      auth: { token },
      transports: ["websocket", "polling"]
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      setStatus("Calling server connected.");
    });

    socket.on("connect_error", (error) => {
      setStatus(
        error.message || "Unable to connect to calling server."
      );
    });

    socket.on("incoming-call", (data: IncomingCall) => {
      incomingRef.current = data;
      setIncomingCall(data);
      setStatus("Incoming video call.");
    });

    socket.on("call-accepted", ({ roomId }) => {
      const pendingMeeting = pendingMeetingRef.current;

      if (!pendingMeeting || pendingMeeting.roomName !== roomId) {
        return;
      }

      roomRef.current = roomId;

      setConnection(pendingMeeting);
      setMeetingId(roomId);
      setShareUrl(getMeetingLink(roomId));
      setStatus("Your call was accepted. Connecting...");

      pendingMeetingRef.current = null;
    });

    socket.on("call-rejected", () => {
      pendingMeetingRef.current = null;
      roomRef.current = "";

      setStatus("Your call was rejected.");
    });

    socket.on("call-ended", () => {
      roomRef.current = "";
      pendingMeetingRef.current = null;

      setConnection(null);
      setShareUrl("");
      setStatus("The other user ended the call.");

      window.history.replaceState(
        {},
        "",
        window.location.pathname
      );
    });

    socket.on("call-error", (data) => {
      pendingMeetingRef.current = null;
      roomRef.current = "";
      setStatus(data.message || "Call error.");
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, getMeetingLink]);

  useEffect(() => {
    if (!user || typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const room = params.get("room");

    if (room) {
      setMeetingId(room);
      setStatus("Meeting invitation detected. Click Join Meeting.");
    }
  }, [user]);

  const searchUsers = async (value: string) => {
    setSearch(value);

    if (value.trim().length < 2) {
      setUsers([]);
      return;
    }

    try {
      const response = await axiosInstance.get(
        `/user/search-users/${encodeURIComponent(value.trim())}`
      );

      setUsers(response.data);
    } catch (error) {
      console.error("User search error:", error);
      setUsers([]);
      setStatus("Unable to search users.");
    }
  };

  const addSelectedUser = (selectedUser: SearchUser) => {
    setSelectedUsers(prev => {
      if (prev.some(item => item._id === selectedUser._id)) return prev;

      if (prev.length >= 9) {
        setStatus("You can invite a maximum of 9 participants.");
        return prev;
      }

      return [...prev, selectedUser];
    });
  };

  const removeSelectedUser = (userId: string) => {
    setSelectedUsers(prev => prev.filter(item => item._id !== userId));
  };

  const startCall = async (targetUser: SearchUser) => {
    if (!socketRef.current?.connected) {
      setStatus("Calling server is not connected.");
      return;
    }

    try {
      setLoading(true);
      setStatus(`Creating a meeting for ${targetUser.name}...`);

      const response = await axiosInstance.post("/livekit/create", {
        invitedUserIds: [targetUser._id]
      });
      const data = response.data;

      const meeting: MeetingConnection = {
        roomName: data.roomName,
        token: data.token,
        serverUrl: data.serverUrl,
        role: data.role
      };

      pendingMeetingRef.current = meeting;
      roomRef.current = data.roomName;

      socketRef.current.emit("call-user", {
        targetUserId: targetUser._id,
        roomId: data.roomName
      });

      setMeetingId(data.roomName);
      setShareUrl(getMeetingLink(data.roomName));
      setStatus(`Calling ${targetUser.name}...`);
    } catch (error: any) {
      console.error("Start call error:", error);
      pendingMeetingRef.current = null;
      roomRef.current = "";

      setStatus(
        error.response?.data?.message || "Unable to start the call."
      );
    } finally {
      setLoading(false);
    }
  };

  const acceptCall = async () => {
    const call = incomingRef.current;

    if (!call || !socketRef.current?.connected) {
      setStatus("Calling server is not connected.");
      return;
    }

    try {
      setLoading(true);
      setStatus("Joining incoming call...");

      const response = await axiosInstance.post("/livekit/token", {
        roomName: call.roomId
      });

      const data = response.data;

      const meeting: MeetingConnection = {
        roomName: data.roomName,
        token: data.token,
        serverUrl: data.serverUrl,
        role: data.role
      };

      socketRef.current.emit("accept-call", {
        roomId: call.roomId,
        callerSocketId: call.callerSocketId
      });

      roomRef.current = call.roomId;
      setConnection(meeting);
      setMeetingId(call.roomId);
      setShareUrl(getMeetingLink(call.roomId));
      setIncomingCall(null);
      incomingRef.current = null;

      setStatus("Connecting to the caller...");
    } catch (error: any) {
      console.error("Accept call error:", error);
      setStatus(
        error.response?.data?.message || "Unable to accept the call."
      );
    } finally {
      setLoading(false);
    }
  };

  const rejectCall = () => {
    const call = incomingRef.current;

    if (call) {
      socketRef.current?.emit("reject-call", {
        callerSocketId: call.callerSocketId
      });
    }

    incomingRef.current = null;
    setIncomingCall(null);
    setStatus("Call rejected.");
  };

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-950 text-white">
        Please log in to use video calling.
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white p-5">
      <div className="max-w-7xl mx-auto">
        <h1 className="text-3xl font-bold mb-2">
          YourTube Video Calling
        </h1>

        <p className="text-gray-400 mb-6">{status}</p>

        {!connection ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-gray-900 rounded-xl p-5">
              <h2 className="text-xl font-semibold mb-4">
                Find Users
              </h2>

              <input
                value={search}
                onChange={(event) => searchUsers(event.target.value)}
                placeholder="Search by name or channel..."
                className="w-full rounded-lg bg-gray-800 border border-gray-700 p-3 outline-none"
              />

              <div className="mt-4 space-y-3">
                {users.map(item => {
                  const isSelected = selectedUsers.some(
                    selected => selected._id === item._id
                  );

                  return (
                    <div
                      key={item._id}
                      className="flex items-center justify-between gap-3 bg-gray-800 p-3 rounded-lg"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={item.image || "/default-avatar.png"}
                          alt=""
                          className="w-11 h-11 rounded-full object-cover"
                        />

                        <div className="min-w-0">
                          <p className="font-medium truncate">{item.name}</p>
                          <p className="text-sm text-gray-400 truncate">
                            {item.channelname || "User"}
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={() => startCall(item)}
                          disabled={loading || isSelected}
                          className="bg-red-600 hover:bg-red-700 disabled:opacity-50 px-3 py-2 rounded-lg"
                        >
                          Call
                        </button>

                        <button
                          onClick={() =>
                            isSelected
                              ? removeSelectedUser(item._id)
                              : addSelectedUser(item)
                          }
                          disabled={loading}
                          className={`px-3 py-2 rounded-lg disabled:opacity-50 ${isSelected
                            ? "bg-gray-600 hover:bg-gray-700"
                            : "bg-blue-600 hover:bg-blue-700"
                            }`}
                        >
                          {isSelected ? "Selected" : "Add"}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {search.trim().length >= 2 && users.length === 0 && (
                  <p className="text-gray-400">No users found.</p>
                )}
              </div>

              {selectedUsers.length > 0 && (
                <div className="mt-5">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="font-semibold">Selected Participants</h3>
                    <span className="text-sm text-gray-400">
                      {selectedUsers.length}/9
                    </span>
                  </div>

                  <div className="space-y-2">
                    {selectedUsers.map(item => (
                      <div
                        key={item._id}
                        className="flex items-center justify-between bg-gray-800 rounded-lg p-3"
                      >
                        <span className="truncate">{item.name}</span>

                        <button
                          onClick={() => removeSelectedUser(item._id)}
                          disabled={loading}
                          className="text-red-400 hover:text-red-300 px-3"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <div className="space-y-6">
              <section className="bg-gray-900 rounded-xl p-5">
                <h2 className="text-xl font-semibold mb-3">
                  Create a Meeting
                </h2>

                <p className="text-gray-400 mb-4">
                  Create a meeting and invite up to 9 other participants.
                </p>

                <button
                  onClick={() =>
                    createMeeting(selectedUsers.map(item => item._id))
                  }
                  disabled={loading}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-5 py-3 rounded-lg font-semibold"
                >
                  {loading
                    ? "Please wait..."
                    : selectedUsers.length > 0
                      ? `Create Group Meeting (${selectedUsers.length} Invited)`
                      : "Create New Meeting"}
                </button>
              </section>

              <section className="bg-gray-900 rounded-xl p-5">
                <h2 className="text-xl font-semibold mb-3">
                  Join a Meeting
                </h2>

                <input
                  value={meetingId}
                  onChange={(event) => setMeetingId(event.target.value)}
                  placeholder="Enter meeting ID or paste meeting link"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg p-3 mb-4 outline-none"
                />

                <button
                  onClick={() => joinMeeting()}
                  disabled={loading}
                  className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-50 px-5 py-3 rounded-lg font-semibold"
                >
                  {loading ? "Joining..." : "Join Meeting"}
                </button>
              </section>
            </div>
          </div>
        ) : (
          <section className="bg-gray-900 rounded-xl p-4">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
              <div>
                <h2 className="text-xl font-semibold">
                  Meeting Room
                </h2>

                <p className="text-sm text-gray-400">
                  Meeting ID: {connection.roomName}
                </p>

                <p className="text-sm text-gray-400">
                  Role: {connection.role}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={copyMeetingLink}
                  className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg"
                >
                  Copy Meeting Link
                </button>

                <button
                  onClick={connection.role === "host" ? closeCall : leaveMeeting}
                  disabled={loading}
                  className="bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 rounded-lg"
                >
                  {connection.role === "host" ? "End Meeting" : "Leave Meeting"}
                </button>
              </div>
            </div>

            <div className="min-h-[70vh] overflow-hidden rounded-lg">
              <LiveKitRoom
                key={connection.roomName}
                token={connection.token}
                serverUrl={connection.serverUrl}
                connect={true}
                audio={{
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true
                }}
                video={true}
                options={{
                  adaptiveStream: true,
                  dynacast: true
                }}
                onConnected={() => {
                  setStatus("Connected to YourTube meeting.");
                }}
                onDisconnected={() => {
                  roomRef.current = "";
                  setConnection(null);
                  setShareUrl("");
                  setStatus("Meeting disconnected.");
                  window.history.replaceState(
                    {},
                    "",
                    window.location.pathname
                  );
                }}
                onError={(error) => {
                  console.error("LiveKit connection error:", error);
                  setStatus(
                    "LiveKit connection failed. Check your camera, microphone and network."
                  );
                }}
                className="h-[70vh] bg-gray-950"
              >
                <div className="grid h-full grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
                  <div className="relative min-h-[55vh] overflow-hidden rounded-lg">
                    <VideoConference />
                    <ConnectionStatusBanner />
                    <CameraSwitchButton />
                  </div>

                  <ParticipantList
                    isHost={connection.role === "host"}
                    roomName={connection.roomName}
                  />
                </div>
              </LiveKitRoom>
            </div>
          </section>
        )}

        {shareUrl && !connection && (
          <section className="bg-gray-900 rounded-xl p-5 mt-6">
            <h2 className="font-semibold mb-2">
              Meeting Invitation
            </h2>

            <p className="text-sm text-gray-400 break-all mb-3">
              {shareUrl}
            </p>

            <button
              onClick={copyMeetingLink}
              className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg"
            >
              Copy Link
            </button>
          </section>
        )}

        {incomingCall && !connection && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <div className="bg-gray-900 rounded-xl p-6 w-full max-w-sm text-center">
              <h2 className="text-2xl font-bold mb-3">
                Incoming Call
              </h2>

              <p className="text-gray-400 mb-6">
                A user is trying to call you.
              </p>

              <div className="flex justify-center gap-4">
                <button
                  onClick={acceptCall}
                  disabled={loading}
                  className="bg-green-600 hover:bg-green-700 disabled:opacity-50 px-5 py-3 rounded-lg"
                >
                  Accept
                </button>

                <button
                  onClick={rejectCall}
                  disabled={loading}
                  className="bg-red-600 hover:bg-red-700 disabled:opacity-50 px-5 py-3 rounded-lg"
                >
                  Reject
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}