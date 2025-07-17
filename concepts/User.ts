import { DataFactory, Store } from "npm:n3";

const { namedNode, literal } = DataFactory;

/**
 * User concept implementation
 * Purpose: to associate identifying information with individuals
 */
export class User {
    private store: Store;
    private conceptIRI: string;
    private graphIRI: string;

    constructor(conceptIRI: string, graphIRI: string, store: Store) {
        this.conceptIRI = conceptIRI;
        this.graphIRI = graphIRI;
        this.store = store;
    }

    /**
     * register [ user: U ; name: string ; email: string ] => [ user: U ]
     * register [ user: U ; name: string ; email: string ] => [ error: string ]
     *
     * Registers a new user with name and email if both are unique and valid
     */
    register(
        input: { user: string; name: string; email: string },
    ): { user: string } | { error: string } {
        const { user, name, email } = input;
        const graph = namedNode(this.graphIRI);

        // Check if name is already taken
        if (this.isNameTaken(name)) {
            return { error: `Name '${name}' is already taken` };
        }

        // Check if email is already taken
        if (this.isEmailTaken(email)) {
            return { error: `Email '${email}' is already taken` };
        }

        // Check if email is valid
        if (!this.isValidEmail(email)) {
            return { error: `Email '${email}' is not valid` };
        }

        const userNode = namedNode(user);

        // Associate user with users set
        this.store.addQuad(
            userNode,
            namedNode(`${this.conceptIRI}users`),
            userNode,
            graph,
        );

        // Associate name with user
        this.store.addQuad(
            userNode,
            namedNode(`${this.conceptIRI}name`),
            literal(name),
            graph,
        );

        // Associate email with user
        this.store.addQuad(
            userNode,
            namedNode(`${this.conceptIRI}email`),
            literal(email),
            graph,
        );

        return { user };
    }

    /**
     * update [ user: U ; name: string ] => [ user: U ]
     * update [ user: U ; name: string ] => [ error: string ]
     * update [ user: U ; email: string ] => [ user: U ]
     * update [ user: U ; email: string ] => [ error: string ]
     *
     * Updates a user's name or email if valid and unique
     */
    update(
        input: { user: string; name?: string; email?: string },
    ): { user: string } | { error: string } {
        const { user, name, email } = input;

        // Check if user exists
        if (!this.userExists(user)) {
            return { error: `User does not exist` };
        }

        // Handle name update
        if (name !== undefined) {
            // Check if name is already taken by another user
            if (this.isNameTakenByOther(name, user)) {
                return { error: `Name '${name}' is already taken` };
            }

            // Update name
            this.updateUserName(user, name);
        }

        // Handle email update
        if (email !== undefined) {
            // Check if email is valid
            if (!this.isValidEmail(email)) {
                return { error: `Email '${email}' is not valid` };
            }

            // Check if email is already taken by another user
            if (this.isEmailTakenByOther(email, user)) {
                return { error: `Email '${email}' is already taken` };
            }

            // Update email
            this.updateUserEmail(user, email);
        }

        return { user };
    }

    // Helper methods for checking and updating state

    private userExists(user: string): boolean {
        const userNode = namedNode(user);
        const graph = namedNode(this.graphIRI);

        const quads = this.store.getQuads(
            userNode,
            namedNode(`${this.conceptIRI}users`),
            userNode,
            graph,
        );

        return quads.length > 0;
    }

    private isNameTaken(name: string): boolean {
        const graph = namedNode(this.graphIRI);

        const quads = this.store.getQuads(
            null,
            namedNode(`${this.conceptIRI}name`),
            literal(name),
            graph,
        );

        return quads.length > 0;
    }

    private isEmailTaken(email: string): boolean {
        const graph = namedNode(this.graphIRI);

        const quads = this.store.getQuads(
            null,
            namedNode(`${this.conceptIRI}email`),
            literal(email),
            graph,
        );

        return quads.length > 0;
    }

    private isNameTakenByOther(name: string, currentUser: string): boolean {
        const graph = namedNode(this.graphIRI);
        const userNode = namedNode(currentUser);

        const quads = this.store.getQuads(
            null,
            namedNode(`${this.conceptIRI}name`),
            literal(name),
            graph,
        );

        return quads.some((q) => !q.subject.equals(userNode));
    }

    private isEmailTakenByOther(email: string, currentUser: string): boolean {
        const graph = namedNode(this.graphIRI);
        const userNode = namedNode(currentUser);

        const quads = this.store.getQuads(
            null,
            namedNode(`${this.conceptIRI}email`),
            literal(email),
            graph,
        );

        return quads.some((q) => !q.subject.equals(userNode));
    }

    private updateUserName(user: string, name: string): void {
        const userNode = namedNode(user);
        const graph = namedNode(this.graphIRI);
        const namePredicate = namedNode(`${this.conceptIRI}name`);

        // Remove the existing name
        const oldNameQuads = this.store.getQuads(
            userNode,
            namePredicate,
            null,
            graph,
        );
        for (const q of oldNameQuads) {
            this.store.removeQuad(q);
        }

        // Add the new name
        this.store.addQuad(userNode, namePredicate, literal(name), graph);
    }

