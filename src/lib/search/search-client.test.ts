import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildSearchQueryString } from "./search-client";

describe("search client (vault UI wiring)", () => {
  it("builds unified /api/search query string", () => {
    const qs = buildSearchQueryString({
      q: "Two-stage pipeline / OpenMAIC",
      mode: "semantic",
      type: "note",
      page: 1,
      limit: 20,
    });
    assert.match(qs, /^\?/);
    assert.match(qs, /mode=semantic/);
    assert.match(qs, /type=note/);
    assert.doesNotMatch(qs, /\/api\/search\/semantic/);
  });
});