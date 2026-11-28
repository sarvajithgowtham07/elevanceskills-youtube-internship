import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import users from "../Modals/Auth.js";

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      message: "Authentication required"
    });
  }

  const [scheme, token, ...extra] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token || extra.length > 0) {
    return res.status(401).json({
      message: "Invalid authorization header"
    });
  }

  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not configured");
    return res.status(500).json({
      message: "Server authentication configuration error"
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"]
    });

    if (!decoded.sub || !mongoose.Types.ObjectId.isValid(decoded.sub)) {
      return res.status(401).json({
        message: "Invalid authentication token"
      });
    }

    const user = await users.findById(decoded.sub).select("_id");

    if (!user) {
      return res.status(401).json({
        message: "Account no longer exists"
      });
    }

    req.user = { id: user._id.toString() };
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError" || error.name === "NotBeforeError") {
      return res.status(401).json({
        message: "Invalid or expired authentication token"
      });
    }

    console.error("Authentication middleware error:", error);
    return res.status(500).json({
      message: "Unable to verify authentication"
    });
  }
};

export default verifyToken;
