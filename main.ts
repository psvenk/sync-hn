import { type Context, Hono } from "jsr:@hono/hono";
import { HTTPException } from "jsr:@hono/hono/http-exception";
import web from "./concepts/Web.ts";

const app = new Hono();

async function makeRequest(method: string, input: unknown) {
    const response = await web.request({ method, ...input });
    if ("body" in response) return response.body;
    if ("error" in response) {
        console.log("response", response);
        throw new HTTPException(response.code, { message: response.error });
    }
}

function getToken(ctx: Context) {
    const header = ctx.req.header("Authorization");
    if (header === undefined) {
        throw new HTTPException(401);
    }
    return header.slice("Token ".length);
}

app.get("/register", async (ctx) => {
    const response = await makeRequest("register", {
        username: "psvenk",
        password: "password123",
    });
    return ctx.json(response);
});

app.get("/login", async (ctx) => {
    const response = await makeRequest("login", {
        username: "psvenk",
        password: "password123",
    });
    return ctx.json(response);
});

/*
app.post("/users", async (ctx) => {
    const { user: { username, email, password } } = await ctx.req.json();
    // const response = await api.request({
    //     method: "register",
    //     username,
    //     email,
    //     password,
    // });
    const response = await makeRequest("register", {
        username,
        email,
        password,
    });
    return ctx.json(response);
});

app.post("/users/login", async (ctx) => {
    const { user: { email, password } } = await ctx.req.json();
    const response = await makeRequest("login", { email, password });
    return ctx.json(response);
});

app.put("/user", async (ctx) => {
    const token = getToken(ctx);
    const { user: { email, password, bio, image, username } } = await ctx.req
        .json();
    const response = await makeRequest(
        "user_update",
        { token, username, email, password, bio, image },
    );
    return ctx.json(response);
});

app.get("/user", async (ctx) => {
    const token = getToken(ctx);
    const response = await makeRequest("get_user", { token });
    return ctx.json(response);
});
*/

app.post("*", async (ctx) => {
    console.dir(ctx.req, { depth: null });
    const body = await ctx.req.json();
    return ctx.json(body);
});

Deno.serve(app.fetch);
