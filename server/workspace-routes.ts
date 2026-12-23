import { Router } from "express";
import type { CrmSession } from "./auth.js";
import { db } from "./db.js";
import { membersUrl } from "./holedo-accounts.js";
import { withWorkspace } from "./tenant.js";

function sessionFrom(res: { locals: Record<string, unknown> }) {
  return res.locals.session as CrmSession;
}

export const workspaceRouter = Router();

workspaceRouter.get("/", async (_req, res) => {
  const session = sessionFrom(res);
  const result = await db.query(
    `SELECT w.id, w.name, w.workspace_type, m.role,
            w.id = $2 AS active
     FROM crm_workspace_members m
     JOIN crm_workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1 AND m.status = 'active'
     ORDER BY w.workspace_type DESC, w.name`,
    [session.userId, session.workspaceId],
  );
  res.json({ data: result.rows, membersUrl });
});

/** People join, leave and become administrators in Holedo. Only editing or reading is decided here. */
workspaceRouter.patch("/current/members/:saleId", async (req, res) => {
  const session = sessionFrom(res);
  if (
    session.workspaceType !== "company" ||
    !["owner", "administrator"].includes(session.role)
  ) {
    return res
      .status(403)
      .json({ error: "Company administrator access required" });
  }
  if (typeof req.body?.read_only !== "boolean") {
    return res.status(400).json({ error: "Choose whether they can only read" });
  }
  const changed = await withWorkspace(session, (client) =>
    client.query(
      `UPDATE crm_workspace_members m SET role = $1, updated_at = NOW()
       FROM sales s
       WHERE s.id::TEXT = $2 AND s.workspace_id = $3
         AND m.workspace_id = $3 AND m.user_id = s.crm_user_id
         AND m.status = 'active' AND m.role IN ('editor', 'viewer')`,
      [
        req.body.read_only ? "viewer" : "editor",
        req.params.saleId,
        session.workspaceId,
      ],
    ),
  );
  if (!changed.rowCount)
    return res.status(404).json({ error: "Member not found" });
  res.json({ data: { id: req.params.saleId, read_only: req.body.read_only } });
});
