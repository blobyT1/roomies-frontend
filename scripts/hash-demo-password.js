import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createDemoPasswordHash } from "#lib/server/demo-password.js";

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("Run this command in an interactive terminal.");
  process.exitCode = 1;
} else {
  // Keep readline's terminal controls while hiding the entered password.
  const hiddenOutput = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const terminal = createInterface({ input: process.stdin, output: hiddenOutput, terminal: true });
  process.stdout.write("Demo password: ");
  let password;
  try {
    password = await terminal.question("");
  } finally {
    terminal.close();
    process.stdout.write("\n");
  }
  try {
    console.log(`DEMO_PASSWORD_HASH=${await createDemoPasswordHash(password)}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
