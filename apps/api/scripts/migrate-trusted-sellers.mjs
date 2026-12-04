// One-time move from the TRUSTED_SELLER_EMAILS env list to seller status stored on each user.
//
//   node scripts/migrate-trusted-sellers.mjs            # dry run: shows what would change
//   node scripts/migrate-trusted-sellers.mjs --apply    # writes the changes
//
// Reads MONGODB_URI, MONGODB_DB_NAME, TRUSTED_SELLER_EMAILS and ADMIN_EMAILS from apps/api/.env
// (or the real environment). Safe to run twice: approved sellers are skipped and paused sellers
// are never touched, so it can't undo a pause.
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), "../.env") });

const apply = process.argv.includes("--apply");
const parseList = (value) =>
  [...new Set((value ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean))];

const trustedEmails = parseList(process.env.TRUSTED_SELLER_EMAILS);
const adminEmails = parseList(process.env.ADMIN_EMAILS);
const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB_NAME || "ticketsplice";

if (!uri) {
  console.error("MONGODB_URI is not set.");
  process.exit(1);
}

const client = new MongoClient(uri);
let problems = 0;
try {
  await client.connect();
  const users = client.db(dbName).collection("users");
  console.log(`Database: ${dbName}${apply ? "" : "  (dry run, pass --apply to write)"}\n`);

  console.log("Admins (ADMIN_EMAILS):");
  if (adminEmails.length === 0) {
    console.log("  !! ADMIN_EMAILS is empty: nobody will be able to approve sellers.");
    problems += 1;
  }
  for (const email of adminEmails) {
    const user = await users.findOne({ email });
    if (!user) {
      // Until an account exists, anyone could register with this address and get admin rights.
      console.log(`  !! ${email}: no account yet. Sign up with this email right away.`);
      problems += 1;
    } else if (!user.emailVerified) {
      console.log(`  !! ${email}: account exists but the email isn't verified, so it has no admin rights yet.`);
      problems += 1;
    } else {
      console.log(`  ok ${email}`);
    }
  }

  console.log("\nSellers (TRUSTED_SELLER_EMAILS):");
  if (trustedEmails.length === 0) {
    console.log("  (none listed, nothing to migrate)");
  }
  for (const email of trustedEmails) {
    const user = await users.findOne({ email });
    if (!user) {
      console.log(`  -- ${email}: no account. They can sign up and apply.`);
      continue;
    }
    if (user.sellerStatus === "approved" || user.sellerStatus === "paused") {
      console.log(`  ok ${email}: already ${user.sellerStatus}`);
      continue;
    }
    if (apply) {
      await users.updateOne(
        { _id: user._id },
        { $set: { sellerStatus: "approved", sellerReviewedAt: new Date() } }
      );
    }
    console.log(`  ${apply ? "->" : "would"} approve ${email}`);
  }
} finally {
  await client.close();
}

if (problems > 0) {
  console.log(`\n${problems} admin problem(s) above. Fix them before relying on the admin page.`);
  process.exitCode = 2;
}
