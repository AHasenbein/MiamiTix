// Regression checks for bugs that were fixed once and shouldn't come back. Runs every check and
// reports all failures at the end. Uses the same env vars as the other smoke tests.
import crypto from "node:crypto";
import { MongoClient } from "mongodb";

const runId = Date.now();
const adminEmail = `reg-admin-${runId}@example.com`;
process.env.ADMIN_EMAILS = adminEmail;
const { createApp } = await import("../dist/app.js");
const { env } = await import("../dist/config/env.js");
const { formatDateTime } = await import("../dist/modules/auth/infrastructure/email-sender.js");

const mongo = new MongoClient(env.MONGODB_URI);
const db = mongo.db(env.MONGODB_DB_NAME);
const password = "password123";
const failures = [];
let baseUrl = "";
let ipCounter = 0;

// Each call can pose as its own network, so the per-IP limits don't get in the way.
const nextIp = () => `10.0.0.${(ipCounter += 1)}`;

async function api(method, path, { token, body, rawBody, ip } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "fly-client-ip": ip ?? nextIp(),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: rawBody ?? (body ? JSON.stringify(body) : undefined)
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function check(name, run) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

const registerInput = (email, displayName) => ({ email, displayName, password, confirmPassword: password });

async function createUser(name, sellerStatus) {
  const email = name === "reg-admin" ? adminEmail : `${name}-${runId}@example.com`;
  const registered = await api("POST", "/api/v1/auth/register", { body: registerInput(email, name) });
  equal(registered.status, 201, `register ${name}`);
  await db.collection("users").updateOne(
    { _id: registered.body.user.id },
    { $set: { emailVerified: true, ...(sellerStatus ? { sellerStatus } : {}) } }
  );
  const loggedIn = await api("POST", "/api/v1/auth/login", { body: { email, password } });
  equal(loggedIn.status, 200, `login ${name}`);
  return { id: registered.body.user.id, email, token: loggedIn.body.token };
}

const listingInput = (title, extra = {}) => ({
  eventTitle: title,
  eventVenue: "Smoke Arena",
  eventCity: "Miami",
  eventStartAt: new Date(runId + 1000 * 60 * 60 * 24 * 30).toISOString(),
  seatType: "GA",
  priceCents: 6500,
  quantity: 2,
  ...extra
});

async function createListing(seller, title, extra) {
  const created = await api("POST", "/api/v1/listings", { token: seller.token, body: listingInput(title, extra) });
  equal(created.status, 201, "create listing");
  return created.body.listing;
}

const server = createApp().listen(0, async () => {
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const admin = await createUser("reg-admin");
    const organizer = await createUser("reg-organizer", "approved");
    const otherSeller = await createUser("reg-seller", "approved");
    const buyer = await createUser("reg-buyer");

    await check("malformed JSON is a 400, not a server error", async () => {
      const result = await api("POST", "/api/v1/auth/login", { rawBody: "{not json" });
      equal(result.status, 400, "status");
    });

    await check("a seller can't replace the image on someone else's event", async () => {
      const original = "https://example.com/original.jpg";
      const title = `Shared ${runId}`;
      const { eventId } = await createListing(organizer, title, { eventImageUrl: original });
      const imageOf = async () => (await api("GET", `/api/v1/events/${eventId}`)).body.event.imageUrl;
      await createListing(otherSeller, title, { eventId, eventImageUrl: "https://example.com/hijack.jpg" });
      equal(await imageOf(), original, "image after another seller lists");
      const replaced = "https://example.com/new.jpg";
      await createListing(organizer, title, { eventId, eventImageUrl: replaced });
      equal(await imageOf(), replaced, "image after the organizer changes it");
      const byAdmin = "https://example.com/admin.jpg";
      await createListing(admin, title, { eventId, eventImageUrl: byAdmin });
      equal(await imageOf(), byAdmin, "image after an admin changes it");
    });

    await check("a seller can add an image to an event that has none", async () => {
      const title = `No image ${runId}`;
      const { eventId } = await createListing(organizer, title);
      const added = "https://example.com/added.jpg";
      await createListing(otherSeller, title, { eventId, eventImageUrl: added });
      equal((await api("GET", `/api/v1/events/${eventId}`)).body.event.imageUrl, added, "image");
    });

    await check("listings and events with long titles can still be edited", async () => {
      const listing = await createListing(organizer, `${runId} `.padEnd(160, "x"));
      const edited = await api("PATCH", `/api/v1/listings/${listing.id}`, {
        token: organizer.token,
        body: { title: listing.title, priceCents: 7000 }
      });
      equal(edited.status, 200, "listing edit");
      const event = await api("PATCH", `/api/v1/events/${listing.eventId}`, {
        token: organizer.token,
        body: { title: listing.eventTitle, city: "Miami" }
      });
      equal(event.status, 200, "event edit");
    });

    await check("double-tapping a ticket request creates one request", async () => {
      const listing = await createListing(organizer, `Double tap ${runId}`);
      const results = await Promise.all(
        [1, 2, 3, 4].map(() =>
          api("POST", `/api/v1/listings/${listing.id}/purchase`, {
            token: buyer.token,
            body: { quantity: 1, phone: "+15551234567" }
          })
        )
      );
      equal(results.filter((result) => result.status === 200).length, 1, "accepted requests");
      equal(await db.collection("purchase_requests").countDocuments({ listingId: listing.id }), 1, "saved requests");
    });

    await check("double-submitting sign up creates one account", async () => {
      const email = `reg-double-${runId}@example.com`;
      await Promise.all(
        [1, 2, 3].map(() => api("POST", "/api/v1/auth/register", { body: registerInput(email, "Double") }))
      );
      equal(await db.collection("users").countDocuments({ email }), 1, "accounts");
    });

    await check("double-submitting a seller application creates one application", async () => {
      const applicant = await createUser("reg-applicant");
      await Promise.all(
        [1, 2, 3].map(() =>
          api("POST", "/api/v1/seller-applications", {
            token: applicant.token,
            body: { name: "Applicant", description: "I sell tickets every weekend." }
          })
        )
      );
      equal(await db.collection("seller_applications").countDocuments({ userId: applicant.id }), 1, "applications");
    });

    await check("rejecting a leftover application doesn't demote an approved seller", async () => {
      const applicationId = crypto.randomUUID();
      await db.collection("seller_applications").insertOne({
        _id: applicationId,
        userId: otherSeller.id,
        name: "Leftover",
        description: "A duplicate application.",
        status: "pending",
        createdAt: new Date()
      });
      const rejected = await api("POST", `/api/v1/admin/seller-applications/${applicationId}/reject`, {
        token: admin.token,
        body: {}
      });
      equal(rejected.status, 200, "reject");
      const me = await api("GET", "/api/v1/auth/me", { token: otherSeller.token });
      equal(me.body.user.sellerStatus, "approved", "seller status");
    });

    await check("parallel guesses can't get past the login limit", async () => {
      const body = { email: buyer.email, password: "wrong-password1" };
      const results = await Promise.all(Array.from({ length: 12 }, () => api("POST", "/api/v1/auth/login", { body })));
      equal(results.filter((result) => result.status === 401).length, 5, "guesses that were checked");
    });

    await check("successful logins don't use up the network's limit", async () => {
      const ip = nextIp();
      for (let index = 0; index < 22; index += 1) {
        const result = await api("POST", "/api/v1/auth/login", { ip, body: { email: organizer.email, password } });
        equal(result.status, 200, `login ${index + 1}`);
      }
    });

    await check("seller emails show the event time in Miami", async () => {
      const text = formatDateTime("2026-07-05T03:00:00.000Z");
      if (!/Jul 4, 2026.*11:00\sPM.*Miami/.test(text)) throw new Error(`got "${text}"`);
    });
  } catch (error) {
    failures.push("setup");
    console.error(error);
  }
  await mongo.close();
  console.log(failures.length ? `${failures.length} regression check(s) failed.` : "Regression checks passed.");
  server.close(() => process.exit(failures.length ? 1 : 0));
});
