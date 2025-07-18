import { DataFactory, Store } from "npm:n3";
import { createHash } from "jsr:@std/crypto/crypto";

const { namedNode, literal, quad } = DataFactory;

// Helper function to create UUIDs
function generateUUID(): string {
  return crypto.randomUUID();
}

// Helper function to hash passwords
async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

// Helper function to validate email
function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Helper function to validate username
function isValidUsername(username: string): boolean {
  return username.length >= 3 && username.length <= 30 && /^[a-zA-Z0-9_-]+$/.test(username);
}

// Helper function to validate password
function isValidPassword(password: string): boolean {
  return password.length >= 8;
}

/**
 * User concept implementation
 * Actions: register, update
 * Purpose: To manage user registration, profile updates, and authentication
 */
export class User {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  private findUserByUsername(username: string): string | null {
    const quads = this.store.getQuads(
      null,
      this.createPredicate("username"),
      literal(username),
      namedNode(this.graphIRI)
    );
    return quads.length > 0 ? quads[0].subject.value.split("/").pop()! : null;
  }

  /**
   * register [ user: U ; username: string ] => [ user: U ]
   * register [ user: U ; username: string ] => [ error: string ]
   */
  register(input: { user: string; username: string }): { user: string } | { error: string } {
    if (!isValidUsername(input.username)) {
      return { error: "Username must be 3-30 characters and contain only letters, numbers, hyphens, and underscores" };
    }

    if (this.findUserByUsername(input.username)) {
      return { error: "Username already exists" };
    }

    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Associate user with users set
    this.store.addQuad(quad(userNode, this.createPredicate("users"), userNode, graph));
    
    // Associate username with user
    this.store.addQuad(quad(userNode, this.createPredicate("username"), literal(input.username), graph));

    return { user: input.user };
  }

  /**
   * update [ user: U ; email: option string ; bio: option string ] => [ user: U ]
   * update [ user: U ; email: option string ; bio: option string ] => [ error: string ]
   */
  update(input: { user: string; email?: string; bio?: string }): { user: string } | { error: string } {
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Check if user exists
    const userExists = this.store.getQuads(userNode, this.createPredicate("users"), null, graph).length > 0;
    if (!userExists) {
      return { error: "User not found" };
    }

    // Validate email if provided
    if (input.email !== undefined && input.email !== null && !isValidEmail(input.email)) {
      return { error: "Invalid email format" };
    }

    // Update email if provided
    if (input.email !== undefined) {
      // Remove existing email
      this.store.removeQuads(this.store.getQuads(userNode, this.createPredicate("email"), null, graph));
      
      if (input.email !== null) {
        this.store.addQuad(quad(userNode, this.createPredicate("email"), literal(input.email), graph));
      }
    }

    // Update bio if provided
    if (input.bio !== undefined) {
      // Remove existing bio
      this.store.removeQuads(this.store.getQuads(userNode, this.createPredicate("bio"), null, graph));
      
      if (input.bio !== null) {
        this.store.addQuad(quad(userNode, this.createPredicate("bio"), literal(input.bio), graph));
      }
    }

    return { user: input.user };
  }
}

/**
 * PasswordAuthentication concept implementation
 * Actions: register, authenticate, update
 * Purpose: To handle secure password storage and verification
 */
export class PasswordAuthentication {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  /**
   * register [ user: U ; password: string ] => [ user: U ]
   * register [ user: U ; password: string ] => [ error: string ]
   */
  async register(input: { user: string; password: string }): Promise<{ user: string } | { error: string }> {
    if (!isValidPassword(input.password)) {
      return { error: "Password must be at least 8 characters long" };
    }

    const passwordHash = await hashPassword(input.password);
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    this.store.addQuad(quad(userNode, this.createPredicate("passwordHash"), literal(passwordHash), graph));
    this.store.addQuad(quad(userNode, this.createPredicate("loggedIn"), literal("false"), graph));

    return { user: input.user };
  }

