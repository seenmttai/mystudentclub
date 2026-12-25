-- MSC CA Fresher Program, Job Simulations (/msc-ca-fresher-program/job-simulations/): completion records.
-- What it does: creates public.fresher_simulation_records (one record per student and passed level: a random 12-hex
-- id, the name the student gave, the level id and the date it was passed) and two functions:
--   fresher_simulation_record_issue(p_level, p_name)  signed-in students only. Issues (or renames) the student's record
--       for a level, and only when (a) the student is enrolled in msc-ca-freshers-program and (b) their own Job
--       Simulations progress row (articleship_tool_progress, tool 'fresher-job-simulations') holds a pass for that
--       level. The date is the pass's own time (India), read from that row. Returns (id, passed_on).
--   fresher_simulation_record(p_id)                    anyone, signed in or not (the public record page). Returns the
--       name, level id and date of one record by its id; nothing else, and no way to list records.
-- The table itself: RLS on; a student reads only their own rows; nobody writes it except through the issue function.
-- Depends on: public.articleship_tool_progress (202610200001), public.enrollment (uuid, course).
-- Safe to run twice (IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS). Nothing else reads or writes the table.
-- Undo: DROP FUNCTION public.fresher_simulation_record(text); DROP FUNCTION public.fresher_simulation_record_issue(text, text);
--       DROP TABLE public.fresher_simulation_records;  (record links then show "not here"; the tool keeps working)
BEGIN;

CREATE TABLE IF NOT EXISTS public.fresher_simulation_records (
    id         text        NOT NULL,
    user_id    uuid        NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    level_id   text        NOT NULL,
    name       text        NOT NULL,
    passed_on  date        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fresher_simulation_records_pkey PRIMARY KEY (id),
    CONSTRAINT fresher_simulation_records_user_level UNIQUE (user_id, level_id),
    CONSTRAINT fresher_simulation_records_id_check CHECK (id ~ '^[a-f0-9]{12}$'),
    CONSTRAINT fresher_simulation_records_level_check CHECK (level_id ~ '^[a-z]{2,4}-[12]$'),
    CONSTRAINT fresher_simulation_records_name_check CHECK (char_length(name) BETWEEN 3 AND 60)
);

COMMENT ON TABLE public.fresher_simulation_records IS
    'MSC CA Fresher Program Job Simulations completion records; written only by fresher_simulation_record_issue().';

ALTER TABLE public.fresher_simulation_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.fresher_simulation_records FROM PUBLIC;
REVOKE ALL ON TABLE public.fresher_simulation_records FROM anon;
REVOKE ALL ON TABLE public.fresher_simulation_records FROM authenticated;
GRANT SELECT ON TABLE public.fresher_simulation_records TO authenticated;

DROP POLICY IF EXISTS "fresher_simulation_records_select_own" ON public.fresher_simulation_records;
CREATE POLICY "fresher_simulation_records_select_own" ON public.fresher_simulation_records
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.fresher_simulation_record_issue(p_level text, p_name text)
RETURNS TABLE (id text, passed_on date)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid  uuid := auth.uid();
    v_name text;
    v_best jsonb;
    v_at   numeric;
    v_on   date;
    v_id   text;
    v_try  int := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '28000';
    END IF;
    IF p_level IS NULL OR p_level !~ '^[a-z]{2,4}-[12]$' THEN
        RAISE EXCEPTION 'Unknown level.' USING ERRCODE = '22023';
    END IF;
    v_name := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
    IF char_length(v_name) < 3 OR char_length(v_name) > 60
       OR v_name !~ '^[[:alpha:]][[:alpha:] .''’-]*[[:alpha:].]$' THEN
        RAISE EXCEPTION 'Give the name as on the CV, in letters.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.enrollment e
        WHERE e.uuid::text = v_uid::text
          AND lower(btrim(e.course::text)) IN ('msc-ca-freshers-program', 'ca-freshers', 'freshers', 'ca-freshers-program',
                                               'msc-ca-freshers', 'msc-ca-fresher-program')
    ) THEN
        RAISE EXCEPTION 'Not enrolled in the MSC CA Fresher Program.' USING ERRCODE = '42501';
    END IF;
    SELECT p.data -> 'levels' -> p_level -> 'best' INTO v_best
    FROM public.articleship_tool_progress p
    WHERE p.user_id = v_uid AND p.tool = 'fresher-job-simulations';
    IF v_best IS NULL OR jsonb_typeof(v_best) <> 'object' OR (v_best ->> 'passed') IS DISTINCT FROM 'true'
       OR jsonb_typeof(v_best -> 'at') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'This level is not passed yet.' USING ERRCODE = '42501';
    END IF;
    v_at := (v_best ->> 'at')::numeric;
    v_on := (to_timestamp(v_at / 1000) AT TIME ZONE 'Asia/Kolkata')::date;
    IF v_on < DATE '2026-11-01' OR v_on > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
        RAISE EXCEPTION 'This level is not passed yet.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.fresher_simulation_records r
       SET name = v_name, passed_on = v_on, updated_at = now()
     WHERE r.user_id = v_uid AND r.level_id = p_level
    RETURNING r.id INTO v_id;
    IF v_id IS NULL THEN
        LOOP
            v_try := v_try + 1;
            v_id := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
            BEGIN
                INSERT INTO public.fresher_simulation_records (id, user_id, level_id, name, passed_on)
                VALUES (v_id, v_uid, p_level, v_name, v_on);
                EXIT;
            EXCEPTION WHEN unique_violation THEN
                IF v_try >= 5 THEN RAISE; END IF;
                -- the same student issuing twice at once: the other call's row stands
                SELECT r.id INTO v_id FROM public.fresher_simulation_records r WHERE r.user_id = v_uid AND r.level_id = p_level;
                IF v_id IS NOT NULL THEN EXIT; END IF;
            END;
        END LOOP;
    END IF;
    RETURN QUERY SELECT v_id, v_on;
END;
$$;

CREATE OR REPLACE FUNCTION public.fresher_simulation_record(p_id text)
RETURNS TABLE (name text, level_id text, passed_on date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT r.name, r.level_id, r.passed_on
    FROM public.fresher_simulation_records r
    WHERE p_id ~ '^[a-f0-9]{12}$' AND r.id = p_id;
$$;

REVOKE ALL ON FUNCTION public.fresher_simulation_record_issue(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fresher_simulation_record_issue(text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.fresher_simulation_record_issue(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.fresher_simulation_record(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fresher_simulation_record(text) TO anon, authenticated;

COMMIT;
