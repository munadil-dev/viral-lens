import { Router } from "express";

import { chatLimit } from "../auth/rate-limit";
import { requireUser } from "../auth/sessions";
import { sendMessage } from "../chat/chat.controller";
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
conversationsRouter.post("/:id/messages", chatLimit, sendMessage);
