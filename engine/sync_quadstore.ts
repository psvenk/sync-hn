import { DataFactory } from "npm:rdf-data-factory";
import { Quadstore } from "npm:quadstore";
import { MemoryLevel } from "npm:memory-level";
import { Engine } from "npm:quadstore-comunica";
import { Parser as RDFParser, Store } from "npm:n3";
import {
    Bindings,
    BindingsFactory,
} from "npm:@comunica/utils-bindings-factory";
import { generate } from "jsr:@std/uuid/unstable-v7";
import jsonld from "npm:jsonld";

const df = new DataFactory();
const bf = new BindingsFactory(df);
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
    constructor(
        public readonly conceptIRI: string,
        public readonly actionIRI: string,
        public readonly actionGraph: string,
        public readonly backend = new MemoryLevel(),
    ) {
        this.store = new Quadstore({ backend, dataFactory: df });
        this.engine = new Engine(this.store);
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
        await this.store.multiPut(quads);
        // await this.check();
    }
    async called(record: ActionCalled) {
        const { concept, name, input, output, flow } = record;
        const action = "urn:uuid:" + generate();
        await this.perform(action, concept, name, input, flow);
        await this.performed(action, concept, name, output);
        await this.syncAction(concept, name, flow);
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
        let irisContext = {};
        // iris.forEach((iri) => {
        //     irisContext = {
        //         ...irisContext,
        //         [iri]: { "@id": iri, "@type": "@id" },
        //     };
        // });
        const context = {
            "@context": {
                "@vocab": actionPrefix,
                [inOrOut]: this.actionIRI + inOrOut,
                "concept": this.actionIRI + "concept",
                "name": this.actionIRI + "name",
                "flow": this.actionIRI + "flow",
                ...irisContext,
            },
        };
        return context;
    }
    actionPrefix(concept: string, name: string) {
        return `PREFIX ${concept}_${name}: <${this.conceptIRI}${concept}/${name}/>\n`;
    }
    async syncAction(concept: string, name: string, flow: string) {
        const pending = this.syncLookup[this.actionKey(concept, name)];
        for (const sync of pending) {
            let i = 0;
            let matchWhen = "";
            let matchInOut = "";
            let prefixes = new Set([`PREFIX : <${this.actionIRI}>\n`]);
            for (const w of sync.when) {
                prefixes.add(this.actionPrefix(w.concept, w.action));
                const wq = `
?_a${i} :flow <${flow}> ;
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
            const stream = await this.engine.queryBindings(q);
            const matches: Array<Bindings> = await this.allBindings(stream);
            for (const match of matches) {
                const vars = Array.from(match.keys()).map((k) => `?${k.value}`);
                // console.log("\nFound bindings: ", vars);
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
        let vars = Array.from(bindings.keys()).map((k) => `?${k.value}`);
        vars = new Set([...vars, ...sync.where.vars]);
        vars = Array.from(vars);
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
${sync.where.result}`;
        console.log(q);
        const stream = await this.engine.queryBindings(q, {
            initialBindings: bindings,
        });

        const matches: Array<Bindings> = await this.allBindings(stream);
        for await (const match of matches) {
            const vars = Array.from(match.keys()).map((k) => `?${k.value}`);
            console.log("\nFound where bindings: ", vars);
            console.log(match.toString());
        }
        return matches;
    }
    syncIri(sync_name: string) {
        return this.actionGraph + "syncs/" + sync_name;
    }
    async addSyncEdges(bindings: Bindings, sync_name: string, action: string) {
        for (const binding of bindings) {
            const [variable, node] = binding;
            if (variable.value.startsWith("_a")) {
                const edge = df.quad(
                    df.namedNode(node.value),
                    df.namedNode(this.syncIri(sync_name)),
                    df.namedNode(action),
                    df.namedNode(this.actionGraph),
                );
                await this.store.put(edge);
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
    :flow <${flow}> ;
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
        console.log(q);
        const quads = await this.engine.queryQuads(q, {
            initialBindings: bindings,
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
        const { "@id": _, ...input } = framed.input;
        console.log(input);
        // Invoke concept
        const out = await this.callAction(concept, name, input);
        console.log("out:", out);
        const record = { concept, name, input, output: out, flow };
        console.log(record);
        await this.called(record);
        this.check();
    }
    async callAction(concept: string, name: string, input: unknown) {
        const c = this.concepts.get(concept);
        if (!c) {
            throw new Error(`Missing concept: ${concept}`);
        }
        return await c[name].bind(c)(input);
    }
    allBindings(stream) {
        let result: Array<Bindings> = [];
        return new Promise((resolve, reject) => {
            stream.on("data", (bindings: Bindings) => {
                console.log(bindings);
                result = [...result, bindings];
            });
            stream.on("end", () => {
                resolve(result);
            });
        });
    }
    async check() {
        const { items } = await this.store.get({});
        console.log("\nChecking all quads: ");
        items.forEach((quad) => {
            console.log(
                `${quad.subject.value} ${
                    quad.predicate.value.replace(this.conceptIRI, "")
                }: ${quad.object.value}`,
            );
        });
    }
    initConcept(k: string, c: unknown) {
        const iri = this.conceptIRI + k;
        return new c(iri + "/", iri, this.conceptStore);
    }
    async initAllConcepts(cs, conceptStore = new Store()) {
        await this.store.open();
        this.conceptStore = conceptStore;
        for (const [k, v] of Object.entries(cs)) {
            this.concepts.set(k, this.initConcept(k, v));
        }
    }
}
