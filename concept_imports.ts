// Import concepts
import { User } from "./concepts/User.ts";
import { Profile } from "./concepts/Profile.ts";
import { JWT } from "./concepts/JWT.ts";
import { Password } from "./concepts/Password.ts";

export const concepts = {
    "User": User,
    "Profile": Profile,
    "JWT": JWT,
    "Password": Password,
};

export const genericParams = {
    "User": ["user"],
    "Web": ["request"],
    "Profile": ["profile", "user"],
    "JWT": ["user"],
    "Password": ["user"],
};
