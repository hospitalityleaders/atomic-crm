// Stands in for the Holedo API in local and CI runs: both test members belong to one company account.
import http from "node:http";

const company = (role) => ({
  id: 7,
  name: "Holedo CI Hotel Group",
  tier: "business",
  role,
  clients: [],
});
const accounts = {
  "crm.owner@local.holedo.test": {
    personal: { id: 501, name: "CRM Owner", tier: "personal" },
    company: company("admin"),
  },
  "crm.colleague@local.holedo.test": {
    personal: { id: 502, name: "CRM Colleague", tier: "personal" },
    company: company("member"),
  },
};
const profiles = [
  { id: 1219, name: "Grand Hotel", city: "Lisbon", country: "Portugal" },
];

function email(request) {
  try {
    const payload = String(request.headers.authapi).split(".")[1];
    return JSON.parse(Buffer.from(payload, "base64url").toString()).email;
  } catch {
    return undefined;
  }
}

http
  .createServer((request, response) => {
    const url = new URL(request.url, "http://holedo-api");
    const member = accounts[email(request)];
    let data = null;
    if (member && url.pathname === "/rest/workspaces/me") data = member;
    if (member && url.pathname === "/rest/company-profiles/search") {
      const name = url.searchParams.get("name").toLowerCase();
      data = {
        profiles: profiles.filter((profile) =>
          profile.name.toLowerCase().includes(name),
        ),
      };
    }
    response
      .writeHead(data ? 200 : 401, { "content-type": "application/json" })
      .end(JSON.stringify({ success: Boolean(data), data }));
  })
  .listen(Number(process.env.PORT ?? 8090));
