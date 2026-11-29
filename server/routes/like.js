import express from "express";
import { handlelike, getallLikedVideo } from "../controllers/like.js";
import verifyToken from "../middleware/authMiddleware.js";

const routes = express.Router();

routes.get("/", verifyToken, getallLikedVideo);
routes.post("/:videoId", verifyToken, handlelike);

export default routes;