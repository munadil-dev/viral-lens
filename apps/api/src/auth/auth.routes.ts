import { Router } from "express";

import { login, logout, me, signup } from "./auth.controller";
import { requireUser } from "./sessions";

export const authRouter = Router();

authRouter.post("/signup", signup);
authRouter.post("/login", login);
authRouter.post("/logout", logout);
authRouter.get("/me", requireUser, me);
