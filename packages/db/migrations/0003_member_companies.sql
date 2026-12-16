-- The change of the companies of a member (ADR-0002): only a member with all companies of the workspace grants and
-- takes away an access, and only of a member of that workspace; the access taken away stays as a row, revoked.
--
-- An active access of one who is not a member of the workspace of its company would let him read the company, and
-- nobody could take it away under the new policy: none should exist (0001 made the owners of a company members), and
-- any that does is revoked.
UPDATE app.company_access AS a
   SET revoked_at = now(), updated_at = now(), version = a.version + 1
 WHERE a.revoked_at IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM app.workspace_members AS m
      WHERE m.user_id = a.user_id AND m.workspace_id = app.company_workspace_id(a.company_id)
   );
--> statement-breakpoint
ALTER POLICY company_access_update ON app.company_access
  USING (
    app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids())
    AND user_id IN (
      SELECT m.user_id FROM app.workspace_members AS m WHERE m.workspace_id = app.company_workspace_id(company_id)
    )
    AND revoked_at IS NULL
  )
  WITH CHECK (app.company_workspace_id(company_id) IN (SELECT app.managed_workspace_ids()) AND revoked_at IS NOT NULL);
--> statement-breakpoint
-- A member row changes only in its „all companies“: the workspace and the user of a member stay his.
REVOKE UPDATE ON app.workspace_members FROM app_api, app_worker;
--> statement-breakpoint
GRANT UPDATE (all_companies, updated_at, version) ON app.workspace_members TO app_api;
