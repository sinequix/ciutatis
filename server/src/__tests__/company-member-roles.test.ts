import { describe, expect, it } from "vitest";
import type { PermissionKey } from "@paperclipai/shared";
import { humanJoinGrantsFromDefaults } from "../services/invite-grants.js";
import { grantsForHumanRole, isReadOnlyPermission } from "../services/company-member-roles.js";

function keys(role: Parameters<typeof grantsForHumanRole>[0]): PermissionKey[] {
  return grantsForHumanRole(role).map((grant) => grant.permissionKey);
}

describe("grantsForHumanRole", () => {
  it("gives viewers read keys and no mutation keys", () => {
    const viewer = keys("viewer");
    expect(viewer.length).toBeGreaterThan(0);
    expect(viewer).toContain("institutions:read");
    expect(viewer).toContain("activity:read");
    expect(viewer).not.toContain("agents:create");
    expect(viewer.every((key) => isReadOnlyPermission(key))).toBe(true);
  });

  it("gives auditors audit read and no mutation keys", () => {
    const auditor = keys("auditor");
    expect(auditor).toEqual(expect.arrayContaining(["government:audit.read", "activity:read"]));
    expect(auditor).not.toContain("agents:create");
    expect(auditor.every((key) => isReadOnlyPermission(key))).toBe(true);
  });

  it("lets owners hire agents and keeps that key off viewers", () => {
    expect(keys("owner")).toContain("agents:create");
    expect(keys("admin")).toContain("agents:create");
    expect(keys("operator")).not.toContain("agents:create");
  });
});

describe("humanJoinGrantsFromDefaults", () => {
  it("uses the role ceiling when the invite does not list grants", () => {
    const grants = humanJoinGrantsFromDefaults({ human: { role: "viewer" } });
    expect(grants.map((grant) => grant.permissionKey)).toEqual(keys("viewer"));
  });

  it("drops requested grants that exceed the role ceiling", () => {
    const grants = humanJoinGrantsFromDefaults({
      human: {
        role: "viewer",
        grants: [
          { permissionKey: "agents:create", scope: null },
          { permissionKey: "activity:read", scope: null },
        ],
      },
    });
    expect(grants.map((grant) => grant.permissionKey)).toEqual(["activity:read"]);
  });
});
