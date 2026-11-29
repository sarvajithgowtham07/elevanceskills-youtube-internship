
import mongoose from "mongoose";
import video from "../Modals/video.js";
import history from "../Modals/history.js";

const configuredThreshold = Number(process.env.VIDEO_COMPLETION_THRESHOLD ?? 95);

const completionThreshold =
  Number.isFinite(configuredThreshold) &&
  configuredThreshold >= 0 &&
  configuredThreshold <= 100
    ? configuredThreshold
    : 95;

export const handleview = async (req, res) => {
  const { videoId } = req.params;

  try {
    if (!mongoose.isValidObjectId(videoId)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }

    await video.findByIdAndUpdate(videoId, { $inc: { views: 1 } });
    return res.status(200).json({ view: true });
  } catch (error) {
    console.error("View error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const saveProgress = async (req, res) => {
  const userId = req.user.id;
  const { currentTime, duration } = req.body;
  const { videoId } = req.params;

  try {
    if (
      !mongoose.isValidObjectId(videoId) ||
      !Number.isFinite(currentTime) ||
      !Number.isFinite(duration) ||
      currentTime < 0 ||
      duration <= 0
    ) {
      return res.status(400).json({ message: "Invalid progress data" });
    }

    const safeCurrentTime = Math.min(currentTime, duration);
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const videoObjectId = new mongoose.Types.ObjectId(videoId);

    const progress = await history.findOneAndUpdate(
      { viewer: userObjectId, videoid: videoObjectId },
      [
        {
          $set: {
            viewer: userObjectId,
            videoid: videoObjectId,
            currentTime: {
              $max: [
                { $ifNull: ["$currentTime", 0] },
                safeCurrentTime
              ]
            },
            duration,
            lastWatchedAt: new Date()
          }
        },
        {
          $set: {
            completionPercentage: {
              $min: [
                100,
                {
                  $round: [
                    {
                      $multiply: [
                        { $divide: ["$currentTime", duration] },
                        100
                      ]
                    },
                    0
                  ]
                }
              ]
            }
          }
        },
        {
          $set: {
            completed: {
              $gte: ["$completionPercentage", completionThreshold]
            }
          }
        }
      ],
      { upsert: true, new: true }
    );

    return res.status(200).json({ success: true, progress });
  } catch (error) {
    console.error("Progress save error:", error);
    return res.status(500).json({ message: "Unable to save progress" });
  }
};

export const getProgress = async (req, res) => {
  const userId = req.user.id;
  const { videoId } = req.params;

  try {
    if (!mongoose.isValidObjectId(videoId)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }

    const progress = await history.findOne({
      viewer: userId,
      videoid: videoId
    });

    return res.status(200).json({
      success: true,
      progress: progress || null
    });
  } catch (error) {
    console.error("Progress fetch error:", error);
    return res.status(500).json({ message: "Unable to fetch progress" });
  }
};

export const getallhistoryVideo = async (req, res) => {
  try {
    const historyVideos = await history
      .find({ viewer: req.user.id })
      .populate({
        path: "videoid",
        model: "videofiles"
      })
      .sort({ lastWatchedAt: -1 })
      .exec();

    return res.status(200).json(
      historyVideos.filter((item) => item.videoid)
    );
  } catch (error) {
    console.error("Get history error:", error);
    return res.status(500).json({ message: "Unable to fetch history" });
  }
};

export const deleteHistory = async (req, res) => {
  const userId = req.user.id;
  const { videoId } = req.params;

  try {
    if (!mongoose.isValidObjectId(videoId)) {
      return res.status(400).json({ message: "Invalid video ID" });
    }

    await history.findOneAndDelete({
      viewer: userId,
      videoid: videoId
    });

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Delete history error:", error);
    return res.status(500).json({ message: "Unable to remove history" });
  }
};
