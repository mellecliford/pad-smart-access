import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ownerSetupIsOpen } from "./staff-enrolment.ts";

describe("ownerSetupIsOpen", () => {
  it("is closed once a super administrator exists", () => {
    assert.equal(ownerSetupIsOpen({ superAdminCount: 1, bootstrapCode: "secret", nodeEnv: "development" }), false);
  });
  it("is closed in production when no set-up code is configured", () => {
    assert.equal(ownerSetupIsOpen({ superAdminCount: 0, bootstrapCode: "", nodeEnv: "production" }), false);
  });
  it("is open only for the first owner when a set-up code can be used", () => {
    assert.equal(ownerSetupIsOpen({ superAdminCount: 0, bootstrapCode: "secret", nodeEnv: "production" }), true);
    assert.equal(ownerSetupIsOpen({ superAdminCount: 0, bootstrapCode: "secret", nodeEnv: "development" }), true);
    assert.equal(ownerSetupIsOpen({ superAdminCount: 0, bootstrapCode: "", nodeEnv: "development" }), true);
  });
});
