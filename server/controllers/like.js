import mongoose from "mongoose";
import video from "../Modals/video.js";
import like from "../Modals/like.js";

export const handlelike = async (req, res) => {
  const userId = req.user.id;
  const { videoId } = req.params;

  if (!mongoose.isValidObjectId(videoId)) {
    return res.status(400).json({ message: "Invalid video ID" });
  }

  const session = await mongoose.startSession();
  let liked;

  try {
    await session.withTransaction(async () => {
      const existingLike = await like.findOne({
        viewer: userId,
        videoid: videoId
      }).session(session);

      if (existingLike) {
        await like.deleteOne({ _id: existingLike._id }, { session });
        await video.findByIdAndUpdate(
          videoId,
          { $inc: { Like: -1 } },
          { session }
        );
        liked = false;
      } else {
        await like.create(
          [{ viewer: userId, videoid: videoId }],
          { session }
        );
        await video.findByIdAndUpdate(
          videoId,
          { $inc: { Like: 1 } },
          { session }
        );
        liked = true;
      }
    });

    return res.status(200).json({ liked });
  } catch (error) {
    console.error("Like error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  } finally {
    await session.endSession();
  }
};