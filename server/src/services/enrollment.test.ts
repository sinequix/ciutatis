import { describe, expect, it } from "vitest";
import {
  canPatchGovernmentMember,
  nextEnrollmentStatus,
  platformCanReadGovernmentCosts,
  platformCanReplaceEntitlements,
} from "./enrollment.js";

describe("enrollment transitions", () => {
  it("walks claim, review, and pause without skipping states", () => {
    expect(nextEnrollmentStatus("draft", "submit")).toBe("submitted");
    expect(nextEnrollmentStatus("submitted", "reject")).toBe("draft");
    expect(nextEnrollmentStatus("submitted", "provision")).toBe("provisioning");
    expect(nextEnrollmentStatus("active", "pause")).toBe("paused");
    expect(nextEnrollmentStatus("paused", "resume")).toBe("active");
    expect(nextEnrollmentStatus("active", "suspend")).toBe("suspended");
    expect(nextEnrollmentStatus("paused", "archive")).toBe("archived");
  });

  it("refuses transitions that skip the machine", () => {
    expect(nextEnrollmentStatus("draft", "provision")).toBeNull();
    expect(nextEnrollmentStatus("active", "submit")).toBeNull();
    expect(nextEnrollmentStatus("archived", "resume")).toBeNull();
  });
});

describe("platform government access", () => {
  it("lets platform support read another government's costs and not change members or entitlements", () => {
    expect(platformCanReadGovernmentCosts("platform_support")).toBe(true);
    expect(platformCanReplaceEntitlements("platform_support")).toBe(false);
    expect(canPatchGovernmentMember("platform_support", "owner", false)).toBe(false);
    expect(canPatchGovernmentMember("platform_support", null, false)).toBe(false);
  });

  it("lets a government owner replace nothing on entitlements and manage members", () => {
    expect(platformCanReplaceEntitlements(null)).toBe(false);
    expect(canPatchGovernmentMember(null, "owner", false)).toBe(true);
    expect(canPatchGovernmentMember(null, "viewer", false)).toBe(false);
  });
});