  /**
   * authenticate [ user: U ; password: string ] => [ user: U ]
   * authenticate [ user: U ; password: string ] => [ error: string ]
   */
  async authenticate(input: { user: string; password: string }): Promise<{ user: string } | { error: string }> {
      console.log(`USER: ${input.user}`);
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    const passwordHashQuads = this.store.getQuads(userNode, this.createPredicate("passwordHash"), null, graph);
    if (passwordHashQuads.length === 0) {
      return { error: "User not found" };
    }

    const storedHash = passwordHashQuads[0].object.value;
    const inputHash = await hashPassword(input.password);

    if (storedHash !== inputHash) {
      return { error: "Invalid password" };
    }

    // Set loggedIn to true
    this.store.removeQuads(this.store.getQuads(userNode, this.createPredicate("loggedIn"), null, graph));
    this.store.addQuad(quad(userNode, this.createPredicate("loggedIn"), literal("true"), graph));

    return { user: input.user };
  }

  /**
   * update [ user: U ; current: string ; new: string ] => [ user: U ]
   * update [ user: U ; current: string ; new: string ] => [ error: string ]
   */
  async update(input: { user: string; current: string; new: string }): Promise<{ user: string } | { error: string }> {
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Verify current password
    const passwordHashQuads = this.store.getQuads(userNode, this.createPredicate("passwordHash"), null, graph);
    if (passwordHashQuads.length === 0) {
      return { error: "User not found" };
    }

    const storedHash = passwordHashQuads[0].object.value;
    const currentHash = await hashPassword(input.current);

    if (storedHash !== currentHash) {
      return { error: "Current password is incorrect" };
    }

    if (!isValidPassword(input.new)) {
      return { error: "New password must be at least 8 characters long" };
    }

    // Update password hash
    const newHash = await hashPassword(input.new);
    this.store.removeQuads(passwordHashQuads);
    this.store.addQuad(quad(userNode, this.createPredicate("passwordHash"), literal(newHash), graph));

    return { user: input.user };
  }
}

/**
 * Session concept implementation
 * Actions: create, update, terminate
 * Purpose: To manage user sessions
 */
export class Session {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createSessionNode(sessionId: string) {
    return namedNode(`${this.conceptIRI}session/${sessionId}`);
  }

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  /**
   * create [ user: U ; expiry: datetime ] => [ session: S ]
   */
  create(input: { user: string; expiry: string }): { session: string } {
    const sessionId = generateUUID();
    const sessionNode = this.createSessionNode(sessionId);
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    this.store.addQuad(quad(sessionNode, this.createPredicate("sessions"), sessionNode, graph));
    this.store.addQuad(quad(sessionNode, this.createPredicate("user"), userNode, graph));
    this.store.addQuad(quad(sessionNode, this.createPredicate("expiry"), literal(input.expiry), graph));

    return { session: sessionId };
  }

  /**
   * update [ session: S ; expiry: datetime ] => [ session: S ]
   */
  update(input: { session: string; expiry: string }): { session: string } {
    const sessionNode = this.createSessionNode(input.session);
    const graph = namedNode(this.graphIRI);

    // Remove existing expiry
    this.store.removeQuads(this.store.getQuads(sessionNode, this.createPredicate("expiry"), null, graph));
    
    // Add new expiry
    this.store.addQuad(quad(sessionNode, this.createPredicate("expiry"), literal(input.expiry), graph));

    return { session: input.session };
  }

  /**
   * terminate [ session: S ] => [ user: U ]
   */
  terminate(input: { session: string }): { user: string } {
    const sessionNode = this.createSessionNode(input.session);
    const graph = namedNode(this.graphIRI);

    // Get user before removing session
    const userQuads = this.store.getQuads(sessionNode, this.createPredicate("user"), null, graph);
    const userId = userQuads.length > 0 ? userQuads[0].object.value.split("/").pop()! : "";

    // Remove all session quads
    this.store.removeQuads(this.store.getQuads(sessionNode, null, null, graph));

    return { user: userId };
  }
}

/**
 * Post concept implementation
 * Actions: create, update, delete
 * Purpose: To manage top-level news posts made by users
 */
