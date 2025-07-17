import { DataFactory } from "npm:rdf-data-factory";
import { generate } from "jsr:@std/uuid/unstable-v7";
import { parser } from "../engine/parser.ts";
import Sync from "../engine/sync.ts";

// Environment variables for IRIs
import "jsr:@std/dotenv/load";
const actionIRI = Deno.env.get("ACTION_IRI");
if (!actionIRI) throw Error("Missing ACTION_IRI");
const actionGraph = Deno.env.get("ACTION_GRAPH");
if (!actionGraph) throw Error("Missing ACTION_GRAPH");
const conceptIRI = Deno.env.get("CONCEPT_IRI");
if (!conceptIRI) throw Error("Missing CONCEPT_IRI");
const syncFile = Deno.env.get("SYNC_FILE");
if (!syncFile) throw Error("Missing SYNC_FILE");

// As a bootstrap concept, Web needs to know about the synchronization engine

// Import synchronizations and parse
const f = await Deno.readTextFile(syncFile);
const output = parser.run(f);
const syncs = output.result;

// Create new synchronization engine
const sync = new Sync(conceptIRI, actionIRI, actionGraph);
sync.register(syncs);

// View the parsed syncs
console.log(sync.syncs);

class Web {
    callbacks: Map<string, Function> = new Map();
    constructor(
        public conceptIRI: string,
        public graphIRI: string,
        private store,
    ) {}
    async request(input): Promise<object> {
        const request = `urn:uuid:${generate()}`;
        const flow = `urn:uuid:${generate()}`;
        const callback = new Promise((resolve) => {
            this.callbacks.set(request, resolve);
        });
        // console.log("Request: ", input, request);
        const action = {
            concept: "Web",
            name: "request",
            input,
            output: {
                request,
            },
            flow,
        };
        await sync.called(action);
        return callback;
    }
    respond(output) {
        if (!("request" in output)) throw new Error("Missing request ID");
        const callback = this.callbacks.get(output.request);
        if (!callback) {
            throw new Error(`"Missing callback for request: ${output.request}`);
        }
        callback(output);
        // add response
        return {};
    }
}

// Associate concept classes and initialize
import { concepts, genericParams } from "../concept_imports.ts";
const all_concepts = { ...concepts, "Web": Web };
sync.initAllConcepts(all_concepts);
sync.initGenericParameters(genericParams);

const web: Web = sync.concepts.get("Web");
export default web;
