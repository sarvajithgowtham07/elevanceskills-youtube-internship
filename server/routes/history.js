
import express from "express";
import {
  getallhistoryVideo,
  handleview,
  saveProgress,
  getProgress,
  deleteHistory
} from "../controllers/history.js";
import verifyToken from "../middleware/authMiddleware.js";

const routes = express.Router();

routes.post("/views/:videoId", handleview);
routes.put("/progress/:videoId", verifyToken, saveProgress);
routes.get("/progress/:videoId", verifyToken, getProgress);
routes.get("/", verifyToken, getallhistoryVideo);
routes.delete("/:videoId", verifyToken, deleteHistory);

export default routes;