export class Post {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createPostNode(postId: string) {
    return namedNode(`${this.conceptIRI}post/${postId}`);
  }

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  /**
   * create [ author: U ; title: string ; contents: C ] => [ post: P ]
   */
  create(input: { author: string; title: string; contents: string }): { post: string } {
    const postId = generateUUID();
    const postNode = this.createPostNode(postId);
    const authorNode = this.createUserNode(input.author);
    const graph = namedNode(this.graphIRI);
    const timestamp = new Date().toISOString();

    this.store.addQuad(quad(postNode, this.createPredicate("posts"), postNode, graph));
    this.store.addQuad(quad(postNode, this.createPredicate("title"), literal(input.title), graph));
    this.store.addQuad(quad(postNode, this.createPredicate("content"), literal(input.contents), graph));
    this.store.addQuad(quad(postNode, this.createPredicate("author"), authorNode, graph));
    this.store.addQuad(quad(postNode, this.createPredicate("timestamp"), literal(timestamp), graph));

    return { post: postId };
  }

  /**
   * update [ post: P ; contents: C ] => [ post: P ]
   * update [ post: P ; contents: C ] => [ error: string ]
   */
  update(input: { post: string; contents: string; user?: string }): { post: string } | { error: string } {
    const postNode = this.createPostNode(input.post);
    const graph = namedNode(this.graphIRI);

    // Check if post exists
    const postExists = this.store.getQuads(postNode, this.createPredicate("posts"), null, graph).length > 0;
    if (!postExists) {
      return { error: "Post not found" };
    }

    // Check if user is the author (simplified - assumes user is provided)
    if (input.user) {
      const authorQuads = this.store.getQuads(postNode, this.createPredicate("author"), null, graph);
      if (authorQuads.length === 0 || !authorQuads[0].object.value.includes(input.user)) {
        return { error: "User is not the author of this post" };
      }
    }

    // Check if post is within 2 hours (simplified check)
    const timestampQuads = this.store.getQuads(postNode, this.createPredicate("timestamp"), null, graph);
    if (timestampQuads.length > 0) {
      const postTime = new Date(timestampQuads[0].object.value);
      const now = new Date();
      const twoHours = 2 * 60 * 60 * 1000; // 2 hours in milliseconds
      
      if (now.getTime() - postTime.getTime() > twoHours) {
        return { error: "Post is too old to edit (more than 2 hours)" };
      }
    }

    // Update contents
    this.store.removeQuads(this.store.getQuads(postNode, this.createPredicate("content"), null, graph));
    this.store.addQuad(quad(postNode, this.createPredicate("content"), literal(input.contents), graph));

    return { post: input.post };
  }

  /**
   * delete [ post: P ] => [ author: U ]
   * delete [ post: P ] => [ error: string ]
   */
  delete(input: { post: string; user?: string }): { author: string } | { error: string } {
    const postNode = this.createPostNode(input.post);
    const graph = namedNode(this.graphIRI);

    // Get author before deleting
    const authorQuads = this.store.getQuads(postNode, this.createPredicate("author"), null, graph);
    if (authorQuads.length === 0) {
      return { error: "Post not found" };
    }

    const authorId = authorQuads[0].object.value.split("/").pop()!;

    // Check if user is the author
    if (input.user && !authorQuads[0].object.value.includes(input.user)) {
      return { error: "User is not the author of this post" };
    }

    // Remove all post quads
    this.store.removeQuads(this.store.getQuads(postNode, null, null, graph));

    return { author: authorId };
  }
}

/**
 * Comment concept implementation
 * Actions: create, update, delete
 * Purpose: To manage comments on posts (top-level descriptions or replies)
 */
