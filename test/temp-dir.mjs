// How a test removes its folder when a program of it can still write there: a `gh` that a server started goes on after
// the server is stopped, and a `watch` may still be running. A plain removal then fails on a folder that is not empty.
import { rm } from 'node:fs/promises';

/** Removes a folder of a test, also while something writes in it: it tries again, for a few seconds at most. */
export const removeTempDir = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
