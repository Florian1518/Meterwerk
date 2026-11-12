import { defineConfig } from "prisma/config";

// Offline client generation for local tests only. No datasource URL is defined;
// this configuration is never used by migrate, seed, restore, or application runtime.
export default defineConfig({
  schema: "prisma/schema.prisma",
});
