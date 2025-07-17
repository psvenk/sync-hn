import { DataFactory, Store } from "npm:n3";

const { namedNode, literal } = DataFactory;

/**
 * Profile concept implementation
 * Associates descriptive information with individuals
 */
export class Profile {
    private store: Store;
    private conceptIRI: string;
    private graphIRI: string;

    constructor(conceptIRI: string, graphIRI: string, store: Store) {
        this.store = store;
        this.conceptIRI = conceptIRI;
        this.graphIRI = graphIRI;
    }

    /**
     * register [ profile: P ; user: U ] => [ profile: P ]
     * Adds profile to profiles, associates user with profile,
     * and adds a default blank bio and image to profile
     */
    register(input: { profile: string; user: string }): { profile: string } {
        const graph = namedNode(this.graphIRI);

        // Add profile to profiles
        this.store.addQuad(
            namedNode(input.profile),
            namedNode(`${this.conceptIRI}profiles`),
            namedNode(input.profile),
            graph,
        );

        // Associate user with profile
        this.store.addQuad(
            namedNode(input.user),
            namedNode(`${this.conceptIRI}profile`),
            namedNode(input.profile),
            graph,
        );

        // Add default blank bio and image
        this.store.addQuad(
            namedNode(input.profile),
            namedNode(`${this.conceptIRI}bio`),
            literal(""),
            graph,
        );

        this.store.addQuad(
            namedNode(input.profile),
            namedNode(`${this.conceptIRI}image`),
            literal(""),
            graph,
        );

        return { profile: input.profile };
    }

    /**
     * update [ profile: P ; bio: string ] => [ profile: P ]
     * Updates profile with bio
     *
     * update [ profile: P ; image: string ] => [ profile: P ]
     * If image is valid (URL, base64, etc.), updates profile with image
     *
     * update [ profile: P ; image: string ] => [ error: string ]
     * If image is invalid, describes error
     */
    update(
        input: { profile: string; bio?: string; image?: string },
    ): { profile: string } | { error: string } {
        const graph = namedNode(this.graphIRI);

        // Update bio if provided
        if (input.bio !== undefined) {
            // Remove old bio
            this.store.removeQuads(
                this.store.getQuads(
                    namedNode(input.profile),
                    namedNode(`${this.conceptIRI}bio`),
                    null,
                    graph,
                ),
            );

            // Add new bio
            this.store.addQuad(
                namedNode(input.profile),
                namedNode(`${this.conceptIRI}bio`),
                literal(input.bio),
                graph,
            );

            return { profile: input.profile };
        }

        // Update image if provided
        if (input.image !== undefined) {
            // Validate image format
            if (!this.isValidImage(input.image)) {
                return {
                    error:
                        "Invalid image format. Must be a URL or base64 encoded string.",
                };
            }

            // Remove old image
            this.store.removeQuads(
                this.store.getQuads(
                    namedNode(input.profile),
                    namedNode(`${this.conceptIRI}image`),
                    null,
                    graph,
                ),
            );

            // Add new image
            this.store.addQuad(
                namedNode(input.profile),
                namedNode(`${this.conceptIRI}image`),
                literal(input.image),
                graph,
            );

            return { profile: input.profile };
        }

        return { error: "No update fields provided" };
    }

    /**
     * Helper function to validate image format
     */
    private isValidImage(image: string): boolean {
        // Check if it's a URL
        try {
            new URL(image);
            return true;
        } catch {
            // Not a URL, check if it's base64
            const base64Regex =
                /^data:image\/[a-zA-Z+]+;base64,[a-zA-Z0-9+/=]+$/;
            return base64Regex.test(image);
        }
    }
}

// Helper to format triples for display
function formatTriple(triple: any, conceptIRI: string): string {
    const subject = triple.subject.value.replace(conceptIRI, ":");
    const predicate = triple.predicate.value.replace(conceptIRI, ":");
    const object = triple.object.termType === "Literal"
        ? `"${triple.object.value}"`
        : triple.object.value.replace(conceptIRI, ":");

    return `${subject} ${predicate} ${object}`;
}

// Tests
if (import.meta.main) {
    const conceptIRI = "https://essenceofsoftware.com/concepts/0.1/Profile/";
    const graphIRI = "http://example.org/profiles";
    const store = new Store();
    const profile = new Profile(conceptIRI, graphIRI, store);

    console.log("Test 1: Register a profile");
    const user = "http://example.org/users/alice";
    const profileId = "http://example.org/profiles/alice";
    const registerInput = { profile: profileId, user };
    const registerResult = profile.register(registerInput);
    console.log("Input:", registerInput);
    console.log("Output:", registerResult);

    console.log("\nTest 2: Update profile bio");
    const bioUpdateInput = { profile: profileId, bio: "I like turtles" };
    const bioUpdateResult = profile.update(bioUpdateInput);
    console.log("Input:", bioUpdateInput);
    console.log("Output:", bioUpdateResult);

    console.log("\nTest 3: Update profile image with valid URL");
    const validImageInput = {
        profile: profileId,
        image: "https://example.com/images/alice.jpg",
    };
    const validImageResult = profile.update(validImageInput);
    console.log("Input:", validImageInput);
    console.log("Output:", validImageResult);

    console.log("\nTest 4: Update profile image with invalid format");
    const invalidImageInput = {
        profile: profileId,
        image: "not-a-valid-image",
    };
    const invalidImageResult = profile.update(invalidImageInput);
    console.log("Input:", invalidImageInput);
    console.log("Output:", invalidImageResult);

    console.log("\nStore contents (eliding concept prefix):");
    store.forEach((quad) => {
        if (quad.graph.value === graphIRI) {
            console.log(formatTriple(quad, conceptIRI));
        }
    });

    // Verify operational principle
    console.log("\nVerifying operational principle:");
    const userProfileQuads = store.getQuads(
        namedNode(user),
        namedNode(`${conceptIRI}profile`),
        null,
        namedNode(graphIRI),
    );

    if (userProfileQuads.length > 0) {
        const userProfile = userProfileQuads[0].object.value;
        const bioQuads = store.getQuads(
            namedNode(userProfile),
            namedNode(`${conceptIRI}bio`),
            null,
            namedNode(graphIRI),
        );

        if (bioQuads.length > 0) {
            const bio = bioQuads[0].object.value;
            console.log(`User ${user}'s profile bio: "${bio}"`);
            console.log(
                `Operational principle satisfied: ${bio === "I like turtles"}`,
            );
        }
    }
}
