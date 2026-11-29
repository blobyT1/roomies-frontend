import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const attemptWindowMs = 15 * 60 * 1000;
const maxAttempts = 5;
const maxClients = 1_000;
const maxConcurrentChecks = 4;

const attempts = new Map();
let checksInFlight = 0;

function validPasswordInput(password) {
  return typeof password === "string" && password.length > 0 && Buffer.byteLength(password) <= 256;
}

export async function createDemoPasswordHash(password) {
  if (!validPasswordInput(password)) throw new Error("Enter a password of at most 256 UTF-8 bytes.");
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt, 32, scryptOptions);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

function reserveAttempt(address) {
  const now = Date.now();
  let bucket = attempts.get(address);
  if (!bucket || bucket.expiresAt <= now) {
    if (attempts.size >= maxClients) {
      for (const [client, entry] of attempts) {
        if (entry.expiresAt <= now) attempts.delete(client);
      }
      if (attempts.size >= maxClients) return null;
    }
    bucket = { count: 0, expiresAt: now + attemptWindowMs };
    attempts.set(address, bucket);
  }
  if (bucket.count >= maxAttempts) return null;
  bucket.count++;
  return bucket;
}

export async function checkDemoPassword(password, verifier, address) {
  const match = /^scrypt:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(verifier);
  if (!match) return "unavailable";
  if (!validPasswordInput(password)) return "invalid";
  if (checksInFlight >= maxConcurrentChecks) return "limited";
  const bucket = reserveAttempt(address);
  if (!bucket) return "limited";

  checksInFlight++;
  try {
    const [, salt, hash] = match;
    const candidate = await deriveKey(password, Buffer.from(salt, "hex"), 32, scryptOptions);
    if (!timingSafeEqual(candidate, Buffer.from(hash, "hex"))) return "invalid";
    if (attempts.get(address) === bucket) attempts.delete(address);
    return "valid";
  } catch {
    return "unavailable";
  } finally {
    checksInFlight--;
  }
}
