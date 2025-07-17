import {
    anyOfString,
    between,
    char,
    choice,
    coroutine,
    either,
    endOfInput,
    everyCharUntil,
    fail,
    getData,
    letters,
    lookAhead,
    many1,
    namedSequenceOf,
    optionalWhitespace as oW,
    Parser,
    possibly,
    recursiveParser,
    sepBy,
    setData,
    str,
    whitespace as w,
} from "npm:arcsecond";

const whitespace = coroutine((run) => {
    run(w);
    while (true) {
        const c = run(possibly(lookAhead(char("#"))));
        if (!c) {
            break;
        }
        run(everyCharUntil(choice([char("\n"), endOfInput])));
        run(oW);
    }
});
const optionalWhitespace = coroutine((run) => {
    run(oW);
    while (true) {
        const c = run(possibly(lookAhead(char("#"))));
        if (!c) {
            break;
        }
        run(everyCharUntil(choice([char("\n"), endOfInput])));
        run(oW);
    }
});

const padded = between(optionalWhitespace)(optionalWhitespace);
const syncLabel = padded(choice([str("SYNC"), str("sync")]));
const whenLabel = padded(choice([str("WHEN"), str("when")]));
const whereLabel = padded(choice([str("WHERE"), str("where")]));
const thenLabel = padded(choice([str("THEN"), str("then")]));
const unavailable = choice([whitespace, anyOfString(":[]{}")]);

const qname = coroutine((run) => {
    const prefix = run(getData);
    const name = run(letters);
    run(char(":"));
    if (prefix) {
        return `${prefix}:${name}`;
    }
    return `${name}:`;
});

const recordBracketed = between(char("["))(char("]"));
const graphBracketed = between(char("{"))(char("}"));
const insideRecord = everyCharUntil(choice([whitespace, char("["), char("]")]));
const insideGraph = everyCharUntil(choice([whitespace, char("{"), char("}")]));
const whitespaceSeparated = sepBy(whitespace);

const recordElement: Parser<string, string, unknown> = recursiveParser(() =>
    choice([record, qname, insideRecord])
);
const graphElement: Parser<string, string, unknown> = recursiveParser(() =>
    choice([graph, qname, insideGraph])
);

const record = recordBracketed(whitespaceSeparated(recordElement))
    .map((v) => `[${v.join(" ")}]`);
const graph = graphBracketed(whitespaceSeparated(graphElement))
    .map((v) => `{${v.join(" ")}}`);

const actionCall = coroutine((run) => {
    run(optionalWhitespace);
    const concept = run(letters);
    run(char("/"));
    const action = run(letters);
    run(char(":"));
    run(whitespace);

    // Add prefix
    const prefix = `${concept}_${action}`;
    run(setData(prefix));
    const input = run(record);
    run(whitespace);

    const result: Record<string, unknown> = { concept, action, input };
    const called = run(either(lookAhead(str("=>"))));
    if (!called.isError) {
        run(str("=>"));
        run(whitespace);
        const output = run(record);
        run(whitespace);
        result["output"] = output;
    }

    return result;
});

const actionList = coroutine((run) => {
    run(char("{"));
    const actions = run(many1(actionCall));
    run(char("}"));
    return actions;
});

let conceptNames;

const conceptGraph = coroutine((run) => {
    run(optionalWhitespace);
    const concept = run(letters);
    run(char(":"));
    run(whitespace);
    run(setData(concept));
    const g = run(graph);
    conceptNames.add(concept);
    return `GRAPH concept:${concept} ${g}`;
});

const something = coroutine((run) => {
    const s = run(everyCharUntil(choice([whitespace, endOfInput])));
    run(optionalWhitespace);
    return s;
});

const whereGraph = many1(choice([conceptGraph, something])).map((v) => {
    return v.join(" ");
});

const syncName = coroutine((run) => {
    run(syncLabel);
    return run(letters);
});

// Can use sparql's select * for now
function findActionVariables(actions) {
    const bindings = new Set();
    actions.forEach((action) => {
        const { input, output } = action;
        if (input) {
            const inputVars = input.split(" ").filter((el) => el[0] == "?");
            // console.log(inputVars);
        }
        if (output) {
        }
    });
}

function findWhereVariables(where: string) {
    const whereVars = where.split(" ").filter((el) => el[0] == "?");
    return whereVars;
}

const when = coroutine((run) => {
    run(whenLabel);
    const g: string = run(graph);
    const actions = actionList.run(g);
    if (actions.isError) {
        run(fail(actions.error));
        return;
    }
    findActionVariables(actions.result);
    return actions.result;
});
const where = coroutine((run) => {
    run(whereLabel);
    const g: string = run(graph);
    conceptNames = new Set();
    const whereContents = whereGraph.run(g);
    if (whereContents.isError) {
        run(fail(whereContents.error));
        return;
    }
    return {
        result: whereContents.result,
        concepts: structuredClone(conceptNames),
        vars: findWhereVariables(whereContents.result),
    };
});
const then = coroutine((run) => {
    run(thenLabel);
    const g: string = run(graph);
    const actions = actionList.run(g);
    if (actions.isError) {
        run(fail(actions.error));
        return;
    }
    return actions.result;
});

const sync = namedSequenceOf([["sync", syncName], ["when", when], [
    "where",
    possibly(where),
], [
    "then",
    then,
]]);

export const parser = many1(sync);

export function reifyBlanks(s: string) {
    let counter = 0;
    const appends: Array<string> = [];
    const argElement: Parser<string, string, unknown> = recursiveParser(() =>
        choice([args, insideRecord])
    );
    const args = recordBracketed(whitespaceSeparated(argElement))
        .map((v) => {
            const blankVar = `?_b${counter}`;
            const all = ` .\n${blankVar} ${v.join(" ")} `;
            appends.push(all);
            counter += 1;
            return blankVar;
        });

    const a = args.run(s);
    if (a.isError) return a.error;

    return `${a.result} ${appends.reverse().join("")}`;
}

if (import.meta.main) {
    const f = await Deno.readTextFile("./syncs/users.sync");
    // const output = parser.run(test);
    const output = parser.run(f);
    // console.log(output.result);
}