    private updateUserEmail(user: string, email: string): void {
        const userNode = namedNode(user);
        const graph = namedNode(this.graphIRI);
        const emailPredicate = namedNode(`${this.conceptIRI}email`);

        // Remove the existing email
        const oldEmailQuads = this.store.getQuads(
            userNode,
            emailPredicate,
            null,
            graph,
        );
        for (const q of oldEmailQuads) {
            this.store.removeQuad(q);
        }

        // Add the new email
        this.store.addQuad(userNode, emailPredicate, literal(email), graph);
    }

    private isValidEmail(email: string): boolean {
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        return emailRegex.test(email);
    }

    // Utility function to dump the store for debugging
    dumpStore(): void {
        const quads = this.store.getQuads(
            null,
            null,
            null,
            namedNode(this.graphIRI),
        );
        for (const quad of quads) {
            console.log(
                quad.subject.value.replace(this.conceptIRI, ":"),
                quad.predicate.value.replace(this.conceptIRI, ":"),
                quad.object.termType === "Literal"
                    ? `"${quad.object.value}"`
                    : quad.object.value.replace(this.conceptIRI, ":"),
            );
        }
    }
}

// Test code that runs when file is executed directly
if (import.meta.main) {
    const store = new Store();
    const conceptIRI = "https://essenceofsoftware.com/concepts/0.1/User/";
    const graphIRI = "http://example.org/users";

    const user = new User(conceptIRI, graphIRI, store);

    console.log("TEST 1: Registering a new user");
    const input1 = {
        user: "http://example.org/alice",
        name: "Alice",
        email: "alice@example.com",
    };
    console.log("Input:", input1);
    const result1 = user.register(input1);
    console.log("Output:", result1);

    console.log("\nStore after registration:");
    user.dumpStore();

    console.log("\nTEST 2: Trying to register with same name (should fail)");
    const input2 = {
        user: "http://example.org/bob",
        name: "Alice",
        email: "bob@example.com",
    };
    console.log("Input:", input2);
    const result2 = user.register(input2);
    console.log("Output:", result2);

    console.log("\nTEST 3: Registering another user with unique name/email");
    const input3 = {
        user: "http://example.org/bob",
        name: "Bob",
        email: "bob@example.com",
    };
    console.log("Input:", input3);
    const result3 = user.register(input3);
    console.log("Output:", result3);

    console.log("\nStore after second registration:");
    user.dumpStore();

    console.log("\nTEST 4: Updating user's name");
    const input4 = { user: "http://example.org/alice", name: "Alice Smith" };
    console.log("Input:", input4);
    const result4 = user.update(input4);
    console.log("Output:", result4);

    console.log("\nStore after name update:");
    user.dumpStore();

    console.log("\nTEST 5: Updating user's email");
    const input5 = {
        user: "http://example.org/alice",
        email: "alice.smith@example.com",
    };
    console.log("Input:", input5);
    const result5 = user.update(input5);
    console.log("Output:", result5);

    console.log("\nStore after email update:");
    user.dumpStore();

    console.log("\nTEST 6: Updating to a non-unique name (should fail)");
    const input6 = { user: "http://example.org/bob", name: "Alice Smith" };
    console.log("Input:", input6);
    const result6 = user.update(input6);
    console.log("Output:", result6);

    console.log("\nTEST 7: Operational principle demonstration");
    console.log("Registering user with name 'Sara'");
    const input7 = {
        user: "http://example.org/sara",
        name: "Sara",
        email: "sara@example.com",
    };
    console.log("Input:", input7);
    const result7 = user.register(input7);
    console.log("Output:", result7);

    console.log("\nUpdating user to name 'Xavier'");
    const input8 = { user: "http://example.org/sara", name: "Xavier" };
    console.log("Input:", input8);
    const result8 = user.update(input8);
    console.log("Output:", result8);

    console.log("\nFinal store state:");
    user.dumpStore();

    // Verify operational principle
    console.log("\nVerifying operational principle:");
    console.log(
        "After registering and updating name to 'Xavier', for any user with name 'Xavier', that user should be our registered user",
    );

    const xavierQuads = store.getQuads(
        null,
        namedNode(`${conceptIRI}name`),
        literal("Xavier"),
        namedNode(graphIRI),
    );

    if (
        xavierQuads.length === 1 &&
        xavierQuads[0].subject.value === "http://example.org/sara"
    ) {
        console.log(
            "✅ Operational principle verified: The only user with name 'Xavier' is indeed our updated user.",
        );
    } else {
        console.log("❌ Operational principle not satisfied!");
        console.log(
            "Users with name 'Xavier':",
            xavierQuads.map((q) => q.subject.value),
        );
    }
}
