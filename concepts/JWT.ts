import { QueryEngine } from "npm:@comunica/query-sparql";
import { DataFactory, Store } from "npm:n3";
import * as jose from "npm:jose";

export class JWT {
    private conceptIRI: string;
    private graphIRI: string;
    private store: Store;
    private df = DataFactory;
    private secretKey: Uint8Array;

    constructor(
        conceptIRI: string,
        graphIRI: string,
        store: Store,
        secretKey: string = "default-test-key",
    ) {
        this.conceptIRI = conceptIRI;
        this.graphIRI = graphIRI;
        this.store = store;
        this.secretKey = new TextEncoder().encode(secretKey);
    }

    /**
     * generate [ user: U ] => [ token: string ]
     * Creates a valid JWT token with the user's subject identifier,
     * signs the token using the private secret key,
     * associates user with the token, and returns the string of the signed token.
     */
    async generate(input: { user: string }): Promise<{ token: string }> {
        const { user } = input;

        // Create JWT token with user identifier as subject
        const token = await new jose.SignJWT({ sub: user })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime("2h")
            .sign(this.secretKey);

        // Associate user with token in the store
        const userNode = this.df.namedNode(user);
        const tokenPred = this.df.namedNode(`${this.conceptIRI}token`);
        const tokenObj = this.df.literal(token);
        const graph = this.df.namedNode(this.graphIRI);

        this.store.addQuad(userNode, tokenPred, tokenObj, graph);

        return { token };
    }

    /**
     * verify [ token: string ] => [ user: U ]
     * verify [ token: string ] => [ error: string ]
     * Verifies the token's signature using the private secret key.
     * If valid, finds user associated with token and returns the user.
     * If invalid or verification fails, returns an error description.
     */
    async verify(
        input: { token: string },
    ): Promise<{ user: string } | { error: string }> {
        const { token } = input;

        try {
            // Verify token signature
            await jose.jwtVerify(token, this.secretKey);

            // Find user associated with this token
            const tokenPred = this.df.namedNode(`${this.conceptIRI}token`);
            const tokenObj = this.df.literal(token);
            const graph = this.df.namedNode(this.graphIRI);

            const matches = this.store.getQuads(
                null,
                tokenPred,
                tokenObj,
                graph,
            );

            if (matches.length === 0) {
                return { error: "No user found for this token" };
            }

            // Return the user identifier
            return { user: matches[0].subject.value };
        } catch (error) {
            return {
                error: `Token verification failed: ${
                    error instanceof Error ? error.message : String(error)
                }`,
            };
        }
    }
}

// Run tests when this file is executed directly
if (import.meta.main) {
    const runTests = async () => {
        console.log("Testing JWT concept implementation");

        // Setup
        const store = new Store();
        const jwtConcept = new JWT(
            "https://essenceofsoftware.com/concepts/0.1/JWT/",
            "http://example.org/graph",
            store,
            "my-secret-key-for-testing",
        );

        // Test 1: Generate a token for a user
        const user1 = "http://example.org/alice";
        console.log("\nTest 1: Generate token");
        console.log("Input:", { user: user1 });
        const generateResult = await jwtConcept.generate({ user: user1 });
        console.log("Output:", generateResult);

        // Test 2: Verify a valid token
        console.log("\nTest 2: Verify valid token");
        console.log("Input:", { token: generateResult.token });
        const verifyResult = await jwtConcept.verify({
            token: generateResult.token,
        });
        console.log("Output:", verifyResult);

        // Test 3: Verify an invalid token (tampered signature)
        const invalidToken =
            generateResult.token.substring(0, generateResult.token.length - 5) +
            "WRONG";
        console.log("\nTest 3: Verify invalid token");
        console.log("Input:", { token: invalidToken });
        const invalidResult = await jwtConcept.verify({ token: invalidToken });
        console.log("Output:", invalidResult);

        // Test 4: Demonstrate operational principle
        console.log("\nTest 4: Operational principle demonstration");
        const user2 = "http://example.org/bob";
        console.log("Generate token for user:", user2);
        const token2 = await jwtConcept.generate({ user: user2 });
        console.log("Generated token for Bob:", token2);

        console.log("Verify the token");
        const verifyUser2 = await jwtConcept.verify({ token: token2.token });
        console.log("Verification result:", verifyUser2);

        if ("user" in verifyUser2 && verifyUser2.user === user2) {
            console.log(
                "✅ Operational principle verified: The token correctly identifies the user",
            );
        } else {
            console.log("❌ Operational principle failed");
        }

        // Test 5: Verify a cryptographically valid token that hasn't been associated with any user
        console.log("\nTest 5: Verify token not associated with any user");
        const validButUnassociatedToken = await new jose.SignJWT({
            sub: "http://example.org/charlie",
        })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime("2h")
            .sign(new TextEncoder().encode("my-secret-key-for-testing"));
        console.log("Input:", { token: validButUnassociatedToken });
        const unassociatedResult = await jwtConcept.verify({
            token: validButUnassociatedToken,
        });
        console.log("Output:", unassociatedResult);

        // Print store content for debugging
        console.log("\nStore content:");
        store.forEach((quad) => {
            const subject = quad.subject.value;
            const predicate = quad.predicate.value.replace(
                jwtConcept.conceptIRI,
                ":",
            );
            const object = quad.object.value.length > 30
                ? quad.object.value.substring(0, 30) + "..."
                : quad.object.value;
            console.log(`${subject} ${predicate} ${object}`);
        });
    };

    runTests().catch(console.error);
}
