"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createGeminiClient, pickModels, buildPrompt, parseAdvice } = require("../src/gemini");
const { jsonResponse, GOOD_ADVICE } = require("./helpers");

const model = (name, methods = ["generateContent"]) => ({ name: `models/${name}`, supportedGenerationMethods: methods });
const context = { place: "Hyderabad, India", aqi: 80, band: { label: "Moderate" }, pollutants: { pm2_5: 10 }, profile: "asthma", bestHour: "07:00" };
const candidate = (obj) => jsonResponse({ candidates: [{ content: { parts: [{ text: typeof obj === "string" ? obj : JSON.stringify(obj) }] } }] });

/** Fake fetch: ListModels returns `models`; generateContent responses are taken from `script[modelName]`. */
function fakeFetch({ models = [model("gemini-flash-latest"), model("gemini-flash-lite-latest")], script = {} } = {}) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    if (url.includes("/models?")) return jsonResponse({ models });
    const name = url.split("/models/")[1].split(":")[0];
    const queue = script[name] || [];
    return queue.length > 1 ? queue.shift() : queue[0] || jsonResponse({}, 404);
  };
  return { fn, calls };
}

const client = (fetchStub, apiKey = "key") => createGeminiClient({ apiKey, fetchFn: fetchStub.fn, retryDelayMs: 0 });

test("pickModels() keeps usable flash text models and prefers -latest aliases", () => {
  const out = pickModels([model("gemini-2.5-flash-image"), model("gemini-flash-lite-latest"), model("gemini-2.5-flash"),
    model("gemini-flash-latest"), model("text-embedding-004", ["embedContent"]), model("gemini-2.5-pro")]);
  assert.strictEqual(out[0], "gemini-flash-latest");
  assert.ok(out.includes("gemini-2.5-flash"));
  assert.ok(!out.includes("gemini-2.5-flash-image"));
  assert.ok(!out.includes("gemini-2.5-pro"));
});

test("buildPrompt() includes the place, AQI band and profile", () => {
  const prompt = buildPrompt(context);
  for (const part of ["Hyderabad, India", "Moderate", "asthma", "07:00"]) assert.ok(prompt.includes(part), part);
});

test("parseAdvice() trims lists to 3 items and rejects malformed output", () => {
  assert.strictEqual(parseAdvice(JSON.stringify(GOOD_ADVICE)).routines.length, 3);
  assert.throws(() => parseAdvice("not json"));
  assert.throws(() => parseAdvice(JSON.stringify({ ...GOOD_ADVICE, routines: [] })), /bad_shape/);
  assert.throws(() => parseAdvice(JSON.stringify({ ...GOOD_ADVICE, summary: 5 })), /bad_shape/);
});

test("advise() returns parsed advice from the first working model", async () => {
  const stub = fakeFetch({ script: { "gemini-flash-latest": [candidate(GOOD_ADVICE)] } });
  const result = await client(stub).advise(context);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.advice.summary, GOOD_ADVICE.summary);
});

test("advise() moves to the next model when one returns 404", async () => {
  const stub = fakeFetch({ script: { "gemini-flash-latest": [jsonResponse({}, 404)], "gemini-flash-lite-latest": [candidate(GOOD_ADVICE)] } });
  assert.strictEqual((await client(stub).advise(context)).ok, true);
});

test("advise() retries once on 503 and then succeeds", async () => {
  const stub = fakeFetch({ script: { "gemini-flash-latest": [jsonResponse({}, 503), candidate(GOOD_ADVICE)] } });
  assert.strictEqual((await client(stub).advise(context)).ok, true);
  assert.strictEqual(stub.calls.filter((u) => u.includes("gemini-flash-latest:generate")).length, 2);
});

test("advise() reports every failure reason when all models fail", async () => {
  const stub = fakeFetch({ script: { "gemini-flash-latest": [jsonResponse({}, 503)], "gemini-flash-lite-latest": [candidate("garbage")] } });
  const result = await client(stub).advise(context);
  assert.strictEqual(result.ok, false);
  assert.match(result.reason, /gemini-flash-latest:503/);
  assert.match(result.reason, /gemini-flash-lite-latest:SyntaxError/);
});

test("advise() reports a missing key without calling the network", async () => {
  const stub = fakeFetch();
  const result = await client(stub, "").advise(context);
  assert.deepStrictEqual(result, { ok: false, reason: "no_api_key_set" });
  assert.strictEqual(stub.calls.length, 0);
});

test("getModels() falls back to the static list when ListModels fails", async () => {
  const failing = { fn: async () => { throw new Error("offline"); }, calls: [] };
  const list = await client(failing).getModels();
  assert.ok(list.includes("gemini-flash-latest"));
});

test("getModels() caches the discovered list", async () => {
  const stub = fakeFetch();
  const c = client(stub);
  await c.getModels();
  await c.getModels();
  assert.strictEqual(stub.calls.filter((u) => u.includes("/models?")).length, 1);
});

test("probe() reports status for the first models", async () => {
  const stub = fakeFetch({ script: { "gemini-flash-latest": [jsonResponse({}, 200)], "gemini-flash-lite-latest": [jsonResponse({}, 503)] } });
  const result = await client(stub).probe();
  assert.deepStrictEqual(result.models.map((m) => m.status), [200, 503]);
  assert.ok(result.available.includes("gemini-flash-latest"));
});
