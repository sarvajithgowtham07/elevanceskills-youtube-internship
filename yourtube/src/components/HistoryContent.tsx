
"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { MoreVertical, X, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

export default function HistoryContent() {
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { user } = useUser();

  useEffect(() => {
    if (!user) {
      setHistory([]);
      setLoading(false);
      return;
    }

    const loadHistory = async () => {
      setLoading(true);

      try {
        const response = await axiosInstance.get("/history");
        setHistory(response.data);
      } catch (error) {
        console.error("Error loading history:", error);
      } finally {
        setLoading(false);
      }
    };

    void loadHistory();
  }, [user]);

  const handleRemoveFromHistory = async (videoId: string) => {
    try {
      await axiosInstance.delete(`/history/${videoId}`);

      setHistory((previous) =>
        previous.filter((item) => item.videoid?._id !== videoId)
      );
    } catch (error) {
      console.error("Error removing from history:", error);
    }
  };

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.floor(seconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
    }

    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  };

  if (loading) {
    return <div>Loading history...</div>;
  }

  if (!user) {
    return (
      <div className="text-center py-12">
        <Clock className="w-16 h-16 mx-auto text-gray-400 mb-4" />
        <h2 className="text-xl font-semibold mb-2">
          Keep track of what you watch
        </h2>
        <p className="text-gray-600">
          Watch history isn't viewable when signed out.
        </p>
      </div>
    );
  }

  if (history.length === 0) {
    return (
      <div className="text-center py-12">
        <Clock className="w-16 h-16 mx-auto text-gray-400 mb-4" />
        <h2 className="text-xl font-semibold mb-2">No watch history yet</h2>
        <p className="text-gray-600">Videos you watch will appear here.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-gray-600">
          {history.length} videos
        </p>
      </div>

      <div className="space-y-4">
        {history.map((item) => {
          const watchedVideo = item.videoid;
          if (!watchedVideo) return null;

          const progress = Math.min(
            100,
            Math.max(0, item.completionPercentage || 0)
          );

          return (
            <div key={item._id} className="flex gap-4 group">
              <Link
                href={`/watch/${watchedVideo._id}`}
                className="flex-shrink-0"
              >
                <div className="relative w-40 aspect-video bg-gray-100 rounded overflow-hidden">
                  {watchedVideo.thumbnail ? (
                    <img
                      src={watchedVideo.thumbnail}
                      alt={watchedVideo.videotitle}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs">
                      Thumbnail unavailable
                    </div>
                  )}

                  {watchedVideo.duration > 0 && (
                    <span className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-1.5 py-0.5 rounded">
                      {formatDuration(watchedVideo.duration)}
                    </span>
                  )}

                  {progress > 0 && (
                    <div className="absolute bottom-0 left-0 w-full h-1 bg-gray-500/60">
                      <div
                        className="h-full bg-red-600"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  )}
                </div>
              </Link>

              <div className="flex-1 min-w-0">
                <Link href={`/watch/${watchedVideo._id}`}>
                  <h3 className="font-medium text-sm line-clamp-2 group-hover:text-blue-600 mb-1">
                    {watchedVideo.videotitle}
                  </h3>
                </Link>

                <p className="text-sm text-gray-600">
                  {watchedVideo.videochanel}
                </p>

                <p className="text-sm text-gray-600">
                  {(watchedVideo.views || 0).toLocaleString()} views
                  {watchedVideo.createdAt &&
                    ` • ${formatDistanceToNow(new Date(watchedVideo.createdAt))} ago`}
                </p>

                <p className="text-xs text-gray-500 mt-1">
                  {item.lastWatchedAt
                    ? `Watched ${formatDistanceToNow(new Date(item.lastWatchedAt))} ago`
                    : "Recently watched"}
                </p>

                {item.completed && (
                  <p className="text-xs text-green-600 mt-1">
                    Watched
                  </p>
                )}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="opacity-0 group-hover:opacity-100"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() =>
                      handleRemoveFromHistory(watchedVideo._id)
                    }
                  >
                    <X className="w-4 h-4 mr-2" />
                    Remove from watch history
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
      </div>
    </div>
  );
}
