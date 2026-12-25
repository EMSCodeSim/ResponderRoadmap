const sources = new Set(["starter-kit-2027", "ems-ce-planner-2027", "homepage", "pricing", "task-book-demo", "digital-task-books"]);

export function acquisitionSource(value: unknown) {
  return typeof value === "string" && sources.has(value) ? value : null;
}
