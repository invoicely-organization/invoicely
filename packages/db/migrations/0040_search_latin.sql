-- The text in small letters with the Bulgarian letters in Latin ones, the same as `latinLowerOf` of packages/shared
-- (Закон за транслитерацията: чл. 4 the letters, чл. 5, ал. 2 "ия" at the end of a word is "ia"). The search of the
-- counterparties and of the products compares the terms of `q` with the name in it too (INV-227 К3, К8), so "dsv" finds
-- "ДСВ Технолоджис" and "konsult" finds "Консултантски услуги". What is not a Bulgarian letter stays as it is.
-- e2e/scenarios/inv227-tarsene-po-ime-api.spec.ts compares it with `latinLowerOf`.
CREATE FUNCTION app.latin_lower(source text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = '' AS $$
  SELECT pg_catalog.translate(
    pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      pg_catalog.replace(pg_catalog.replace(
        pg_catalog.regexp_replace(pg_catalog.lower(source COLLATE app.bg), 'ия(?![[:alpha:]])', 'ia', 'g'),
      'щ', 'sht'), 'ж', 'zh'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'), 'ю', 'yu'), 'я', 'ya'),
    'абвгдезийклмнопрстуфхъь', 'abvgdeziyklmnoprstufhay')
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.latin_lower(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.latin_lower(text) TO app_api;
