/**
 * Unit tests for the My Profile rules and the name and initials helpers (task T-720).
 *
 * Needed so the phone rule (7 to 15 digits, only +, digits, spaces, hyphens), the length limits,
 * the password checks and the initials shown in the sidebar and header stay correct. Pure functions,
 * no network.
 */
import { describe, expect, it } from "vitest";

import { displayName, initialsOf } from "@/lib/profile/display";
import {
  passwordFailure,
  profileBody,
  serverProfileErrors,
  shortId,
  validatePasswordForm,
  validateProfile,
} from "@/lib/profile/profile";

const OK = { name: "Sam", phone: "", job_title: "", department: "" };

describe("validateProfile", () => {
  it("accepts a name alone, and a phone with +, digits, spaces and hyphens", () => {
    expect(validateProfile(OK)).toEqual({});
    expect(validateProfile({ ...OK, phone: "+91 98765-43210" })).toEqual({});
  });

  it("refuses a missing name, a bad phone and over-long text", () => {
    expect(validateProfile({ ...OK, name: "  " }).name).toBeDefined();
    for (const phone of ["12345", "1".repeat(16), "98765 abc 4321", "(98765) 43210"]) {
      expect(validateProfile({ ...OK, phone }).phone).toBeDefined();
    }
    expect(validateProfile({ ...OK, job_title: "x".repeat(101) }).job_title).toBeDefined();
    expect(validateProfile({ ...OK, department: "x".repeat(100) }).department).toBeUndefined();
  });
});

describe("profileBody and server errors", () => {
  it("trims, and sends an empty optional value as null", () => {
    expect(profileBody({ name: " Sam ", phone: " ", job_title: " Head ", department: "" })).toEqual({
      name: "Sam",
      phone: null,
      job_title: "Head",
      department: null,
    });
  });

  it("maps a 422 body to the fields it names", () => {
    const errors = serverProfileErrors([{ loc: ["body", "phone"], msg: "x", type: "value_error" }]);
    expect(errors.phone).toBeDefined();
    expect(errors.name).toBeUndefined();
  });
});

describe("password checks", () => {
  it("needs the current password, 12+ characters, a different one, and a matching confirmation", () => {
    expect(validatePasswordForm({ current: "", next: "short", confirm: "other" })).toEqual({
      current: "Enter your current password.",
      next: "Use at least 12 characters.",
      confirm: "The passwords do not match.",
    });
    expect(validatePasswordForm({ current: "a-long-password-1", next: "a-long-password-1", confirm: "a-long-password-1" }).next).toMatch(
      /different/,
    );
    expect(validatePasswordForm({ current: "old-password-1", next: "new-password-123", confirm: "new-password-123" })).toEqual({});
  });

  it("maps failed answers to a clear message", () => {
    expect(passwordFailure(429).message).toMatch(/Too many wrong attempts/);
    expect(passwordFailure(undefined).message).toMatch(/Cannot reach the server/);
    expect(passwordFailure(422).field).toBe("next");
  });
});

describe("display helpers", () => {
  it("builds initials from the saved name, falling back to the email", () => {
    expect(initialsOf("Ada Lovelace", "x@example.com")).toBe("AL");
    expect(initialsOf("Plato", "x@example.com")).toBe("PL");
    expect(initialsOf("Mary Ann Smith", "x@example.com")).toBe("MS");
    expect(initialsOf(null, "grace.hopper@example.com")).toBe("GH");
    expect(displayName(null, "grace.hopper@example.com")).toBe("grace.hopper");
    expect(displayName(" Grace ", "g@example.com")).toBe("Grace");
  });

  it("shows only the first 8 characters of a long id", () => {
    expect(shortId("0f8fad5b-d9cb-469f-a165-70867728950e")).toBe("0f8fad5b");
    expect(shortId("USR1")).toBe("USR1");
  });
});
