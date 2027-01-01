import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { renderSongRequestTestEmail } = require("../.test-dist/modules/requests/application/song-request-notification-email.js");
const { sendSongRequestTestEmail } = require("../.test-dist/infrastructure/notifications/song-request-email-test.js");
const { EmailSendError } = require("../.test-dist/shared/email.js");

const args = process.argv.slice(2);
if (args.length === 0 || (args.length === 1 && args[0] === "--html")) {
  const preview = renderSongRequestTestEmail();
  process.stdout.write(args[0] === "--html" ? preview.html + "\n" : preview.subject + "\n\n" + preview.text + "\n");
} else if (args.length === 1 && args[0] === "--send") {
  try {
    const receipt = await sendSongRequestTestEmail("SEND_TEST_EMAIL");
    process.stdout.write("Test email accepted by Resend (not a delivery confirmation). Provider ID: " + receipt.providerMessageId + "\n");
  } catch (error) {
    process.stderr.write(error instanceof EmailSendError
      ? error.message + "\n"
      : "Test email failed. Check configuration.\n");
    if (error instanceof EmailSendError && error.kind === "ambiguous") {
      process.stderr.write("Check the Resend dashboard before initiating another test.\n");
    }
    process.exitCode = 1;
  }
} else {
  process.stderr.write("Usage: npm run notifications:test-email -- [--html | --send]\n");
  process.exitCode = 1;
}
