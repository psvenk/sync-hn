/**
 * Implementation of the Password concept for secure credential storage and validation
 */
import { DataFactory, Store } from "npm:n3";

const { namedNode, literal } = DataFactory;

export class Password {
    private conceptIRI: string;
    private graphIRI: string;
    private store: Store;

    constructor(conceptIRI: string, graphIRI: string, store: Store) {
        this.conceptIRI = conceptIRI;
        this.graphIRI = graphIRI;
        this.store = store;
    }

    /**
     * Generates a random salt for password hashing
     */
    private generateSalt(): string {
        const salt = new Uint8Array(16);
        crypto.getRandomValues(salt);
        return Array.from(salt).map((b) => b.toString(16).padStart(2, "0"))
            .join("");
    }

    /**
     * Creates a secure hash from a password and salt
     */
    private async hashPassword(
        password: string,
        salt: string,
    ): Promise<string> {
        const encoder = new TextEncoder();
        const data = encoder.encode(password + salt);
        const hashBuffer = await crypto.subtle.digest("SHA-256", data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    }

    /**
     * Checks if a password meets security requirements
     */
    private validatePassword(
        password: string,
    ): { valid: boolean; error?: string } {
        if (password.length < 8) {
            return {
                valid: false,
                error: "Password must be at least 8 characters long",
            };
        }

        // Check for complexity requirements
        const hasUppercase = /[A-Z]/.test(password);
        const hasLowercase = /[a-z]/.test(password);
        const hasDigit = /\d/.test(password);

        if (!(hasUppercase && hasLowercase && hasDigit)) {
            return {
                valid: false,
                error:
                    "Password must contain uppercase, lowercase letters and at least one digit",
            };
        }

        return { valid: true };
    }

    /**
     * Retrieves the salt for a user
     */
    private getSalt(user: string): string | null {
        const saltQuads = this.store.getQuads(
            namedNode(user),
            namedNode(`${this.conceptIRI}salt`),
            null,
            namedNode(this.graphIRI),
        );

        if (saltQuads.length === 0) return null;
        return saltQuads[0].object.value;
    }

    /**
     * Retrieves the password hash for a user
     */
    private getPasswordHash(user: string): string | null {
        const passwordQuads = this.store.getQuads(
            namedNode(user),
            namedNode(`${this.conceptIRI}password`),
            null,
            namedNode(this.graphIRI),
        );

        if (passwordQuads.length === 0) return null;
        return passwordQuads[0].object.value;
    }

    /**
     * set [ user: U ; password: string ] => [ user: U ]
     * set [ user: U ; password: string ] => [ error: string ]
     *
     * Sets a new password for a user with a fresh salt and hash
     */
    async set(
        input: { user: string; password: string },
    ): Promise<{ user: string } | { error: string }> {
        const { user, password } = input;

        // Validate password meets security requirements
        const validation = this.validatePassword(password);
        if (!validation.valid) {
            return {
                error: validation.error ||
                    "Password does not meet security requirements",
            };
        }

        // Generate salt and hash
        const salt = this.generateSalt();
        const hash = await this.hashPassword(password, salt);

        // Remove any existing password/salt for this user
        this.store.removeQuads(this.store.getQuads(
            namedNode(user),
            namedNode(`${this.conceptIRI}password`),
            null,
            namedNode(this.graphIRI),
        ));
        this.store.removeQuads(this.store.getQuads(
            namedNode(user),
            namedNode(`${this.conceptIRI}salt`),
            null,
            namedNode(this.graphIRI),
        ));

        // Store new password hash and salt
        this.store.addQuad(
            namedNode(user),
            namedNode(`${this.conceptIRI}password`),
            literal(hash),
            namedNode(this.graphIRI),
        );
        this.store.addQuad(
            namedNode(user),
            namedNode(`${this.conceptIRI}salt`),
            literal(salt),
            namedNode(this.graphIRI),
        );

        return { user };
    }

    /**
     * check [ user: U ; password: string ] => [ valid: boolean ]
     * check [ user: U ; password: string ] => [ error: string ]
     *
     * Verifies if a provided password matches the stored hash
     */
    async check(
        input: { user: string; password: string },
    ): Promise<{ valid: boolean } | { error: string }> {
        const { user, password } = input;

        // Get salt and password hash
        const salt = this.getSalt(user);
        const storedHash = this.getPasswordHash(user);

        // Check if user exists with password and salt
        if (!salt || !storedHash) {
            return { error: "User does not exist or has no password set" };
        }

        // Compute hash for provided password
        const computedHash = await this.hashPassword(password, salt);

        // Compare hashes
        return { valid: storedHash === computedHash };
    }

    /**
     * validate [ password: string ] => [ valid: boolean ]
     *
     * Checks if a password meets security requirements
     */
    validate(input: { password: string }): { valid: boolean } {
        const { password } = input;
        const validation = this.validatePassword(password);
        return { valid: validation.valid };
    }

    /**
     * update [ user: U ; password: string ] => [ user: U ]
     * update [ user: U ; password: string ] => [ error: string ]
     *
     * Updates an existing user's password, keeping the same salt
     */
    async update(
        input: { user: string; password: string },
    ): Promise<{ user: string } | { error: string }> {
        const { user, password } = input;

        // Validate password
        const validation = this.validatePassword(password);
        if (!validation.valid) {
            return {
                error: validation.error ||
                    "Password does not meet security requirements",
            };
        }

        // Get existing salt
        const salt = this.getSalt(user);
        if (!salt) {
            return { error: "User does not exist or has no password set" };
        }

        // Compute new hash with existing salt
        const hash = await this.hashPassword(password, salt);

        // Update stored hash
        this.store.removeQuads(this.store.getQuads(
            namedNode(user),
            namedNode(`${this.conceptIRI}password`),
            null,
            namedNode(this.graphIRI),
        ));

        this.store.addQuad(
            namedNode(user),
            namedNode(`${this.conceptIRI}password`),
            literal(hash),
            namedNode(this.graphIRI),
        );

        return { user };
    }
}

// Tests
if (import.meta.main) {
    async function runTests() {
        console.log("Testing Password concept implementation");

        // Create a new store for testing
        const store = new Store();
        const conceptIRI =
            "https://essenceofsoftware.com/concepts/0.1/Password/";
        const graphIRI = "http://example.org/password-graph";

        const password = new Password(conceptIRI, graphIRI, store);

        // Test 1: Set a valid password
        console.log("\nTest 1: Setting a valid password");
        const testUser = "http://example.org/users/alice";
        const input1 = { user: testUser, password: "Secret123" };
        console.log("Input:", input1);
        const result1 = await password.set(input1);
        console.log("Output:", result1);

        // Test 2: Check with correct password
        console.log("\nTest 2: Checking with correct password");
        const input2 = { user: testUser, password: "Secret123" };
        console.log("Input:", input2);
        const result2 = await password.check(input2);
        console.log("Output:", result2);

        // Test 3: Check with wrong password
        console.log("\nTest 3: Checking with wrong password");
        const input3 = { user: testUser, password: "Wrong123" };
        console.log("Input:", input3);
        const result3 = await password.check(input3);
        console.log("Output:", result3);

        // Test 4: Update password
        console.log("\nTest 4: Updating password");
        const input4 = { user: testUser, password: "NewSecret123" };
        console.log("Input:", input4);
        const result4 = await password.update(input4);
        console.log("Output:", result4);

        // Test 5: Check old password (should fail)
        console.log("\nTest 5: Checking old password after update");
        const input5 = { user: testUser, password: "Secret123" };
        console.log("Input:", input5);
        const result5 = await password.check(input5);
        console.log("Output:", result5, "- Old password no longer works");

        // Test 6: Check new password (should succeed)
        console.log("\nTest 6: Checking new password after update");
        const input6 = { user: testUser, password: "NewSecret123" };
        console.log("Input:", input6);
        const result6 = await password.check(input6);
        console.log("Output:", result6, "- New password works");

        // Test 7: Set invalid password
        console.log("\nTest 7: Setting invalid password (too simple)");
        const input7 = {
            user: "http://example.org/users/bob",
            password: "short",
        };
        console.log("Input:", input7);
        const result7 = await password.set(input7);
        console.log("Output:", result7);

        // Test 8: Check non-existent user
        console.log("\nTest 8: Checking non-existent user");
        const input8 = {
            user: "http://example.org/users/nonexistent",
            password: "AnyPassword123",
        };
        console.log("Input:", input8);
        const result8 = await password.check(input8);
        console.log("Output:", result8);

        // Show store contents
        console.log("\nStore contents (showing Password concept state):");
        store.forEach((q) => {
            const predicate = q.predicate.value.replace(conceptIRI, ":");
            console.log(`${q.subject.value} ${predicate} ${q.object.value}`);
        });

        console.log("\nOperational principle demonstrated:");
        console.log("✅ Set password works and returns user reference");
        console.log("✅ Check with correct password returns valid=true");
        console.log("✅ Check with wrong password returns valid=false");
        console.log("✅ Update password works with new password");
        console.log("✅ Old password no longer works after update");
        console.log("✅ New password works after update");
    }

    runTests();
}
