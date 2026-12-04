// Admins come from ADMIN_EMAILS, read once when the app loads, so set it before importing.
const runId = Date.now();
const adminEmail = `admin-${runId}@example.com`;
process.env.ADMIN_EMAILS = adminEmail;
const { createApp } = await import("../dist/app.js");

async function api(baseUrl, method, urlPath, { token, body } = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text; // e.g. Express's HTML 404 for a route that doesn't exist
  }
  return { status: response.status, body: parsed };
}

function expectStatus(result, expected, label) {
  if (result.status !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${result.status} ${JSON.stringify(result.body)}`);
  }
  return result.body;
}

async function registerAndVerify(baseUrl, email, password, displayName) {
  const registerResponse = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      displayName,
      password,
      confirmPassword: password
    })
  });
  if (!registerResponse.ok) {
    throw new Error(`Register failed for ${email} with status ${registerResponse.status}.`);
  }

  const registerBody = await registerResponse.json();
  const previewUrl = registerBody.verificationPreviewUrl;
  const verificationToken = previewUrl ? new URL(previewUrl).searchParams.get("token") : null;
  if (!verificationToken) {
    throw new Error(`Verification token missing for ${email}.`);
  }

  const verifyResponse = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: verificationToken })
  });
  if (!verifyResponse.ok) {
    throw new Error(`Verify failed for ${email} with status ${verifyResponse.status}.`);
  }

  const loginResponse = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!loginResponse.ok) {
    throw new Error(`Login failed for ${email} with status ${loginResponse.status}.`);
  }

  const loginBody = await loginResponse.json();
  return loginBody.token;
}

const app = createApp();
const server = app.listen(0, async () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const sellerEmail = `seller-${runId}@example.com`;
    const buyerEmail = `buyer-${runId}@example.com`;
    const password = "password123";

    const sellerToken = await registerAndVerify(
      baseUrl,
      sellerEmail,
      password,
      "Smoke Seller"
    );
    const buyerToken = await registerAndVerify(baseUrl, buyerEmail, password, "Smoke Buyer");
    const adminToken = await registerAndVerify(baseUrl, adminEmail, password, "Smoke Admin");

    // --- Becoming a verified seller ---
    const adminMe = expectStatus(await api(baseUrl, "GET", "/api/v1/auth/me", { token: adminToken }), 200, "admin /me");
    if (!adminMe.user.isAdmin || !adminMe.user.isTrustedSeller) {
      throw new Error("ADMIN_EMAILS account should be an admin and able to sell.");
    }
    const listingInput = (title) => ({
      eventTitle: title,
      eventVenue: "Smoke Arena",
      eventCity: "Chicago",
      eventStartAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
      seatType: "GA",
      priceCents: 6500,
      quantity: 2
    });
    expectStatus(
      await api(baseUrl, "POST", "/api/v1/listings", { token: sellerToken, body: listingInput(`Blocked ${runId}`) }),
      403,
      "unapproved seller creating a listing"
    );
    expectStatus(
      await api(baseUrl, "GET", "/api/v1/admin/seller-applications", { token: sellerToken }),
      403,
      "non-admin opening the admin API"
    );
    const application = { name: "Smoke Seller", description: "I resell Miami tickets every weekend." };
    expectStatus(
      await api(baseUrl, "POST", "/api/v1/seller-applications", { body: application }),
      401,
      "applying while signed out"
    );
    expectStatus(
      await api(baseUrl, "POST", "/api/v1/seller-applications", { token: sellerToken, body: application }),
      202,
      "applying"
    );
    expectStatus(
      await api(baseUrl, "POST", "/api/v1/seller-applications", { token: sellerToken, body: application }),
      409,
      "applying twice"
    );
    const pending = expectStatus(
      await api(baseUrl, "GET", "/api/v1/admin/seller-applications?status=pending", { token: adminToken }),
      200,
      "listing pending applications"
    );
    const sellerApplication = pending.applications.find((item) => item.applicant?.email === sellerEmail);
    if (!sellerApplication) {
      throw new Error("The new application is missing from the admin queue.");
    }
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/admin/seller-applications/${sellerApplication.id}/approve`, {
        token: adminToken,
        body: {}
      }),
      200,
      "approving"
    );
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/admin/seller-applications/${sellerApplication.id}/reject`, {
        token: adminToken,
        body: {}
      }),
      409,
      "reviewing an application twice"
    );
    const sellerMe = expectStatus(await api(baseUrl, "GET", "/api/v1/auth/me", { token: sellerToken }), 200, "seller /me");
    if (sellerMe.user.sellerStatus !== "approved" || !sellerMe.user.isTrustedSeller || sellerMe.user.isAdmin) {
      throw new Error(`Approved seller has the wrong flags: ${JSON.stringify(sellerMe.user)}`);
    }

    const smokeEventTitle = `Smoke Market Event ${runId}`;
    const createListingResponse = await fetch(`${baseUrl}/api/v1/listings`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sellerToken}`
      },
      body: JSON.stringify({
        eventTitle: smokeEventTitle,
        eventVenue: "Smoke Arena",
        eventCity: "Chicago",
        eventStartAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
        seatType: "GA",
        priceCents: 6500,
        quantity: 2
      })
    });
    if (!createListingResponse.ok) {
      throw new Error(`Create listing failed with status ${createListingResponse.status}.`);
    }
    const listingBody = await createListingResponse.json();
    const listingId = listingBody.listing.id;
    const eventId = listingBody.listing.eventId;

    const browseEventsResponse = await fetch(`${baseUrl}/api/v1/events`);
    if (!browseEventsResponse.ok) {
      throw new Error(`Browse events failed with status ${browseEventsResponse.status}.`);
    }
    const browseEventsBody = await browseEventsResponse.json();
    if (!browseEventsBody.events.some((event) => event.id === eventId)) {
      throw new Error("Created listing event was not returned by browse events.");
    }

    const purchaseResponse = await fetch(`${baseUrl}/api/v1/listings/${listingId}/purchase`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${buyerToken}`
      },
      body: JSON.stringify({ quantity: 1, phone: "+15551234567" })
    });
    if (!purchaseResponse.ok) {
      throw new Error(`Purchase failed with status ${purchaseResponse.status}.`);
    }

    const wishlistResponse = await fetch(`${baseUrl}/api/v1/auth/account/wishlist`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${buyerToken}`
      },
      body: JSON.stringify({ eventId })
    });
    if (!wishlistResponse.ok) {
      throw new Error(`Wishlist add failed with status ${wishlistResponse.status}.`);
    }

    const accountOverviewResponse = await fetch(`${baseUrl}/api/v1/auth/account/overview`, {
      headers: {
        authorization: `Bearer ${buyerToken}`
      }
    });
    if (!accountOverviewResponse.ok) {
      throw new Error(`Account overview failed with status ${accountOverviewResponse.status}.`);
    }
    const accountBody = await accountOverviewResponse.json();
    if (!accountBody.ticketRequestsSent?.length || !accountBody.wishlistedEvents.length) {
      throw new Error("Account sections were not populated after purchase/wishlist flow.");
    }

    // --- Pausing a seller hides everything they listed ---
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/admin/sellers/${sellerMe.user.id}/pause`, { token: adminToken }),
      200,
      "pausing"
    );
    expectStatus(await api(baseUrl, "GET", `/api/v1/listings/${listingId}`), 404, "public view of a paused listing");
    expectStatus(
      await api(baseUrl, "GET", `/api/v1/listings/${listingId}`, { token: sellerToken }),
      200,
      "owner view of a paused listing"
    );
    const pausedBrowse = expectStatus(await api(baseUrl, "GET", "/api/v1/events"), 200, "browse while paused");
    if (pausedBrowse.events.some((event) => event.id === eventId)) {
      throw new Error("A paused seller's event still shows in browse.");
    }
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/listings/${listingId}/purchase`, {
        token: buyerToken,
        body: { quantity: 1, phone: "+15551234567" }
      }),
      404,
      "requesting a paused listing"
    );
    expectStatus(
      await api(baseUrl, "POST", "/api/v1/listings", { token: sellerToken, body: listingInput(`Paused ${runId}`) }),
      403,
      "paused seller creating a listing"
    );
    const mine = expectStatus(await api(baseUrl, "GET", "/api/v1/listings/mine", { token: sellerToken }), 200, "my listings");
    if (!mine.listings.some((listing) => listing.id === listingId)) {
      throw new Error("A paused seller should still see their own listings.");
    }
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/admin/sellers/${adminMe.user.id}/pause`, { token: adminToken }),
      400,
      "pausing an admin"
    );
    expectStatus(
      await api(baseUrl, "POST", `/api/v1/admin/sellers/${sellerMe.user.id}/reinstate`, { token: adminToken }),
      200,
      "reinstating"
    );
    expectStatus(await api(baseUrl, "GET", `/api/v1/listings/${listingId}`), 200, "public view after reinstating");

    // --- Events are deleted one at a time, by admins only ---
    expectStatus(await api(baseUrl, "DELETE", "/api/v1/events/admin/all", { token: adminToken }), 404, "delete-all is gone");
    expectStatus(
      await api(baseUrl, "DELETE", `/api/v1/events/${eventId}`, { token: sellerToken }),
      403,
      "non-admin deleting an event"
    );
    expectStatus(await api(baseUrl, "DELETE", `/api/v1/events/${eventId}`, { token: adminToken }), 200, "admin deleting an event");
    expectStatus(await api(baseUrl, "GET", `/api/v1/events/${eventId}`), 404, "deleted event");
    expectStatus(await api(baseUrl, "GET", `/api/v1/listings/${listingId}`), 404, "listing on a deleted event");

    console.log("Marketplace smoke test passed.");
    server.close(() => process.exit(0));
  } catch (error) {
    console.error(error);
    server.close(() => process.exit(1));
  }
});