export class Comment {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createCommentNode(commentId: string) {
    return namedNode(`${this.conceptIRI}comment/${commentId}`);
  }

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPostNode(postId: string) {
    return namedNode(`${this.conceptIRI}post/${postId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  /**
   * create [ user: U ; parent: C | P ; contents: string ] => [ comment: C ]
   */
  create(input: { user: string; parent: string; contents: string; parentType: "comment" | "post" }): { comment: string } {
    const commentId = generateUUID();
    const commentNode = this.createCommentNode(commentId);
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);
    const timestamp = new Date().toISOString();

    let parentNode;
    let rootNode;

    if (input.parentType === "post") {
      parentNode = this.createPostNode(input.parent);
      rootNode = parentNode;
    } else {
      parentNode = this.createCommentNode(input.parent);
      // Get root from parent comment
      const parentRootQuads = this.store.getQuads(parentNode, this.createPredicate("root"), null, graph);
      rootNode = parentRootQuads.length > 0 ? parentRootQuads[0].object : parentNode;
    }

    this.store.addQuad(quad(commentNode, this.createPredicate("comments"), commentNode, graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("text"), literal(input.contents), graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("author"), userNode, graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("parent"), parentNode, graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("root"), rootNode, graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("timestamp"), literal(timestamp), graph));

    return { comment: commentId };
  }

  /**
   * update [ comment: C ; text: string ] => [ comment: C ]
   * update [ comment: C ; text: string ] => [ error: string ]
   */
  update(input: { comment: string; text: string; user?: string }): { comment: string } | { error: string } {
    const commentNode = this.createCommentNode(input.comment);
    const graph = namedNode(this.graphIRI);

    // Check if comment exists
    const commentExists = this.store.getQuads(commentNode, this.createPredicate("comments"), null, graph).length > 0;
    if (!commentExists) {
      return { error: "Comment not found" };
    }

    // Check if user is the author
    if (input.user) {
      const authorQuads = this.store.getQuads(commentNode, this.createPredicate("author"), null, graph);
      if (authorQuads.length === 0 || !authorQuads[0].object.value.includes(input.user)) {
        return { error: "User is not the author of this comment" };
      }
    }

    // Update text
    this.store.removeQuads(this.store.getQuads(commentNode, this.createPredicate("text"), null, graph));
    this.store.addQuad(quad(commentNode, this.createPredicate("text"), literal(input.text), graph));

    return { comment: input.comment };
  }

  /**
   * delete [ comment: C ] => [ user: U ]
   * delete [ comment: C ] => [ error: string ]
   */
  delete(input: { comment: string; user?: string }): { user: string } | { error: string } {
    const commentNode = this.createCommentNode(input.comment);
    const graph = namedNode(this.graphIRI);

    // Get author before deleting
    const authorQuads = this.store.getQuads(commentNode, this.createPredicate("author"), null, graph);
    if (authorQuads.length === 0) {
      return { error: "Comment not found" };
    }

    const authorId = authorQuads[0].object.value.split("/").pop()!;

    // Check if user is the author
    if (input.user && !authorQuads[0].object.value.includes(input.user)) {
      return { error: "User is not the author of this comment" };
    }

    // Remove all comment quads
    this.store.removeQuads(this.store.getQuads(commentNode, null, null, graph));

    return { user: authorId };
  }
}

/**
 * Vote concept implementation
 * Actions: upvote, downvote, unvote
 * Purpose: To handle voting on comments (including top-level comments of posts)
 */
export class Vote {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createVoteNode(voteId: string) {
    return namedNode(`${this.conceptIRI}vote/${voteId}`);
  }

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createCommentNode(commentId: string) {
    return namedNode(`${this.conceptIRI}comment/${commentId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  private findUserVote(userId: string, commentId: string): string | null {
    const userNode = this.createUserNode(userId);
    const commentNode = this.createCommentNode(commentId);
    const graph = namedNode(this.graphIRI);

    const voteQuads = this.store.getQuads(null, this.createPredicate("author"), userNode, graph);
    
    for (const voteQuad of voteQuads) {
      const voteNode = voteQuad.subject;
      const commentQuads = this.store.getQuads(commentNode, this.createPredicate("votes"), voteNode, graph);
      if (commentQuads.length > 0) {
        return voteNode.value.split("/").pop()!;
      }
    }
    
    return null;
  }

  /**
   * upvote [ user: U ; comment: C ] => [ vote: V ]
   */
  upvote(input: { user: string; comment: string }): { vote: string } {
    const userNode = this.createUserNode(input.user);
    const commentNode = this.createCommentNode(input.comment);
    const graph = namedNode(this.graphIRI);

    const existingVoteId = this.findUserVote(input.user, input.comment);
    
    if (existingVoteId) {
      // Update existing vote
      const voteNode = this.createVoteNode(existingVoteId);
      this.store.removeQuads(this.store.getQuads(voteNode, this.createPredicate("value"), null, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("value"), literal("+1"), graph));
      return { vote: existingVoteId };
    } else {
      // Create new vote
      const voteId = generateUUID();
      const voteNode = this.createVoteNode(voteId);
      
      this.store.addQuad(quad(commentNode, this.createPredicate("votes"), voteNode, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("author"), userNode, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("value"), literal("+1"), graph));
      
      return { vote: voteId };
    }
  }

  /**
   * downvote [ user: U ; comment: C ] => [ vote: V ]
   */
  downvote(input: { user: string; comment: string }): { vote: string } {
    const userNode = this.createUserNode(input.user);
    const commentNode = this.createCommentNode(input.comment);
    const graph = namedNode(this.graphIRI);

    const existingVoteId = this.findUserVote(input.user, input.comment);
    
    if (existingVoteId) {
      // Update existing vote
      const voteNode = this.createVoteNode(existingVoteId);
      this.store.removeQuads(this.store.getQuads(voteNode, this.createPredicate("value"), null, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("value"), literal("-1"), graph));
      return { vote: existingVoteId };
    } else {
      // Create new vote
      const voteId = generateUUID();
      const voteNode = this.createVoteNode(voteId);
      
      this.store.addQuad(quad(commentNode, this.createPredicate("votes"), voteNode, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("author"), userNode, graph));
      this.store.addQuad(quad(voteNode, this.createPredicate("value"), literal("-1"), graph));
      
      return { vote: voteId };
    }
  }

  /**
   * unvote [ user: U ; comment: C ] => [ user: U ]
   */
  unvote(input: { user: string; comment: string }): { user: string } {
    const commentNode = this.createCommentNode(input.comment);
    const graph = namedNode(this.graphIRI);

    const existingVoteId = this.findUserVote(input.user, input.comment);
    
    if (existingVoteId) {
      const voteNode = this.createVoteNode(existingVoteId);
      
      // Remove vote from comment's votes
      this.store.removeQuads(this.store.getQuads(commentNode, this.createPredicate("votes"), voteNode, graph));
      
      // Remove all vote quads
      this.store.removeQuads(this.store.getQuads(voteNode, null, null, graph));
    }

    return { user: input.user };
  }
}

/**
 * Karma concept implementation
 * Actions: update, permit
 * Purpose: To track and update user karma
 */
export class Karma {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  /**
   * update [ user: U ; delta: int ] => [ user: U ]
   */
  update(input: { user: string; delta: number }): { user: string } {
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Get current karma
    const karmaQuads = this.store.getQuads(userNode, this.createPredicate("karma"), null, graph);
    const currentKarma = karmaQuads.length > 0 ? parseInt(karmaQuads[0].object.value) : 0;
    
    // Calculate new karma
    const newKarma = currentKarma + input.delta;

    // Remove existing karma
    this.store.removeQuads(karmaQuads);
    
    // Add new karma
    this.store.addQuad(quad(userNode, this.createPredicate("karma"), literal(newKarma.toString()), graph));

    return { user: input.user };
  }

  /**
   * permit [ user: U ; required: int ] => [ user: U ]
   * permit [ user: U ; required: int ] => [ error: string ]
   */
  permit(input: { user: string; required: number }): { user: string } | { error: string } {
    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Get current karma
    const karmaQuads = this.store.getQuads(userNode, this.createPredicate("karma"), null, graph);
    const currentKarma = karmaQuads.length > 0 ? parseInt(karmaQuads[0].object.value) : 0;

    if (currentKarma < input.required) {
      return { error: `Insufficient karma. Required: ${input.required}, Current: ${currentKarma}` };
    }

    return { user: input.user };
  }
}

/**
 * Theme concept implementation
 * Actions: changeTheme
 * Purpose: To allow users to customize the look and feel of Hacker News
 */
export class Theme {
  constructor(
    private conceptIRI: string,
    private graphIRI: string,
    private store: Store
  ) {}

  private createUserNode(userId: string) {
    return namedNode(`${this.conceptIRI}user/${userId}`);
  }

  private createPredicate(property: string) {
    return namedNode(`${this.conceptIRI}${property}`);
  }

  private isValidTheme(theme: string): boolean {
    return ["light", "dark", "custom"].includes(theme);
  }

  /**
   * changeTheme [ user: U ; theme: string ] => [ user: U ]
   * changeTheme [ user: U ; theme: string ] => [ error: string ]
   */
  changeTheme(input: { user: string; theme: string }): { user: string } | { error: string } {
    if (!this.isValidTheme(input.theme)) {
      return { error: "Invalid theme. Must be 'light', 'dark', or 'custom'" };
    }

    const userNode = this.createUserNode(input.user);
    const graph = namedNode(this.graphIRI);

    // Remove existing theme
    this.store.removeQuads(this.store.getQuads(userNode, this.createPredicate("theme"), null, graph));
    
    // Add new theme
    this.store.addQuad(quad(userNode, this.createPredicate("theme"), literal(input.theme), graph));

    return { user: input.user };
  }
}

// Test suite - runs when file is executed as main
if (import.meta.main) {
  console.log("Running Hacker News Concepts Tests...\n");

  const store = new Store();
  const conceptIRI = "https://hackernews.com/concepts/";
  const graphIRI = "https://hackernews.com/graph/";

  // Initialize concepts
  const user = new User(conceptIRI, graphIRI, store);
  const passwordAuth = new PasswordAuthentication(conceptIRI, graphIRI, store);
  const session = new Session(conceptIRI, graphIRI, store);
  const post = new Post(conceptIRI, graphIRI, store);
  const comment = new Comment(conceptIRI, graphIRI, store);
  const vote = new Vote(conceptIRI, graphIRI, store);
  const karma = new Karma(conceptIRI, graphIRI, store);
  const theme = new Theme(conceptIRI, graphIRI, store);

  // Test 1: User Registration and Update
  console.log("=== Test 1: User Registration and Update ===");
  
  const userId = generateUUID();
  const userRegisterInput = { user: userId, username: "psvenk" };
  const userRegisterResult = user.register(userRegisterInput);
  console.log("User register input:", userRegisterInput);
  console.log("User register result:", userRegisterResult);

  const userUpdateInput = { user: userId, email: "psvenk@example.com", bio: "software engineer" };
  const userUpdateResult = user.update(userUpdateInput);
  console.log("User update input:", userUpdateInput);
  console.log("User update result:", userUpdateResult);

  // Test duplicate username
  const duplicateUserId = generateUUID();
  const duplicateResult = user.register({ user: duplicateUserId, username: "psvenk" });
  console.log("Duplicate username test:", duplicateResult);

  // Test 2: Password Authentication
  console.log("\n=== Test 2: Password Authentication ===");
  
  const passwordRegisterInput = { user: userId, password: "secret123" };
  const passwordRegisterResult = await passwordAuth.register(passwordRegisterInput);
  console.log("Password register input:", passwordRegisterInput);
  console.log("Password register result:", passwordRegisterResult);

  const authInput = { user: userId, password: "secret123" };
  const authResult = await passwordAuth.authenticate(authInput);
  console.log("Authentication input:", authInput);
  console.log("Authentication result:", authResult);

  // Test wrong password
  const wrongAuthResult = await passwordAuth.authenticate({ user: userId, password: "wrongpassword" });
  console.log("Wrong password test:", wrongAuthResult);

  // Test 3: Session Management
  console.log("\n=== Test 3: Session Management ===");
  
  const sessionCreateInput = { user: userId, expiry: new Date(Date.now() + 3600000).toISOString() };
  const sessionCreateResult = session.create(sessionCreateInput);
  console.log("Session create input:", sessionCreateInput);
  console.log("Session create result:", sessionCreateResult);

  const sessionId = sessionCreateResult.session;
  const sessionUpdateInput = { session: sessionId, expiry: new Date(Date.now() + 7200000).toISOString() };
  const sessionUpdateResult = session.update(sessionUpdateInput);
  console.log("Session update input:", sessionUpdateInput);
  console.log("Session update result:", sessionUpdateResult);

  // Test 4: Post Creation and Management
  console.log("\n=== Test 4: Post Creation and Management ===");
  
  const postCreateInput = { author: userId, title: "Breaking News", contents: "This is breaking news content" };
  const postCreateResult = post.create(postCreateInput);
  console.log("Post create input:", postCreateInput);
  console.log("Post create result:", postCreateResult);

  const postId = postCreateResult.post;
  const postUpdateInput = { post: postId, contents: "Updated breaking news content", user: userId };
  const postUpdateResult = post.update(postUpdateInput);
  console.log("Post update input:", postUpdateInput);
  console.log("Post update result:", postUpdateResult);

  // Test 5: Comment System
  console.log("\n=== Test 5: Comment System ===");
  
  const commentCreateInput = { user: userId, parent: postId, contents: "Great post!", parentType: "post" as const };
  const commentCreateResult = comment.create(commentCreateInput);
  console.log("Comment create input:", commentCreateInput);
  console.log("Comment create result:", commentCreateResult);

  const commentId = commentCreateResult.comment;
  const commentUpdateInput = { comment: commentId, text: "Amazing post!", user: userId };
  const commentUpdateResult = comment.update(commentUpdateInput);
  console.log("Comment update input:", commentUpdateInput);
  console.log("Comment update result:", commentUpdateResult);

  // Test reply to comment
  const replyCreateInput = { user: userId, parent: commentId, contents: "I agree!", parentType: "comment" as const };
  const replyCreateResult = comment.create(replyCreateInput);
  console.log("Reply create input:", replyCreateInput);
  console.log("Reply create result:", replyCreateResult);

  // Test 6: Voting System
  console.log("\n=== Test 6: Voting System ===");
  
  const upvoteInput = { user: userId, comment: commentId };
  const upvoteResult = vote.upvote(upvoteInput);
  console.log("Upvote input:", upvoteInput);
  console.log("Upvote result:", upvoteResult);

  const downvoteInput = { user: userId, comment: commentId };
  const downvoteResult = vote.downvote(downvoteInput);
  console.log("Downvote input:", downvoteInput);
  console.log("Downvote result:", downvoteResult);

  // Test 7: Karma System
  console.log("\n=== Test 7: Karma System ===");
  
  const karmaUpdateInput = { user: userId, delta: 5 };
  const karmaUpdateResult = karma.update(karmaUpdateInput);
  console.log("Karma update input:", karmaUpdateInput);
  console.log("Karma update result:", karmaUpdateResult);

  const karmaPermitInput = { user: userId, required: 3 };
  const karmaPermitResult = karma.permit(karmaPermitInput);
  console.log("Karma permit input:", karmaPermitInput);
  console.log("Karma permit result:", karmaPermitResult);

  // Test insufficient karma
  const insufficientKarmaResult = karma.permit({ user: userId, required: 10 });
  console.log("Insufficient karma test:", insufficientKarmaResult);

  // Test 8: Theme System
  console.log("\n=== Test 8: Theme System ===");
  
  const themeChangeInput = { user: userId, theme: "dark" };
  const themeChangeResult = theme.changeTheme(themeChangeInput);
  console.log("Theme change input:", themeChangeInput);
  console.log("Theme change result:", themeChangeResult);

  // Test invalid theme
  const invalidThemeResult = theme.changeTheme({ user: userId, theme: "invalid" });
  console.log("Invalid theme test:", invalidThemeResult);

  // Test 9: Operational Principles Verification
  console.log("\n=== Test 9: Operational Principles Verification ===");
  
  console.log("User operational principle: After registering 'psvenk' and updating email to 'psvenk@example.com'");
  console.log("- User should be identifiable by username 'psvenk' and have email 'psvenk@example.com'");
  
  console.log("Password authentication operational principle: After registering with 'secret123' and authenticating");
  console.log("- User should be logged in (loggedIn = true)");
  
  console.log("Vote operational principle: After upvoting then downvoting a comment");
  console.log("- Final vote value should be -1 for the user");

  // Debug: Show some store contents (eliding concept prefix for clarity)
  console.log("\n=== Store Contents (Sample) ===");
  const allQuads = store.getQuads(null, null, null, namedNode(graphIRI));
  console.log(`Total quads in store: ${allQuads.length}`);
  
  // Show user-related quads
  const userQuads = allQuads.filter(q => q.subject.value.includes("user/") || q.predicate.value.includes("username"));
  console.log("User-related quads (first 10):");
  userQuads.slice(0, 10).forEach(q => {
    const subject = q.subject.value.replace(conceptIRI, ":");
    const predicate = q.predicate.value.replace(conceptIRI, ":");
    const object = q.object.value.replace(conceptIRI, ":");
    console.log(`  ${subject} ${predicate} ${object}`);
  });

  console.log("\n=== All Tests Completed ===");
}
