import { Router } from "express";

import { requireUser } from "../auth/sessions";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
} from "./conversations.controller";

export const conversationsRouter = Router();

conversationsRouter.use(requireUser);

conversationsRouter.get("/", listConversations);
conversationsRouter.post("/", createConversation);
conversationsRouter.get("/:id", getConversation);
conversationsRouter.patch("/:id", renameConversation);
conversationsRouter.delete("/:id", deleteConversation);
