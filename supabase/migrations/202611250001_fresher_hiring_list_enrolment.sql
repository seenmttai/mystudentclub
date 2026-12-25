-- MSC CA Fresher Program: mark this course's students on the recruiter-search index.
-- What it does: a student enrolled in msc-ca-freshers-program gets is_enrolled = TRUE on searchable_candidates and,
-- when looking for a fresher role, job_type = 'fresher' (today the flag is set for Industrial Training only).
-- Touches: five functions, and is_enrolled / job_type / job_preference on searchable_candidates rows of this
-- course's students.
-- Does not touch: profiles, consent, enrollment, any trigger definition, any mail table.
-- Guarded and re-runnable. One transaction. Needs the go; run after the go-live legacy move.
-- Undo: 202611250001_fresher_hiring_list_enrolment_undo.sql

BEGIN;

DO $guard$
BEGIN
  -- The enrolments of Nov 2025 to Mar 2026 leave this course at go-live (moved to the legacy course). Until they
  -- have, this change would mark them too, so it stops. To mark them anyway, run
  -- SET msc.allow_legacy_fresher = 'on'; in the same session before this file (not SET LOCAL: this file opens its own
  -- transaction).
  IF COALESCE(current_setting('msc.allow_legacy_fresher', true), '') <> 'on' AND EXISTS (
    SELECT 1 FROM public.enrollment
    WHERE course = 'msc-ca-freshers-program' AND created_at < TIMESTAMPTZ '2026-04-01 00:00:00+05:30'
  ) THEN
    RAISE EXCEPTION 'Earlier Fresher enrolments (before 1 Apr 2026) are still on msc-ca-freshers-program. Run the go-live legacy move first.';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.msc_is_fresher_preference(p_pref TEXT)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- '' (not chosen yet), 'fresher_fresher', 'CA Freshers', 'CA Fresher'; never semi-qualified or experienced.
  SELECT LOWER(COALESCE(p_pref, '')) = ''
      OR (LOWER(p_pref) LIKE '%fresher%'
          AND LOWER(p_pref) NOT LIKE '%experienced%'
          AND LOWER(p_pref) NOT LIKE '%semi%');
$function$;

CREATE OR REPLACE FUNCTION public.msc_searchable_enrolled(p_id UUID, p_job_type TEXT)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  -- Industrial students, and Fresher Program students not typed industrial.
  SELECT EXISTS (SELECT 1 FROM public.enrollment e WHERE e.uuid = p_id AND e.course = 'industrial-training-mastery')
      OR (EXISTS (SELECT 1 FROM public.enrollment e WHERE e.uuid = p_id AND e.course = 'msc-ca-freshers-program')
          AND COALESCE(p_job_type, '') <> 'industrial');
$function$;

