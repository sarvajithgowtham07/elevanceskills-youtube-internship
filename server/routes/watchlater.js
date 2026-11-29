import express from "express";
import {
  getallwatchlater,
  handlewatchlater,
} from "../controllers/watchlater.js";
import verifyToken from "../Middlewares/authMiddleware.js";

const routes = express.Router();

routes.get("/", verifyToken, getallwatchlater);
routes.post("/:videoId", verifyToken, handlewatchlater);

export default routes;
