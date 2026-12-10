import { Router } from "express";

import { login, logout, me, signup } from "./auth.controller";
import { authIpLimit, loginEmailLimit } from "./rate-limit";
import { requireUser } from "./sessions";

export const authRouter = Router();

authRouter.post("/signup", authIpLimit, signup);
authRouter.post("/login", authIpLimit, loginEmailLimit, login);
authRouter.post("/logout", logout);
authRouter.get("/me", requireUser, me);
