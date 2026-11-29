import express from "express";
import {
  getallhistoryVideo,
  handlehistory,
  handleview,
  saveProgress,
  getProgress,
} from "../controllers/history.js";
import verifyToken from "../Middlewares/authMiddleware.js";

const routes = express.Router();

routes.put("/progress/:videoId", verifyToken, saveProgress);
routes.get("/progress/:videoId", verifyToken, getProgress);
routes.get("/", verifyToken, getallhistoryVideo);
routes.post("/views/:videoId", handleview);
routes.post("/:videoId", verifyToken, handlehistory);

export default routes;
