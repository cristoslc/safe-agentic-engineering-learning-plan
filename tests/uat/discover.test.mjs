// Unit tests for the page-discovery expectations.
//
// These read course.json and module JSON into the same pure expectations the
// runner hands to the assertions. The browser half stays out of it.
//
// Run: npm run test:uat

import { test } from "node:test";
import assert from "node:assert/strict";

import { stripExpectation } from "../../scripts/uat/discover.mjs";

test("strip uses build_order neighbors and their manifest status", () => {
  const course = {
    build_order: ["foundations", "csharp", "rust"],
    modules: [
      { id: "foundations", title: "What Safe Means", status: "live" },
      { id: "csharp", title: "C# Track", status: "live" },
      { id: "rust", title: "Rust Track", status: "planned" },
    ],
  };
  const middle = stripExpectation(course, course.modules[1]);
  assert.equal(middle.pagePath, "/csharp/");
  assert.deepEqual(middle.prev, {
    id: "foundations",
    title: "What Safe Means",
    status: "live",
  });
  assert.deepEqual(middle.next, { id: "rust", title: "Rust Track", status: "planned" });

  const first = stripExpectation(course, course.modules[0]);
  assert.equal(first.prev, null);
  const last = stripExpectation(course, course.modules[2]);
  assert.equal(last.next, null);
});

test("strip returns null for a module outside build_order", () => {
  const course = {
    build_order: ["foundations"],
    modules: [{ id: "foundations", title: "What Safe Means", status: "live" }],
  };
  assert.equal(stripExpectation(course, { id: "rubric" }), null);
});

test("strip fails loud when build_order names an unknown module", () => {
  const course = {
    build_order: ["foundations", "ghost"],
    modules: [{ id: "foundations", title: "What Safe Means", status: "live" }],
  };
  assert.throws(
    () => stripExpectation(course, course.modules[0]),
    /build_order names ghost, which is not a declared module/,
  );
});
