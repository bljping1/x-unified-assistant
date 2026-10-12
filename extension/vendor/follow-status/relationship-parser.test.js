import test from "node:test";
import assert from "node:assert/strict";
import "./relationship-parser.js";
const { extractRelationships, normalizeHandle } = globalThis.XFollowStatusParser;

test("normalizes X handles", () => {
  assert.equal(normalizeHandle(" @Ahab_Developer "), "ahab_developer");
  assert.equal(normalizeHandle(null), "");
});

test("extracts both relationship directions from nested X users", () => {
  const payload = {
    data: {
      entries: [
        {
          user: {
            __typename: "User",
            core: { screen_name: "SusanRyanLin" },
            relationship_perspectives: { following: true, followed_by: false }
          }
        },
        {
          nested: {
            __typename: "User",
            core: { screen_name: "NoFollow" },
            relationship_perspectives: { following: false, followed_by: true }
          }
        }
      ]
    }
  };

  assert.deepEqual(extractRelationships(payload), [
    { handle: "susanryanlin", following: true, followedBy: false },
    { handle: "nofollow", following: false, followedBy: true }
  ]);
});

test("does not turn a missing relationship field into a false status", () => {
  const payload = {
    __typename: "User",
    core: { screen_name: "Partial" },
    relationship_perspectives: { following: true }
  };

  assert.deepEqual(extractRelationships(payload), [{ handle: "partial", following: true, followedBy: null }]);
});

test("keeps explicit false, partial unknown and rejects non-boolean relationship values", () => {
  const user = (handle, relation) => ({ core: { screen_name: handle }, relationship_perspectives: relation });
  assert.deepEqual(extractRelationships([
    user("Neither", { following: false, followed_by: false }),
    user("PartialFalse", { following: false }),
    user("PartialTrue", { followed_by: true }),
    user("Strings", { following: "false", followed_by: 0 }),
    user("Missing", {})
  ]), [
    { handle: "neither", following: false, followedBy: false },
    { handle: "partialfalse", following: false, followedBy: null },
    { handle: "partialtrue", following: null, followedBy: true }
  ]);
});

test("partial observations preserve explicit false without turning missing fields into false", () => {
  assert.deepEqual(extractRelationships([
    { core: { screen_name: "Same" }, relationship_perspectives: { following: false } },
    { core: { screen_name: "Same" }, relationship_perspectives: { followed_by: true } }
  ]), [{ handle: "same", following: false, followedBy: true }]);
});
