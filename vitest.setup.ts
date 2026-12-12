import { vi } from "vitest";

// `expo-file-system` cannot be loaded in Node: it pulls native module
// registration and React Native's Flow-typed sources. Give every test a working
// in-memory implementation instead, so app modules that keep files on disk stay
// importable. Tests that need to assert on calls can still `vi.mock` it.
vi.mock("expo-file-system", async () => import("./test/mocks/expo-file-system"));
