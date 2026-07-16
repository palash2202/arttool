import { openDB } from "idb";
import { SavedProject } from "../types";

const dbName = "kinetic-canvas-studio";
const storeName = "projects";
const autosaveId = "autosave";

async function getDb() {
  return openDB(dbName, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName, { keyPath: "id" });
      }
    }
  });
}

export async function saveProject(project: SavedProject) {
  const db = await getDb();
  await db.put(storeName, project);
}

export async function saveAutosave(project: Omit<SavedProject, "id" | "name" | "updatedAt">) {
  await saveProject({
    ...project,
    id: autosaveId,
    name: "Current canvas",
    updatedAt: Date.now()
  });
}

export async function loadAutosave() {
  const db = await getDb();
  return db.get(storeName, autosaveId) as Promise<SavedProject | undefined>;
}

export async function listProjects() {
  const db = await getDb();
  const projects = (await db.getAll(storeName)) as SavedProject[];
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string) {
  const db = await getDb();
  await db.delete(storeName, id);
}
