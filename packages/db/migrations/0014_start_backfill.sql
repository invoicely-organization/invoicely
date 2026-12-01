-- The companies made before INV-83 (on staging: Фирма А ЕООД and Фирма Б ООД of the seed) get what a new company gets
-- when it is created (INV-83 К13; ADR-005 §1; ADR-003 §3, §9): the chart of accounts from the template, the months
-- from their start date to the month after the current one (by the day in Bulgaria) and the fiscal year of the start
-- date. Only what a company lacks is added, so a second run adds nothing. The rows are made by the creator of the
-- company. Runs as app_owner.
INSERT INTO app.chart_accounts (id, created_by, company_id, code, name, account_type, nap_account_code, analytics)
SELECT app.uuid_v7(), c.created_by, c.id, t.code, t.name, t.account_type, t.nap_account_code, t.analytics
FROM app.companies AS c
CROSS JOIN app.chart_templates AS t
WHERE t.superseded_by_id IS NULL
  AND t.valid_from <= (now() AT TIME ZONE 'Europe/Sofia')::date
  AND (t.valid_to IS NULL OR t.valid_to >= (now() AT TIME ZONE 'Europe/Sofia')::date)
  AND NOT EXISTS (SELECT 1 FROM app.chart_accounts AS a WHERE a.company_id = c.id)
ON CONFLICT (company_id, code) DO NOTHING;
--> statement-breakpoint
INSERT INTO app.periods (id, created_by, company_id, kind, period)
SELECT app.uuid_v7(), c.created_by, c.id, k.kind, to_char(m.month, 'YYYY-MM')
FROM app.companies AS c
CROSS JOIN LATERAL generate_series(
  date_trunc('month', c.start_date::timestamp),
  date_trunc('month', now() AT TIME ZONE 'Europe/Sofia') + interval '1 month',
  interval '1 month'
) AS m (month)
CROSS JOIN (VALUES ('accounting'), ('vat')) AS k (kind)
WHERE NOT EXISTS (SELECT 1 FROM app.periods AS p WHERE p.company_id = c.id)
ON CONFLICT (company_id, kind, period) DO NOTHING;
--> statement-breakpoint
INSERT INTO app.fiscal_years (id, created_by, company_id, year, start_date, end_date)
SELECT
  app.uuid_v7(),
  c.created_by,
  c.id,
  extract(year FROM c.start_date)::int,
  CASE
    WHEN c.registered_on IS NOT NULL AND extract(year FROM c.registered_on) = extract(year FROM c.start_date) THEN c.registered_on
    ELSE make_date(extract(year FROM c.start_date)::int, 1, 1)
  END,
  make_date(extract(year FROM c.start_date)::int, 12, 31)
FROM app.companies AS c
WHERE NOT EXISTS (SELECT 1 FROM app.fiscal_years AS f WHERE f.company_id = c.id)
ON CONFLICT (company_id, year) DO NOTHING;