CREATE OR REPLACE FUNCTION public.msc_mark_fresher_programme(p_id UUID)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  -- Step 0 of the profile function, on the index row as it stands (profiles is not touched).
  UPDATE public.searchable_candidates s
  SET job_type = 'fresher',
      job_preference = CASE WHEN public.msc_is_fresher_preference(s.job_preference) THEN s.job_preference
                            ELSE 'fresher_fresher' END
  WHERE s.id = p_id
    AND (public.msc_is_fresher_preference(s.job_preference) OR s.raw_profile->>'job_preference' = 'fresher_fresher');
  UPDATE public.searchable_candidates s
  SET is_enrolled = public.msc_searchable_enrolled(s.id, s.job_type)
  WHERE s.id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_searchable_candidate_from_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_email TEXT;
  v_consent BOOLEAN;
  v_enrolled BOOLEAN;
  v_industrial BOOLEAN;
  v_fresher BOOLEAN;
  v_pref_col TEXT;
  v_has_cv BOOLEAN;
  prof JSONB;
  v_job_type TEXT;
  v_pref TEXT;
  v_role TEXT;
  v_level TEXT;
  v_emp TEXT;
  v_yoe TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.searchable_candidates WHERE id = OLD.uuid;
    RETURN OLD;
  END IF;

  -- Check sharing consent
  SELECT cv_sharing_consent INTO v_consent 
  FROM public.consentform 
  WHERE user_id = NEW.uuid
  LIMIT 1;

  IF v_consent IS NOT TRUE THEN
    DELETE FROM public.searchable_candidates WHERE id = NEW.uuid;
    RETURN NEW;
  END IF;

  -- Fetch email, enrollment, and CV status
  SELECT email INTO v_email FROM auth.users WHERE id = NEW.uuid;
  
  SELECT EXISTS(
    SELECT 1 FROM public.enrollment
    WHERE uuid = NEW.uuid AND course = 'industrial-training-mastery'
  ) INTO v_industrial;

  -- MSC CA Fresher Program students are marked on the index too (is_enrolled) and listed as freshers.
  SELECT EXISTS(
    SELECT 1 FROM public.enrollment
    WHERE uuid = NEW.uuid AND course = 'msc-ca-freshers-program'
  ) INTO v_fresher;

  SELECT (
    EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'resumes' AND name LIKE NEW.uuid::text || '/%')
    OR (NEW.ocr_cv IS NOT NULL AND TRIM(NEW.ocr_cv) != '')
  ) INTO v_has_cv;

  prof := NEW.profile::jsonb;
  v_pref_col := COALESCE(NEW.looking_for, prof->>'job_preference');
  v_pref := LOWER(COALESCE(NEW.looking_for, prof->>'job_preference', ''));
  v_role := LOWER(COALESCE(prof->>'role_category', ''));
  v_level := LOWER(COALESCE(prof->>'ca_level', ''));
  v_emp := LOWER(COALESCE(prof->>'employment_type', ''));
  v_yoe := LOWER(COALESCE(NEW.years_of_experience, prof->>'total_experience', ''));

  -- Corrected Priority Order
  -- 0. A Fresher Program student looking for a fresher role (or not yet saying) is a fresher, even with an
  --    earlier Industrial Training enrolment, and even while looking_for still holds a portal an older page set.
  IF v_fresher AND (public.msc_is_fresher_preference(v_pref) OR prof->>'job_preference' = 'fresher_fresher') THEN
    v_job_type := 'fresher';
    IF NOT public.msc_is_fresher_preference(v_pref) THEN
      v_pref_col := 'fresher_fresher';  -- what the student chose on the profile form
    END IF;

  -- 1. Industrial Trainee
  ELSIF v_industrial
     OR v_pref LIKE '%industrial%' 
     OR v_role LIKE '%industrial%' 
     OR v_level LIKE '%industrial%' 
     OR v_emp LIKE '%industrial%' 
     OR (prof->>'it_industry') IS NOT NULL THEN
    v_job_type := 'industrial';

  -- 2. Semi Qualified CA
  ELSIF v_pref LIKE '%semi%' 
     OR v_role LIKE '%semi%' 
     OR v_level LIKE '%semi%' 
     OR v_emp LIKE '%semi%' THEN
    v_job_type := 'semi';

  -- 3. Articleship
  ELSIF v_pref LIKE '%article%' 
     OR v_role LIKE '%article%' 
     OR v_level LIKE '%article%' 
     OR v_emp LIKE '%article%' THEN
    v_job_type := 'articleship';

  -- 4. Experienced CA
  ELSIF v_pref LIKE '%experienced%' 
     OR v_role LIKE '%experienced%' 
     OR v_level LIKE '%experienced%' 
     OR v_emp LIKE '%experienced%' 
     OR (v_yoe != '' AND v_yoe != '0' AND v_yoe != '0.0' AND v_yoe NOT LIKE '%fresher%' AND v_yoe NOT LIKE '%na%') THEN
    v_job_type := 'experienced';

  -- 5. Default Fallback to Fresher (Prevents NULL rows)
  ELSE
    v_job_type := 'fresher';
  END IF;
  v_enrolled := v_industrial OR (v_fresher AND v_job_type <> 'industrial');

  INSERT INTO public.searchable_candidates (
    id, name, email_id, mobile_number, current_location, preferred_location,
    years_of_experience, job_preference, role_category, notice_period, ca_level,
    skills, profile_summary, ocr_cv, updated_at, articleship_1yr_end_date,
    ca_inter_attempt, ca_inter_attempts, ca_final_attempt, linkedin,
    candidate_photo, articleship_firm_name, articleship_domain, rank,
    graduation_status, college_name, gender, whatsapp, project, has_cv, is_enrolled, raw_profile, job_type
  ) VALUES (
    NEW.uuid,
    COALESCE(prof->>'name', prof->>'displayName', 'Anonymous Candidate'),
    COALESCE(prof->>'email', v_email),
    COALESCE(prof->>'contact_number', prof->>'phone'),
    COALESCE(prof->>'current_city', prof->>'current_location'),
    COALESCE(prof->>'preferred_locations', prof->>'preferred_location'),
    COALESCE(NEW.years_of_experience, prof->>'total_experience'),
    v_pref_col,
    prof->>'role_category',
    COALESCE(prof->>'earliest_joining_date', prof->>'notice_period'),
    prof->>'ca_level',
    COALESCE(prof->>'emp_skills_hidden', prof->>'skills_input'),
    COALESCE(prof->>'profile_summary', prof->>'headline'),
    NEW.ocr_cv,
    NEW.updated_at,
    NEW.articleship_1yr_end_date,
    NEW.ca_inter_attempt,
    CASE 
      WHEN prof->>'ca_inter_attempts_type' = 'First Attempt' THEN '1'
      WHEN prof->>'ca_inter_attempts_type' = 'Other' THEN prof->>'ca_inter_attempts'
      ELSE ''
    END,
    NEW.ca_final_attempt,
    COALESCE(prof->>'linkedin_url', prof->>'linkedin'),
    COALESCE(prof->>'candidate_photo', prof->>'photo', prof->>'photo_url'),
    COALESCE(prof->>'articleship_firm_name', prof->>'articleship_firm'),
    prof->>'articleship_domain',
    COALESCE(prof->>'rank', 'NA'),
    prof->>'graduation_status',
    prof->>'college_name',
    prof->>'gender',
    prof->>'whatsapp',
    COALESCE(prof->>'project', prof->>'project_title'),
    v_has_cv,
    v_enrolled,
    prof,
    v_job_type
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    email_id = EXCLUDED.email_id,
    mobile_number = EXCLUDED.mobile_number,
    current_location = EXCLUDED.current_location,
    preferred_location = EXCLUDED.preferred_location,
    years_of_experience = EXCLUDED.years_of_experience,
    job_preference = EXCLUDED.job_preference,
    role_category = EXCLUDED.role_category,
    notice_period = EXCLUDED.notice_period,
    ca_level = EXCLUDED.ca_level,
    skills = EXCLUDED.skills,
    profile_summary = EXCLUDED.profile_summary,
    ocr_cv = EXCLUDED.ocr_cv,
    updated_at = EXCLUDED.updated_at,
    articleship_1yr_end_date = EXCLUDED.articleship_1yr_end_date,
    ca_inter_attempt = EXCLUDED.ca_inter_attempt,
    ca_inter_attempts = EXCLUDED.ca_inter_attempts,
    ca_final_attempt = EXCLUDED.ca_final_attempt,
    linkedin = EXCLUDED.linkedin,
    candidate_photo = EXCLUDED.candidate_photo,
    articleship_firm_name = EXCLUDED.articleship_firm_name,
    articleship_domain = EXCLUDED.articleship_domain,
    rank = EXCLUDED.rank,
    graduation_status = EXCLUDED.graduation_status,
    college_name = EXCLUDED.college_name,
    gender = EXCLUDED.gender,
    whatsapp = EXCLUDED.whatsapp,
    project = EXCLUDED.project,
    has_cv = EXCLUDED.has_cv,
    is_enrolled = EXCLUDED.is_enrolled,
    raw_profile = EXCLUDED.raw_profile,
    job_type = EXCLUDED.job_type;
    
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_searchable_candidate_from_enrollment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_uuid UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_uuid := OLD.uuid;
    IF OLD.course IN ('industrial-training-mastery', 'msc-ca-freshers-program') THEN
      -- Still enrolled in the other course? Then the flag stays. (The job type is recomputed on the next profile save.)
      UPDATE public.searchable_candidates s
      SET is_enrolled = public.msc_searchable_enrolled(s.id, s.job_type)
      WHERE s.id = v_uuid;
    END IF;
    RETURN OLD;
  END IF;

  v_uuid := NEW.uuid;
  IF NEW.course = 'industrial-training-mastery' THEN
    UPDATE public.searchable_candidates
    SET is_enrolled = TRUE, job_type = 'industrial'
    WHERE id = v_uuid;
  ELSIF NEW.course = 'msc-ca-freshers-program' THEN
    PERFORM public.msc_mark_fresher_programme(v_uuid);
  END IF;
  RETURN NEW;
END;
$function$;

-- Students already enrolled and already on the index (consent given): mark them now. Re-runnable.
SELECT public.msc_mark_fresher_programme(e.uuid)
FROM (SELECT DISTINCT uuid FROM public.enrollment WHERE course = 'msc-ca-freshers-program') e
JOIN public.searchable_candidates s ON s.id = e.uuid;

COMMIT;

-- Read back (run after COMMIT; SELECT only).
-- SELECT job_type, count(*) AS n, count(*) FILTER (WHERE is_enrolled) AS enrolled
-- FROM public.searchable_candidates GROUP BY 1 ORDER BY 2 DESC;
-- SELECT count(*) AS fresher_students_on_index FROM public.searchable_candidates s
-- JOIN public.enrollment e ON e.uuid = s.id AND e.course = 'msc-ca-freshers-program';
