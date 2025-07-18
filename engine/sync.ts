import { QueryEngine } from "npm:@comunica/query-sparql";
import { DataFactory as df, Parser as RDFParser, Store, Writer } from "npm:n3";
import {
    Bindings,
    BindingsFactory,
} from "npm:@comunica/utils-bindings-factory";
import { generate } from "jsr:@std/uuid/unstable-v7";
import jsonld from "npm:jsonld";

const rdfParser = new RDFParser();

interface ActionCalled {
    concept: string;
    name: string;
    input: unknown;
    output: unknown;
    flow: string;
}

export default class Sync {
    callbacks = new Map<string, Function>();
    public syncs = [];
    public syncLookup = {};
    public store;
    public conceptStore: Store;
    public engine;
    public concepts: Map<string, unknown> = new Map();
    public genericParams: Map<string, Array<string>> = new Map();
    constructor(
        public readonly conceptIRI: string,
        public readonly actionIRI: string,
        public readonly actionGraph: string,
    ) {
        this.store = new Store();
        this.engine = new QueryEngine();
    }
    actionKey(concept: string, name: string) {
        return `${concept}/${name}`;
    }
    register(syncs) {
        // Create lookup dictionary
        this.syncs = [...this.syncs, ...syncs];
        for (const sync of syncs) {
            for (const when of sync.when) {
                const key = `${this.actionKey(when.concept, when.action)}`;
                const current = this.syncLookup[key] || [];
                this.syncLookup[key] = [...current, sync];
            }
        }
    }
    async insertJsonld(record: unknown) {
        const turtle = await jsonld.toRDF(record, {
            format: "application/n-quads",
        });
        const quads = rdfParser.parse(turtle);
        await this.store.addQuads(quads);
        // await this.check();
    }
    async called(record: ActionCalled) {
        const { concept, name, input, output, flow } = record;
        const action = "urn:uuid:" + generate();
        await this.perform(action, concept, name, input, flow);
        await this.performed(action, concept, name, output);
        await this.syncAction(action, concept, name, flow);
    }
    async perform(
        action: string,
        concept: string,
        name: string,
        input: unknown,
        flow: string,
    ) {
        const context = this.actionContext(concept, name, "input");
        const record = {
            ...context,
            "@id": this.actionGraph,
            "@graph": [{ "@id": action, concept, input, name, flow }],
        };
        await this.insertJsonld(record);
    }
    async performed(
        action: string,
        concept: string,
        name: string,
        output: unknown,
    ) {
        const context = this.actionContext(concept, name, "output");
        const record = {
            ...context,
            "@id": this.actionGraph,
            "@graph": [{ "@id": action, output }],
        };
        await this.insertJsonld(record);
    }
    actionContext(
        concept: string,
        name: string,
        inOrOut: string,
        // iris: Array<string>,
    ) {
        const actionPrefix = `${this.conceptIRI}${concept}/${name}/`;
        let genericContext = {};
        const params = this.genericParams.get(concept) || [];
        params.forEach((param) => {
            genericContext = {
                ...genericContext,
                [param]: { "@id": param, "@type": "@id" },
            };
        });
        const context = {
            "@context": {
                "@vocab": actionPrefix,
                [inOrOut]: {
                    "@id": this.actionIRI + inOrOut,
                    "@context": genericContext,
                },
                "concept": this.actionIRI + "concept",
                "name": this.actionIRI + "name",
                "flow": this.actionIRI + "flow",
            },
        };
        return context;
    }
    actionPrefix(concept: string, name: string) {
        return `PREFIX ${concept}_${name}: <${this.conceptIRI}${concept}/${name}/>\n`;
    }
    checkSynced(action: string, sync: string) {
        const existing = this.store.match(
            df.namedNode(action),
            df.namedNode(this.syncIri(sync)),
            null,
            df.namedNode(this.actionGraph),
        );
        const l = Array.from(existing).length;
        return l > 0;
    }
    async syncAction(
        action: string,
        concept: string,
        name: string,
        flow: string,
    ) {
        const pending = this.syncLookup[this.actionKey(concept, name)];
        if (!pending) {
            // Could not find a registered set of syncs for this action
            return;
        }
        for (const sync of pending) {
            if (this.checkSynced(action, sync.sync)) {
                // Sync has already been evaluated for this action
                continue;
            }
            let i = 0;
            let matchWhen = "";
            let matchInOut = "";
            let prefixes = new Set([`PREFIX : <${this.actionIRI}>\n`]);
            for (const w of sync.when) {
                prefixes.add(this.actionPrefix(w.concept, w.action));
                const wq = `
?_a${i} :flow "${flow}" ;
    :name "${w.action}" ;
    :concept "${w.concept}" .
FILTER NOT EXISTS { ?_a${i} <${this.actionIRI}syncs/${sync.sync}> []}`;
                matchWhen = matchWhen + wq;

                const ioq = `
?_a${i} :input ${w.input} ;
    :output ${w.output} .`;
                matchInOut = matchInOut + ioq;
                i++;
            }
            const prefix = Array.from(prefixes).join("");
            const q = `
${prefix}
SELECT *
FROM <${this.actionGraph}>
WHERE 
{
${matchWhen}
${matchInOut}
}`;
            // console.log(q);
            // Process each match
            const stream = await this.engine.queryBindings(q, {
                sources: [this.store],
            });
            for await (const match of stream) {
                const vars = Array.from(match.keys()).map((k) => `?${k.value}`);
                // console.log(`\nSynchronized: ${sync.sync}, Found bindings: `, vars);
                console.log(`\nSynchronized: ${sync.sync}`);
                const whereBindings = await this.processWhere(match, sync);
                for (const bindings of whereBindings) {
                    await this.addThenActions(bindings, sync, flow);
                }
            }
        }
    }
    async processWhere(bindings: Bindings, sync) {
        if (!sync.where) {
            return [bindings];
        }
        const when_vars = new Set(
            Array.from(bindings.keys()).map((k) => `?${k.value}`),
        );
        const where_vars = new Set(sync.where.vars);
        const vars = Array.from(when_vars.union(where_vars));
        const missing_vars = Array.from(when_vars.difference(where_vars));
        const missing_bindings = missing_vars.map((v) => {
            const node = bindings.get(v.slice(1));
            let value;
            if (node?.termType == "NamedNode") {
                value = `<${node.value}>`;
            }
            if (node?.termType == "Literal") {
                value = node.id;
            }
            return `BIND ( ${value} as ${v} )\n`;
        }).join("");
        // console.log(missing_bindings);

        const prefixes = new Set([`PREFIX concept: <${this.conceptIRI}>\n`]);
        const froms = new Set();
        for (const concept of sync.where.concepts) {
            prefixes.add(
                `PREFIX ${concept}: <${this.conceptIRI}${concept}/>\n`,
            );
            froms.add(`FROM NAMED <${this.conceptIRI}${concept}>\n`);
        }
        const prefix = Array.from(prefixes).join("");
        const from = Array.from(froms).join("");
        const q = `
${prefix}
SELECT ${vars.join(" ")}
${from}
WHERE
${sync.where.result.trim().slice(0, -1)}
}`;
        // ${missing_bindings}}`;
        // console.log(q);
        // console.log(bindings.toString());
        // Add IRI prefix to binding values as appropriate
        bindings = bindings.map((term, variable) => {
            const match = sync.where.result.match(`concept:(\\w+) { \\?${variable.value}`);
            if (match !== null) {
                const concept = match[1];
                console.log(`VALUE: ${term.value}`);
                const newValue = `${this.conceptIRI}${concept}/${term.value}`;
                console.log(`NEW VALUE: ${newValue}`);
                return df.namedNode(newValue);
            }
            return term;
        });
        const stream = await this.engine.queryBindings(q, {
            initialBindings: bindings,
            sources: [this.store],
        });

        // const matches: Array<Bindings> = await this.allBindings(stream);
        const matches = await stream.toArray();
        // console.log("matching!");
        // console.log(await serializeToTurtle(this.store));
        // console.log("done turtle");

        // for (const match of matches) {
        //     const vars = Array.from(match.keys()).map((k) => `?${k.value}`);
        //     console.log("\nFound where bindings: ", vars);
        //     console.log(match.toString());
        // }
        return matches;
    }
    syncIri(sync_name: string) {
        return this.actionGraph + "syncs/" + sync_name;
    }
    async addSyncEdges(bindings: Bindings, sync_name: string, action: string) {
        for (const binding of bindings) {
            const [variable, node] = binding;
            if (variable.value.startsWith("_a")) {
                const e = [
                    df.namedNode(node.value),
                    df.namedNode(this.syncIri(sync_name)),
                    df.namedNode(action),
                    df.namedNode(this.actionGraph),
                ];
                const edge = df.quad(...e);
                const t = this.store.match(
                    df.namedNode(node.value),
                    df.namedNode(this.syncIri(sync_name)),
                    df.namedNode(action),
                    df.namedNode(this.actionGraph),
                );
                for (const a of t) {
                    console.log("IT WORKED", a);
                }
                this.store.add(edge);
            }
        }
    }
    async addThenActions(bindings: Bindings, sync, flow: string) {
        let prefixes = new Set([`PREFIX : <${this.actionIRI}>\n`]);
        let thens = "";
        let i = 0;
        for (const t of sync.then) {
            prefixes.add(this.actionPrefix(t.concept, t.action));
            const aid = "urn:uuid:" + generate();
            const tq = `
<${aid}>
    :concept "${t.concept}" ;
    :name "${t.action}" ;
    :flow "${flow}" ;
    :input ${t.input} .`;
            thens = thens + tq;
            i++;
            await this.addSyncEdges(bindings, sync.sync, aid);
        }

        const prefix = Array.from(prefixes).join("");
        const q = `
${prefix}

CONSTRUCT
{
${thens}
}
FROM <${this.actionGraph}>
WHERE { }
`;
        // console.log(q);
        const quads = await this.engine.queryQuads(q, {
            initialBindings: bindings,
            sources: [this.store],
        });
        let output = [];
        // Change named object nodes to strings for conversion to JSON
        for await (const quad of quads) {
            // console.log(quad);
            if (quad.object.termType == "NamedNode") {
                quad.object = df.literal(quad.object.value);
            }
            output.push(quad);
        }
        const j = await jsonld.fromRDF(output, { useNativeTypes: true });
        // console.log("j", j);

        // Invoke each then
        const concept = sync.then[0].concept;
        const name = sync.then[0].action;
        const actionPrefix = `${this.conceptIRI}${concept}/${name}/`;
        const context = {
            "@context": {
                "@vocab": actionPrefix,
                "input": this.actionIRI + "input",
            },
        };
        const frame = { ...context, "input": {} };
        const framed = await jsonld.frame(j, frame);
        // console.log(framed);
        // const { "@id": _, ...input } = framed.input;
        const input = this.removeIds(framed.input);
        console.log(`Called: ${concept}/${name}`);
        console.log("input: ", input);
        // Invoke concept
        const out = await this.callAction(concept, name, input);
        console.log("output:", out);
        const record = { concept, name, input, output: out, flow };
        // console.log(record);
        await this.called(record);
        // this.check();
    }
    removeIds(obj: jsonld.JsonLdDocument): jsonld.JsonLdDocument {
        if (Array.isArray(obj)) {
            return obj.map(this.removeIds);
        } else if (obj && typeof obj === "object") {
            const result: { [key: string]: unknown } = {};
            for (const [key, value] of Object.entries(obj)) {
                if (key !== "@id") {
                    result[key] = this.removeIds(value);
                }
            }
            return result;
        } else if (typeof obj === "string" && obj.includes(this.conceptIRI)) {
            return obj.split("/").at(-1);
        }
        return obj;
    }
    async callAction(concept: string, name: string, input: unknown) {
        const c = this.concepts.get(concept);
        if (!c) {
            throw new Error(`Missing concept: ${concept}`);
        }
        return await c[name].bind(c)(input);
    }
    async allBindings(stream) {
        // let result: Array<Bindings> = [];
        // return new Promise((resolve, reject) => {
        //     stream.on("data", (bindings: Bindings) => {
        //         console.log(bindings);
        //         result = [...result, bindings];
        //     });
        //     stream.on("end", () => {
        //         resolve(result);
        //     });
        // });
        return await stream.toArray();
    }
    async check() {
        const items = this.store.getQuads(null, null, null, null);
        console.log("\nChecking all quads: ");
        items.forEach((quad) => {
            console.log(
                `${quad.subject.value} ${
                    quad.predicate.value.replace(this.conceptIRI, "")
                }: ${quad.object.value} ${quad.graph.value}`,
            );
        });
        // console.log(await serializeToTurtle(this.store));
    }
    initConcept(k: string, c: unknown) {
        const iri = this.conceptIRI + k;
        return new c(iri + "/", iri, this.store);
    }
    initAllConcepts(cs) {
        for (const [k, v] of Object.entries(cs)) {
            this.concepts.set(k, this.initConcept(k, v));
        }
    }
    initGenericParameters(params) {
        for (const [k, v] of Object.entries(params)) {
            this.genericParams.set(k, v);
        }
    }
}

function serializeToTurtle(store) {
    return new Promise((resolve, reject) => {
        const writer = new Writer({ format: "text/turtle" });
        writer.addQuads([...store]);
        writer.end((error, result) => {
            if (error) {
                reject(error);
            } else {
                resolve(result);
            }
        });
    });
}
