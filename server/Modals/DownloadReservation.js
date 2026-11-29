import mongoose from "mongoose";

const downloadReservationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "user",
    required: true
  },
  videoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "videofiles",
    required: true
  },
  expiresAt: {
    type: Date,
    required: true
  }
}, { timestamps: true });

downloadReservationSchema.index(
  { userId: 1, videoId: 1 },
  { unique: true }
);

downloadReservationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

export default mongoose.model("DownloadReservation", downloadReservationSchema);
