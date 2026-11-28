-- New rows land in the organization (and the team of the right department) the statement was run for. Until now the
-- defaults always pointed at the first organization, which only worked while there was one. Outside a request (a script,
-- a migration) there is no scope, and the first organization is still used, so nothing changes for the existing data.
CREATE OR REPLACE FUNCTION "default_org_id"() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT app_org_id()), (SELECT "id" FROM "organizations" WHERE "slug" = 'globlexai'))
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "default_team_id"(dept text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT t."id" FROM "teams" t WHERE t."department_key" = dept AND t."organization_id" = default_org_id()
$$;
