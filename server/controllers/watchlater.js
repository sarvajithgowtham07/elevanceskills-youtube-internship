import watchlater from "../Modals/watchlater.js";

export const handlewatchlater = async (req, res) => {
  const userId = req.user.id;
  const { videoId } = req.params;

  try {
    const existingWatchLater = await watchlater.findOne({
      viewer: userId,
      videoid: videoId,
    });

    if (existingWatchLater) {
      await watchlater.findByIdAndDelete(existingWatchLater._id);
      return res.status(200).json({ watchlater: false });
    }

    await watchlater.create({ viewer: userId, videoid: videoId });
    return res.status(200).json({ watchlater: true });
  } catch (error) {
    console.error("error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};

export const getallwatchlater = async (req, res) => {
  const userId = req.user.id;

  try {
    const watchlatervideo = await watchlater
      .find({ viewer: userId })
      .populate({
        path: "videoid",
        model: "videofiles",
      })
      .exec();

    return res.status(200).json(watchlatervideo);
  } catch (error) {
    console.error("error:", error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};
