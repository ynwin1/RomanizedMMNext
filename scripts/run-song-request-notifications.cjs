// The dedicated worker build is separate from the Next.js server and test build.
const Module = require("node:module");
const path = require("node:path");
const compiled = path.resolve(__dirname, "../.notification-dist");
const resolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  return resolve.call(this, request.startsWith("@/") ? path.join(compiled, request.slice(2)) : request, parent, isMain, options);
};

const mongoose = require("mongoose");
const { runSongRequestNotificationBatch } = require(path.join(compiled, "infrastructure/notifications/song-request-notification-job.js"));
const { EmailSendError } = require(path.join(compiled, "shared/email.js"));

(async () => {
  try {
    const summary = await runSongRequestNotificationBatch();
    // Counts only: never print recipients, credentials, bodies or raw provider errors.
    process.stdout.write(JSON.stringify(summary) + "\n");
  } catch (error) {
    process.stderr.write(error instanceof EmailSendError ? error.message + "\n" : "Notification batch failed. Unfinished leases will recover on a later run.\n");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})().catch(() => { process.stderr.write("Notification runner shutdown failed.\n"); process.exitCode = 1; });
