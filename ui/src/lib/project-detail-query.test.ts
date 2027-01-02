import { type QueryClient, QueryObserver } from "@tanstack/react-query";
import type { Project, ProjectWorkspace } from "@paperclipai/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createConnectivityStore } from "./connectivity";
import { startPersistedQueryCache } from "./persisted-query-cache";
import { projectDetailQueryOptions } from "./project-detail-query";
import { createAppQueryClient } from "./query-client";
import { queryKeys } from "./queryKeys";
import { applyRootShellQueryDefaults } from "./root-shell-query-defaults";

const projects = vi.hoisted(() => ({ get: vi.fn(), list: vi.fn() }));
vi.mock("@/api/projects", () => ({ projectsApi: projects }));
vi.mock("@/api/auth", () => ({ authApi: { getSession: vi.fn() } }));

const USER_ID = "alice";
const COMPANY_ID = "company-one";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const LIST_KEY = queryKeys.projects.list(COMPANY_ID, { includeArchived: true });

class MemoryStorage {
  values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

function workspaces(count: number): ProjectWorkspace[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `workspace-${index + 1}`,
    projectId: PROJECT_ID,
    companyId: COMPANY_ID,
    name: `org/repo-${index + 1}`,
    repoUrl: `https://github.com/org/repo-${index + 1}`,
  }) as unknown as ProjectWorkspace);
}

function project(workspaceCount: number): Project {
  return {
    id: PROJECT_ID,
    companyId: COMPANY_ID,
    urlKey: "repository-acceptance",
    name: "Repository acceptance",
    archivedAt: null,
    workspaces: workspaces(workspaceCount),
  } as unknown as Project;
}

const disposers: Array<() => void> = [];

/** The app's client with the query defaults of `main.tsx`, and the saved read cache on. */
function openPage(storage: MemoryStorage) {
  const client = createAppQueryClient(
    { connectivity: createConnectivityStore({ browserOnline: true }) },
    { defaultOptions: { queries: { staleTime: 30_000, gcTime: 5 * 60_000, refetchOnWindowFocus: true } } },
  );
  applyRootShellQueryDefaults(client);
  const cache = startPersistedQueryCache(client, { storage, buildId: "build-one", eventTarget: null, debounceMs: 100_000 });
  disposers.push(() => { cache.dispose(); client.clear(); });
  return { client, cache };
}

function signIn(client: QueryClient) {
  client.setQueryData(queryKeys.auth.session, {
    session: { id: `session-${USER_ID}`, userId: USER_ID },
    user: { id: USER_ID, name: USER_ID, email: `${USER_ID}@example.test`, image: null },
  });
  client.setQueryData(queryKeys.companies.list(USER_ID), { companies: [{ id: COMPANY_ID, name: "Example" }], unauthorized: false });
}

/** Mounts the project detail read the way the project page does and waits for it to settle. */
async function readProjectDetail(client: QueryClient, projectRef: string) {
  const observer = new QueryObserver(client, projectDetailQueryOptions(client, projectRef, COMPANY_ID));
  const unsubscribe = observer.subscribe(() => {});
  disposers.push(unsubscribe);
  await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(false));
  return observer.getCurrentResult();
}

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  vi.clearAllMocks();
});

describe("project detail seeded from the company project list", () => {
  it("reads the project again when the list was restored from the saved cache of an earlier page", async () => {
    // The earlier page read the list while repositories were still being added.
    const storage = new MemoryStorage();
    const earlier = openPage(storage);
    signIn(earlier.client);
    earlier.client.setQueryData(LIST_KEY, [project(35)], { updatedAt: Date.now() - 1_000 });
    earlier.cache.flush();

    // The page is loaded again a second later. The server now has 41 repositories.
    projects.get.mockResolvedValue(project(41));
    const reloaded = openPage(storage);
    const restored = reloaded.client.getQueryState<Project[]>(LIST_KEY);
    expect(restored?.data?.[0]?.workspaces).toHaveLength(35);
    expect(restored?.isInvalidated).toBe(true);

    const detail = await readProjectDetail(reloaded.client, PROJECT_ID);

    expect(projects.get).toHaveBeenCalledTimes(1);
    expect(projects.get).toHaveBeenCalledWith(PROJECT_ID, COMPANY_ID);
    expect(detail.data?.workspaces).toHaveLength(41);
  });

  it("reads the project again when the list in memory is invalidated and not yet answered", async () => {
    const page = openPage(new MemoryStorage());
    signIn(page.client);
    page.client.setQueryData(LIST_KEY, [project(35)]);
    await page.client.invalidateQueries({ queryKey: queryKeys.projects.all(COMPANY_ID), refetchType: "none" });
    projects.get.mockResolvedValue(project(41));

    const detail = await readProjectDetail(page.client, "repository-acceptance");

    expect(projects.get).toHaveBeenCalledTimes(1);
    expect(detail.data?.workspaces).toHaveLength(41);
  });

  it("shows the list's project at once while the project is read again", async () => {
    const page = openPage(new MemoryStorage());
    signIn(page.client);
    page.client.setQueryData(LIST_KEY, [project(35)]);
    await page.client.invalidateQueries({ queryKey: queryKeys.projects.all(COMPANY_ID), refetchType: "none" });
    projects.get.mockImplementation(() => new Promise<never>(() => {}));

    const observer = new QueryObserver(page.client, projectDetailQueryOptions(page.client, PROJECT_ID, COMPANY_ID));
    disposers.push(observer.subscribe(() => {}));

    expect(observer.getCurrentResult().data?.workspaces).toHaveLength(35);
    expect(observer.getCurrentResult().isFetching).toBe(true);
  });

  it("does not read the project when the list was answered in this page", async () => {
    const page = openPage(new MemoryStorage());
    signIn(page.client);
    page.client.setQueryData(LIST_KEY, [project(41)]);
    projects.get.mockResolvedValue(project(41));

    const detail = await readProjectDetail(page.client, PROJECT_ID);

    expect(detail.data?.workspaces).toHaveLength(41);
    expect(projects.get).not.toHaveBeenCalled();
    // The spy is live: the same read goes to the server once the list is invalidated.
    await page.client.invalidateQueries({ queryKey: queryKeys.projects.all(COMPANY_ID), refetchType: "none" });
    await readProjectDetail(page.client, "repository-acceptance");
    expect(projects.get).toHaveBeenCalledTimes(1);
  });
});
