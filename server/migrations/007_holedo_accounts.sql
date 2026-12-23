-- Company accounts, their members and roles come from Holedo (GET /rest/workspaces/me).
ALTER TABLE crm_workspaces ADD COLUMN holedo_workspace_id BIGINT UNIQUE;
ALTER TABLE crm_workspaces ALTER COLUMN owner_user_id DROP NOT NULL;
ALTER TABLE crm_workspaces ADD CONSTRAINT crm_personal_workspace_has_owner
  CHECK (workspace_type = 'company' OR owner_user_id IS NOT NULL);

ALTER TABLE crm_sessions
  ADD COLUMN accounts_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Someone who left a company keeps a suspended membership there, and may join another one.
DROP INDEX crm_one_company_membership_per_user;
CREATE UNIQUE INDEX crm_one_company_membership_per_user
  ON crm_workspace_members (user_id)
  WHERE workspace_type = 'company' AND status = 'active';

-- People are invited in Holedo, so an open invitation here can no longer be accepted.
UPDATE crm_workspace_invitations SET revoked_at = NOW()
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE VIEW sales_summary WITH (security_invoker = on) AS
SELECT s.*, COALESCE(m.role = 'viewer', FALSE) AS read_only
FROM sales s
LEFT JOIN crm_workspace_members m
  ON m.workspace_id = s.workspace_id AND m.user_id = s.crm_user_id;

-- The public Holedo company profile a CRM company is about. The name is kept so a
-- link can be shown without asking Holedo.
ALTER TABLE companies
  ADD COLUMN holedo_company_id BIGINT,
  ADD COLUMN holedo_company_name TEXT;
DROP VIEW companies_summary;
CREATE VIEW companies_summary WITH (security_invoker = on) AS
SELECT c.*, count(DISTINCT d.id) AS nb_deals, count(DISTINCT co.id) AS nb_contacts
FROM companies c
LEFT JOIN deals d ON d.workspace_id = c.workspace_id AND d.company_id = c.id
LEFT JOIN contacts co ON co.workspace_id = c.workspace_id AND co.company_id = c.id
GROUP BY c.id;
