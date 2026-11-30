-- Without a scope (a script, a migration, a connection that is not tied to an organization) a new row used to land in the
-- first organization. That was convenient with one organization and silently wrong with two. Now the fallback applies only
-- while exactly one organization exists; with more, a row with no organization is refused (organization_id is required).
CREATE OR REPLACE FUNCTION "default_org_id"() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT app_org_id()), (SELECT "id" FROM "organizations" WHERE (SELECT count(*) FROM "organizations") = 1))
$$;
