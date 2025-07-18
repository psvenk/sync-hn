// Import concepts
import { User, PasswordAuthentication, Session, Post, Comment, Vote, Karma, Theme } from "./concepts.ts";

export const concepts = {
    "User": User,
    "PasswordAuthentication": PasswordAuthentication,
    "Session": Session,
    "Post": Post,
    "Comment": Comment,
    "Vote": Vote,
    "Karma": Karma,
    "Theme": Theme,
};

export const genericParams = {
    "User": ["user"],
    "PasswordAuthentication": ["user"],
    "Session": ["session", "user"],
    "Post": ["post", "contents", "author"],
    "Comment": ["comment", "parent", "user"],
    "Vote": ["vote", "comment", "user"],
    "Karma": ["user"],
    "Theme": ["user"],
    "Web": ["request"],
};
