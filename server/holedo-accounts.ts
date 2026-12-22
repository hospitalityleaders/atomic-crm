import type pg from "pg";
import { db } from "./db.js";
import { ensureWorkspaceSale, seedWorkspace } from "./workspaces.js";

/** A member's accounts in Holedo, the only place where companies and their members are managed. */
export type HoledoAccounts = {
  personal: { id: number } | null;
  company: { id: number; name: string; role: "admin" | "member" } | null;
};

export type HoledoCompanyProfile = {
  id: number;
  name: string;
  city: string | null;
  country: string | null;
};

/** Where a company's administrators invite and remove people. */
export const membersUrl =
  process.env.HOLEDO_MEMBERS_URL || "https://app.tmr.holedo.com/recruiters/new";

async function askHoledo<T>(path: string, accessToken: string) {
  const apiUrl = process.env.HOLEDO_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) return null;
  const response = await fetch(`${apiUrl}/rest/${path}`, {
    headers: {
      accept: "application/json",
      AuthApi: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(5000),
  });
  const body = (await response.json()) as { success?: boolean; data?: T };
  if (!response.ok || !body.success || !body.data)
    throw new Error(`Holedo answered ${response.status}`);
  return body.data;
}

/**
 * The member's accounts, or null when Holedo cannot say. Null is never "no accounts":
 * a member keeps what they had until Holedo answers.
 */
export async function fetchHoledoAccounts(
  accessToken: string,
): Promise<HoledoAccounts | null> {
  try {
    const data = await askHoledo<Partial<HoledoAccounts>>(
      "workspaces/me",
      accessToken,
    );
    if (!data) return null;
    if (data.company === undefined)
      throw new Error("Holedo answered without the company");
    const { personal, company } = data;
    return {
      personal: personal ? { id: Number(personal.id) } : null,
      company: company
        ? {
            id: Number(company.id),
            name: String(company.name).slice(0, 160),
            role: company.role === "admin" ? "admin" : "member",
          }
        : null,
    };
  } catch (error) {
    console.error("Unable to read the Holedo accounts:", error);
    return null;
  }
}

/** Public company profiles on Holedo that may be the named company. */
export async function searchHoledoCompanies(
  name: string,
  accessToken: string,
): Promise<HoledoCompanyProfile[]> {
  const data = await askHoledo<{ profiles: HoledoCompanyProfile[] }>(
    `company-profiles/search?${new URLSearchParams({ name })}`,
    accessToken,
  );
  return (data?.profiles ?? []).map(({ id, name, city, country }) => ({
    id,
    name,
    city,
    country,
  }));
}

async function inWorkspace(client: pg.PoolClient, workspaceId: string) {
  await client.query("SELECT set_config('app.workspace_id', $1, true)", [
    workspaceId,
  ]);
}

/** Make the company membership match Holedo. Runs inside the caller's transaction. */
export async function applyHoledoAccounts(
  client: pg.PoolClient,
  userId: string,
  { personal, company }: HoledoAccounts,
) {
  if (personal) {
    await client.query(
      `UPDATE crm_workspaces SET holedo_workspace_id = $1, updated_at = NOW()
       WHERE owner_user_id = $2 AND workspace_type = 'personal'
         AND holedo_workspace_id IS DISTINCT FROM $1
         AND NOT EXISTS (SELECT 1 FROM crm_workspaces WHERE holedo_workspace_id = $1)`,
      [personal.id, userId],
    );
  }

  const left = await client.query(
    `UPDATE crm_workspace_members m SET status = 'suspended', updated_at = NOW()
     FROM crm_workspaces w
     WHERE w.id = m.workspace_id AND m.user_id = $1 AND m.status = 'active'
       AND w.workspace_type = 'company' AND w.holedo_workspace_id IS DISTINCT FROM $2
     RETURNING w.id`,
    [userId, company?.id ?? null],
  );
  for (const { id } of left.rows) {
    await inWorkspace(client, id);
    await client.query(
      "UPDATE sales SET disabled = TRUE WHERE workspace_id = $1 AND crm_user_id = $2",
      [id, userId],
    );
  }
  if (!company) return;

  const workspace = await client.query(
    `INSERT INTO crm_workspaces (workspace_type, name, holedo_workspace_id)
     VALUES ('company', $1, $2)
     ON CONFLICT (holedo_workspace_id) DO UPDATE
       SET name = EXCLUDED.name, updated_at = NOW()
       WHERE crm_workspaces.workspace_type = 'company'
     RETURNING id`,
    [company.name, company.id],
  );
  const workspaceId = workspace.rows[0]?.id as string | undefined;
  if (!workspaceId)
    throw new Error(
      `Holedo account ${company.id} is connected to a personal workspace`,
    );
  // Holedo knows administrators and members; whether a member may edit or only read is decided here.
  await client.query(
    `INSERT INTO crm_workspace_members (workspace_id, workspace_type, user_id, role, status)
     VALUES ($1, 'company', $2, $3, 'active')
     ON CONFLICT (workspace_id, user_id) DO UPDATE
       SET status = 'active', updated_at = NOW(),
           role = CASE WHEN EXCLUDED.role = 'editor' AND crm_workspace_members.role = 'viewer'
                       THEN 'viewer' ELSE EXCLUDED.role END`,
    [
      workspaceId,
      userId,
      company.role === "admin" ? "administrator" : "editor",
    ],
  );
  await inWorkspace(client, workspaceId);
  await seedWorkspace(client, workspaceId, userId);
  await ensureWorkspaceSale(
    client,
    workspaceId,
    userId,
    company.role === "admin",
  );
}

/** Apply without letting a conflict stop the member from reaching their personal workspace. */
export async function applyHoledoAccountsSafely(
  client: pg.PoolClient,
  userId: string,
  accounts: HoledoAccounts | null,
) {
  if (!accounts) return;
  await client.query("SAVEPOINT holedo_accounts");
  try {
    await applyHoledoAccounts(client, userId, accounts);
    await client.query("RELEASE SAVEPOINT holedo_accounts");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT holedo_accounts");
    console.error("Unable to apply the Holedo accounts:", error);
  }
}

/**
 * Check a session's company again every ten minutes, so someone removed in Holedo
 * loses access here too. Only one request does the check.
 */
export async function recheckHoledoAccounts(
  tokenHash: string,
  accessToken: (tokenHash: string) => Promise<string | null>,
) {
  const due = await db.query(
    `UPDATE crm_sessions SET accounts_checked_at = NOW()
     WHERE token_hash = $1 AND expires_at > NOW()
       AND accounts_checked_at < NOW() - INTERVAL '10 minutes'
     RETURNING user_id`,
    [tokenHash],
  );
  if (!due.rows[0]) return;
  try {
    const token = await accessToken(tokenHash);
    const accounts = token ? await fetchHoledoAccounts(token) : null;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await applyHoledoAccountsSafely(client, due.rows[0].user_id, accounts);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Unable to check the Holedo accounts again:", error);
  }
}
